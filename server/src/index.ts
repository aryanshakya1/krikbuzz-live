import http from 'node:http';
import { assertClientBuildExists, createApp } from './app.js';
import { connectDatabase, disconnectDatabase, getDatabaseStatus } from './config/database.js';
import { env } from './config/env.js';
import { bootstrapAdminOnStartup } from './services/adminBootstrap.service.js';
import { wicketPushDispatcher } from './services/push/pushService.js';
import { matchSimulator } from './simulator/matchSimulator.js';
import { logger } from './utils/logger.js';
import { wsHub } from './websocket/wsHub.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function startServer(): Promise<void> {
  if (env.NODE_ENV === 'production') {
    assertClientBuildExists();
    if (!env.MONGODB_URI.trim()) {
      throw new Error('MONGODB_URI is required in production.');
    }
  }

  try {
    await connectDatabase();
  } catch (error) {
    if (env.NODE_ENV === 'production') {
      throw error;
    }
    logger.warn('Continuing server startup without active MongoDB connection');
  }

  if (getDatabaseStatus() === 'connected') {
    await matchSimulator.ensureMatchInitialized();

    if (env.ADMIN_BOOTSTRAP_ON_STARTUP) {
      const admin = await bootstrapAdminOnStartup({
        name: env.ADMIN_NAME,
        email: env.ADMIN_EMAIL,
        password: env.ADMIN_PASSWORD,
      });
      logger.info('Admin startup bootstrap completed', {
        email: admin.email,
        role: admin.role,
        created: admin.created,
      });
    }
  }

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);
  const detachPushHook = matchSimulator.onBallCommitted((ball) => {
    wicketPushDispatcher.enqueue(ball);
  });

  await new Promise<void>((resolve) => {
    server.listen(env.PORT, '0.0.0.0', () => {
      logger.info('Krikbuzz Live server listening', {
        host: '0.0.0.0',
        port: env.PORT,
        environment: env.NODE_ENV,
      });
      resolve();
    });
  });

  if (env.SIMULATOR_ENABLED && getDatabaseStatus() === 'connected') {
    await matchSimulator.start();
  } else {
    logger.info('Match simulator not auto-started', {
      simulatorEnabled: env.SIMULATOR_ENABLED,
      database: getDatabaseStatus(),
    });
  }

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info('Shutdown signal received', { signal });

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit', {
        timeoutMs: SHUTDOWN_TIMEOUT_MS,
      });
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    try {
      // Stop accepting new HTTP connections and WebSocket upgrades immediately.
      const serverClosePromise = new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      detachPushHook();
      await matchSimulator.stop();
      await wicketPushDispatcher.shutdown(3000);
      await wsHub.close();
      server.closeIdleConnections?.();
      await serverClosePromise;
      await disconnectDatabase();
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (error) {
      clearTimeout(forceTimer);
      logger.error('Error during graceful shutdown', {
        error: error instanceof Error ? error.message : String(error),
      });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

startServer().catch((error) => {
  logger.error('Fatal server startup failure', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
