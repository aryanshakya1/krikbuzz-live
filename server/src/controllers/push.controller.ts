import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errorHandler.js';
import {
  getPublicPushConfig,
  getUserPushStatus,
  subscribeUserToPush,
  unsubscribeUserFromPush,
} from '../services/push/pushService.js';

const subscribeSchema = z.object({
  matchId: z.string().trim().min(1).max(64).default('demo'),
  subscription: z.object({
    endpoint: z.string().trim().min(1).max(512),
    expirationTime: z.number().nullable().optional(),
    keys: z.object({
      p256dh: z.string().trim().min(1).max(200),
      auth: z.string().trim().min(1).max(100),
    }),
  }),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().trim().min(1).max(512),
});

export function getPushConfigController(_req: Request, res: Response): void {
  res.status(200).json(getPublicPushConfig());
}

export async function getPushStatusController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }
    const matchId = typeof req.query.matchId === 'string' && req.query.matchId.trim()
      ? req.query.matchId.trim()
      : 'demo';
    const endpoint = typeof req.query.endpoint === 'string' && req.query.endpoint.trim()
      ? req.query.endpoint.trim()
      : undefined;

    const status = await getUserPushStatus({
      userId: req.user.id,
      matchId,
      endpoint,
    });
    res.status(200).json(status);
  } catch (error) {
    next(error);
  }
}

export async function postPushSubscribeController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }
    const parsed = subscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message ?? 'Invalid push subscription payload',
      );
    }

    const result = await subscribeUserToPush({
      userId: req.user.id,
      matchId: parsed.data.matchId,
      subscription: parsed.data.subscription,
    });
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function postPushUnsubscribeController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }
    const parsed = unsubscribeSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message ?? 'Invalid push unsubscribe payload',
      );
    }

    const result = await unsubscribeUserFromPush({
      userId: req.user.id,
      endpoint: parsed.data.endpoint,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
