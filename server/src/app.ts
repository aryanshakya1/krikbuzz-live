import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { authRouter } from './routes/auth.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { matchRouter } from './routes/match.routes.js';
import { pushRouter } from './routes/push.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolves cleanly from both server/src/app.ts (dev/test) and server/dist/app.js (production).
export const DEFAULT_CLIENT_DIST_DIR = path.resolve(__dirname, '../../client/dist');

const STATIC_ASSET_EXT_REGEX =
  /\.(?:js|mjs|cjs|css|map|png|jpg|jpeg|gif|webp|svg|ico|woff|woff2|ttf|eot|json|txt|xml|webmanifest)$/i;

export interface CreateAppOptions {
  serveStatic?: boolean;
  clientDistDir?: string;
  trustProxy?: boolean | number;
}

export function assertClientBuildExists(clientDistDir = DEFAULT_CLIENT_DIST_DIR): string {
  const indexHtmlPath = path.join(clientDistDir, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(
      `Compiled frontend build is missing at "${indexHtmlPath}". Run "npm run build" before starting in production.`,
    );
  }
  return indexHtmlPath;
}

/**
 * Creates the Express application without binding a port or starting background workers.
 * This allows Supertest integration tests to import the app cleanly.
 */
export function createApp(options?: CreateAppOptions): Express {
  const app = express();
  const serveStatic = options?.serveStatic ?? env.NODE_ENV === 'production';
  const clientDistDir = options?.clientDistDir ?? DEFAULT_CLIENT_DIST_DIR;
  const trustProxy = options?.trustProxy ?? (env.NODE_ENV === 'production' ? 1 : false);

  if (trustProxy !== false) {
    app.set('trust proxy', trustProxy);
  }

  const allowedOrigins = env.CLIENT_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const onlyHttpOrigins =
    allowedOrigins.length > 0 && allowedOrigins.every((origin) => origin.startsWith('http://'));
  const derivedWsOrigins = allowedOrigins.flatMap((origin) => {
    if (origin.startsWith('https://')) {
      return [`wss://${origin.slice('https://'.length)}`];
    }
    if (origin.startsWith('http://')) {
      return [`ws://${origin.slice('http://'.length)}`];
    }
    return [];
  });

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          connectSrc: ["'self'", ...derivedWsOrigins],
          fontSrc: ["'self'", 'https:', 'data:'],
          formAction: ["'self'"],
          frameAncestors: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          objectSrc: ["'none'"],
          scriptSrc: ["'self'"],
          scriptSrcAttr: ["'none'"],
          styleSrc: ["'self'", 'https:', "'unsafe-inline'"],
          upgradeInsecureRequests: onlyHttpOrigins ? null : [],
        },
      },
    }),
  );
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/matches', matchRouter);
  app.use('/api/push', pushRouter);

  // Unknown /api/* routes must always return JSON 404, never the SPA HTML fallback.
  app.use('/api', notFoundHandler);

  if (serveStatic) {
    const indexHtmlPath = assertClientBuildExists(clientDistDir);

    app.use(
      express.static(clientDistDir, {
        index: false,
        fallthrough: true,
        setHeaders(res, filePath) {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('/index.html')) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (normalized.includes('/assets/') || /\.[a-f0-9]{8,}\./i.test(normalized)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          }
        },
      }),
    );

    // Missing static assets (e.g. /assets/missing.js, /favicon.ico) must return 404, not index.html.
    app.use((req, res, next) => {
      if (
        (req.method === 'GET' || req.method === 'HEAD') &&
        (req.path.startsWith('/assets/') || STATIC_ASSET_EXT_REGEX.test(req.path))
      ) {
        res.status(404).type('text/plain').send('Not Found');
        return;
      }
      next();
    });

    // SPA fallback for client-side React Router navigation (GET/HEAD only, excluding /ws).
    app.get('*', (req, res, next) => {
      if (req.path === '/ws' || req.path.startsWith('/ws/')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(indexHtmlPath);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
