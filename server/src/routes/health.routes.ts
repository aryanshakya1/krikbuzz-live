import { Router, type Request, type Response } from 'express';
import { getDatabaseStatus } from '../config/database.js';

export const healthRouter = Router();

/**
 * Mandatory health contract: GET /api/health -> {"status":"ok"}
 */
healthRouter.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({ status: 'ok' });
});

/**
 * Supplementary status endpoint reporting honest backend and database connectivity.
 */
healthRouter.get('/status', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: 'krikbuzz-live-server',
    database: getDatabaseStatus(),
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});
