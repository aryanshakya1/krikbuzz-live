import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errorHandler.js';
import {
  getLeaderboard,
  getUserPredictions,
  submitPrediction,
} from '../services/prediction.service.js';
import { matchSimulator } from '../simulator/matchSimulator.js';

const createPredictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(1).max(20),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export async function createPredictionController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }

    const parsed = createPredictionSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message ?? 'Invalid prediction request body',
      );
    }

    const matchId = String(req.params.id);
    const userId = req.user.id;
    const { innings, over, bucket } = parsed.data;

    // Serialize prediction acceptance with simulator delivery persistence for the same matchId.
    const prediction = await matchSimulator.runWithMatchLock(matchId, () =>
      submitPrediction({
        matchId,
        userId,
        innings,
        over,
        bucket,
      }),
    );

    res.status(201).json({ prediction });
  } catch (error) {
    next(error);
  }
}

export async function getMyPredictionsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }

    const result = await getUserPredictions(String(req.params.id), req.user.id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getLeaderboardController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const matchId = String(req.params.id);
    const leaderboard = await getLeaderboard(matchId);
    res.status(200).json({ matchId, leaderboard });
  } catch (error) {
    next(error);
  }
}
