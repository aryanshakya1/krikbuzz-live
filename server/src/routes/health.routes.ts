import { Router, type Request, type Response } from 'express';
import { getDatabaseStatus } from '../config/database.js';
import { wsHub } from '../websocket/wsHub.js';

export const healthRouter = Router();

/**
 * Mandatory health contract: GET /api/health -> {"status":"ok"}
 */
healthRouter.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok' });
});

/**
 * Supplementary status endpoint reporting honest backend, database, and WebSocket metrics.
 */
healthRouter.get('/status', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: 'krikbuzz-live-server',
    database: getDatabaseStatus(),
    uptimeSeconds: Math.floor(process.uptime()),
    websocket: wsHub.getMetrics(),
    timestamp: new Date().toISOString(),
  });
});
