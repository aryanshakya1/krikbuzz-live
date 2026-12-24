import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errorHandler.js';
import { AskRateLimitError, askService } from '../services/ask/askService.js';

const askRequestSchema = z.object({
  question: z.string({ required_error: 'Question is required' }),
});

export async function postAskMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }

    const parsed = askRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message ?? 'Invalid Ask the Match request payload',
      );
    }

    const matchId = String(req.params.id);
    const result = await askService.askQuestion({
      matchId,
      userId: req.user.id,
      rawQuestion: parsed.data.question,
    });

    res.status(200).json(result);
  } catch (error) {
    if (error instanceof AskRateLimitError) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
    }
    next(error);
  }
}
