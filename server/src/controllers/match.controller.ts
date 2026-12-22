import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errorHandler.js';
import type { DeliveryInput } from '../services/cricketEngine.js';
import {
  getBallHistoryPage,
  getBallsSince,
  getMatchById,
  getMatchSnapshot,
  listMatches,
  simulateNextBall,
} from '../services/match.service.js';

const sinceQuerySchema = z.object({
  since: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === '') {
        return 0;
      }
      if (!/^\d+$/.test(val)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Query parameter "since" must be a non-negative integer',
        });
        return z.NEVER;
      }
      return Number(val);
    }),
});

const simulateBodySchema = z
  .object({
    battingRuns: z.union([
      z.literal(0),
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(6),
    ]),
    extraType: z.enum(['none', 'wide', 'no_ball']).default('none'),
    wicket: z
      .object({
        kind: z.enum(['bowled', 'caught', 'lbw', 'run_out']),
      })
      .nullable()
      .optional(),
  })
  .optional();

export async function listMatchesController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const matches = await listMatches();
    res.status(200).json({ matches });
  } catch (error) {
    next(error);
  }
}

export async function getMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const match = await getMatchById(String(req.params.id));
    res.status(200).json({ match });
  } catch (error) {
    next(error);
  }
}

export async function getMatchSnapshotController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const snapshot = await getMatchSnapshot(String(req.params.id));
    res.status(200).json(snapshot);
  } catch (error) {
    next(error);
  }
}

const historyQuerySchema = z.object({
  beforeSeq: z.coerce.number().int().positive(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cycle: z.coerce.number().int().positive().optional(),
  innings: z
    .coerce
    .number()
    .int()
    .refine((v) => v === 1 || v === 2, 'innings must be 1 or 2')
    .optional(),
});

export async function getMatchBallHistoryController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message ?? 'Invalid history pagination parameters',
      );
    }

    const result = await getBallHistoryPage(String(req.params.id), {
      beforeSeq: parsed.data.beforeSeq,
      limit: parsed.data.limit,
      cycle: parsed.data.cycle,
      innings: parsed.data.innings as 1 | 2 | undefined,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getMatchBallsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = sinceQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message ?? 'Invalid "since" query parameter',
      );
    }

    const balls = await getBallsSince(String(req.params.id), parsed.data.since);
    res.status(200).json({ balls });
  } catch (error) {
    next(error);
  }
}

export async function simulateMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    let forcedDelivery: DeliveryInput | undefined;
    if (req.body && Object.keys(req.body as Record<string, unknown>).length > 0) {
      const parsed = simulateBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(400, parsed.error.issues[0]?.message ?? 'Invalid delivery payload');
      }
      forcedDelivery = parsed.data;
    }

    const result = await simulateNextBall(String(req.params.id), forcedDelivery);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
