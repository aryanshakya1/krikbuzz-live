import http from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase, getDatabaseStatus } from './config/database.js';
import { env } from './config/env.js';
import { matchSimulator } from './simulator/matchSimulator.js';
import { logger } from './utils/logger.js';
import { wsHub } from './websocket/wsHub.js';

async function startServer(): Promise<void> {
  try {
    await connectDatabase();
  } catch {
    logger.warn('Continuing server startup without active MongoDB connection');
  }

  if (getDatabaseStatus() === 'connected') {
    await matchSimulator.ensureMatchInitialized();
  }

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  server.listen(env.PORT, () => {
    logger.info('Krikbuzz Live server listening', {
      port: env.PORT,
      environment: env.NODE_ENV,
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

  const shutdown = async (signal: string) => {
    logger.info('Shutdown signal received', { signal });
    await matchSimulator.stop();
    await wsHub.close();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void startServer();
