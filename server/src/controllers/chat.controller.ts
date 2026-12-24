import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errorHandler.js';
import { ChatRateLimitError, chatService } from '../services/chat/chatService.js';

const createChatSchema = z.object({
  text: z.string({ required_error: 'Message text is required' }),
});

const chatHistoryQuerySchema = z.object({
  before: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export async function postChatMessageController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required');
    }

    const parsed = createChatSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message ?? 'Invalid chat message payload',
      );
    }

    const matchId = String(req.params.id);
    const { message } = await chatService.submitMessage({
      matchId,
      userId: req.user.id,
      rawText: parsed.data.text,
    });

    res.status(201).json({ message });
  } catch (error) {
    if (error instanceof ChatRateLimitError) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
    }
    next(error);
  }
}

export async function getChatHistoryController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = chatHistoryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new HttpError(
        400,
        parsed.error.issues[0]?.message ?? 'Invalid chat history query parameters',
      );
    }

    const matchId = String(req.params.id);
    const history = await chatService.getHistory(matchId, {
      before: parsed.data.before,
      limit: parsed.data.limit,
    });

    res.status(200).json(history);
  } catch (error) {
    next(error);
  }
}
