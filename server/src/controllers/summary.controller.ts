import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errorHandler.js';
import { SummaryRateLimitError, summaryService } from '../services/summary/summaryService.js';

const paramsSchema = z.object({
  id: z.string().trim().min(1).max(40),
  innings: z.coerce.number().int().min(1).max(2),
});

const cycleQuerySchema = z.object({
  cycle: z.coerce.number().int().min(1).optional(),
});

const generateBodySchema = z
  .object({
    cycle: z.coerce.number().int().min(1).optional(),
  })
  .optional();

export async function getInningsSummaryController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsedParams = paramsSchema.safeParse(req.params);
    if (!parsedParams.success) {
      throw new HttpError(400, 'Invalid match ID or innings number (must be 1 or 2)');
    }
    const parsedQuery = cycleQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      throw new HttpError(400, 'Invalid cycle query parameter');
    }

    const result = await summaryService.getSummary({
      matchId: parsedParams.data.id,
      innings: parsedParams.data.innings,
      cycle: parsedQuery.data.cycle,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function postGenerateSummaryController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }

    const parsedParams = paramsSchema.safeParse(req.params);
    if (!parsedParams.success) {
      throw new HttpError(400, 'Invalid match ID or innings number (must be 1 or 2)');
    }
    const parsedQuery = cycleQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      throw new HttpError(400, 'Invalid cycle query parameter');
    }
    const parsedBody = generateBodySchema.safeParse(req.body);
    if (!parsedBody.success) {
      throw new HttpError(400, 'Invalid request body');
    }

    const cycle = parsedBody.data?.cycle ?? parsedQuery.data.cycle;

    const result = await summaryService.generateSummary({
      matchId: parsedParams.data.id,
      innings: parsedParams.data.innings,
      cycle,
      userId: req.user.id,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof SummaryRateLimitError) {
      res.setHeader('Retry-After', String(err.retryAfterSeconds));
    }
    next(err);
  }
}
