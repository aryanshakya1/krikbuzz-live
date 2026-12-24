import { EventEmitter } from 'node:events';
import { Types } from 'mongoose';
import { env } from '../../config/env.js';
import { HttpError } from '../../middleware/errorHandler.js';
import { ChatMessage, type IChatMessage } from '../../models/ChatMessage.js';
import { Match } from '../../models/Match.js';
import { User } from '../../models/User.js';
import { aiService, type AiService } from '../ai/index.js';
import { evaluateDeterministicChatFilter } from './chatFilter.js';
import { ModerationCache } from './moderationCache.js';
import { SlidingWindowRateLimiter, UserDailyModerationBudget } from './rateLimiter.js';

export interface FormattedChatMessage {
  id: string;
  matchId: string;
  userId: string;
  displayName: string;
  text: string;
  createdAt: string;
}

export interface ChatBroadcastEvent {
  matchId: string;
  message: FormattedChatMessage;
}

export interface ChatHistoryPage {
  matchId: string;
  messages: FormattedChatMessage[];
  nextCursor: string | null;
  hasMore: boolean;
}

export class ChatRateLimitError extends HttpError {
  public readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(429, message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function formatChatMessage(
  doc: Pick<IChatMessage, '_id' | 'matchId' | 'userId' | 'displayName' | 'text' | 'createdAt'>,
): FormattedChatMessage {
  return {
    id: doc._id.toString(),
    matchId: doc.matchId,
    userId: doc.userId.toString(),
    displayName: doc.displayName,
    text: doc.text,
    createdAt: new Date(doc.createdAt).toISOString(),
  };
}

export function encodeChatCursor(createdAt: Date, id: Types.ObjectId): string {
  return `${createdAt.toISOString()}::${id.toString()}`;
}

export function decodeChatCursor(cursor: string): { createdAt: Date; id: Types.ObjectId } | null {
  const parts = cursor.split('::');
  if (parts.length !== 2) {
    return null;
  }
  const date = new Date(parts[0]!);
  if (Number.isNaN(date.getTime()) || !Types.ObjectId.isValid(parts[1]!)) {
    return null;
  }
  return { createdAt: date, id: new Types.ObjectId(parts[1]!) };
}

export class ChatService {
  private readonly emitter = new EventEmitter();
  private readonly rateLimiter: SlidingWindowRateLimiter;
  private readonly userDailyBudget: UserDailyModerationBudget;
  private readonly moderationCache: ModerationCache;
  private ai: AiService;

  constructor(options?: {
    ai?: AiService;
    rateLimiter?: SlidingWindowRateLimiter;
    userDailyBudget?: UserDailyModerationBudget;
    moderationCache?: ModerationCache;
  }) {
    this.ai = options?.ai ?? aiService;
    this.rateLimiter =
      options?.rateLimiter ??
      new SlidingWindowRateLimiter({
        maxAttempts: env.CHAT_RATE_LIMIT_MAX,
        windowMs: env.CHAT_RATE_LIMIT_WINDOW_MS,
      });
    this.userDailyBudget =
      options?.userDailyBudget ??
      new UserDailyModerationBudget({
        dailyLimit: env.CHAT_USER_DAILY_MODERATION_LIMIT,
      });
    this.moderationCache =
      options?.moderationCache ??
      new ModerationCache({
        maxEntries: env.CHAT_MODERATION_CACHE_MAX,
        ttlMs: env.CHAT_MODERATION_CACHE_TTL_MS,
      });
  }

  public setAiService(ai: AiService): void {
    this.ai = ai;
  }

  public resetInMemoryState(): void {
    this.rateLimiter.clear();
    this.userDailyBudget.clear();
    this.moderationCache.clear();
  }

  public onChatMessageCommitted(listener: (event: ChatBroadcastEvent) => void): () => void {
    this.emitter.on('chat', listener);
    return () => this.emitter.off('chat', listener);
  }

  public async submitMessage(input: {
    matchId: string;
    userId: string;
    rawText: string;
  }): Promise<{ message: FormattedChatMessage; cacheHit: boolean }> {
    const matchExists = await Match.exists({ matchId: input.matchId });
    if (!matchExists) {
      throw new HttpError(404, `Match "${input.matchId}" not found`);
    }

    const userDoc = await User.findById(input.userId).select('name').lean();
    if (!userDoc) {
      throw new HttpError(401, 'Authenticated user not found');
    }
    const displayName = userDoc.name.trim().slice(0, 80) || 'Fan';

    // 1. Validate & normalize input before rate limit / AI calls
    const normalizedCheck = evaluateDeterministicChatFilter(input.rawText);
    if (!normalizedCheck.ok && normalizedCheck.statusCode === 400) {
      throw new HttpError(400, normalizedCheck.message);
    }

    // 2. Mandatory sliding-window rate limit (5 attempts / 10s per user across all matches)
    const rateCheck = this.rateLimiter.consume(input.userId);
    if (!rateCheck.allowed) {
      throw new ChatRateLimitError(
        `Rate limit exceeded. Try again in ${rateCheck.retryAfterSeconds}s.`,
        rateCheck.retryAfterSeconds,
      );
    }

    // 3. Reject obvious abuse/spam deterministically without consuming Gemini quota
    if (!normalizedCheck.ok) {
      throw new HttpError(normalizedCheck.statusCode, normalizedCheck.message);
    }

    const cleanText = normalizedCheck.text;

    // 4. AI moderation (with cache, in-flight dedup, and persistent per-user daily budget protection)
    const { result: modResult, cacheHit } = await this.moderationCache.getOrModerate(
      cleanText,
      async () => {
        const withinBudget = await this.userDailyBudget.consume(input.userId);
        if (!withinBudget) {
          throw new HttpError(429, 'Daily AI chat moderation budget exceeded for your account');
        }
        return this.ai.moderateMessage(cleanText);
      },
    );

    if (modResult.status === 'rejected') {
      throw new HttpError(422, 'Message rejected by fan chat moderation');
    }

    if (modResult.status === 'unavailable') {
      if (modResult.errorCode === 'RATE_LIMITED' || modResult.errorCode === 'QUOTA_EXHAUSTED') {
        throw new HttpError(429, 'AI moderation capacity is temporarily exhausted. Please retry shortly.');
      }
      throw new HttpError(503, 'AI moderation is temporarily unavailable. Please retry shortly.');
    }

    // 5. Persist approved message and broadcast only after commit succeeds
    const created = await ChatMessage.create({
      matchId: input.matchId,
      userId: new Types.ObjectId(input.userId),
      displayName,
      text: cleanText,
    });

    const formatted = formatChatMessage(created);
    this.emitter.emit('chat', { matchId: input.matchId, message: formatted });

    return { message: formatted, cacheHit };
  }

  public async getHistory(
    matchId: string,
    options?: { before?: string; limit?: number },
  ): Promise<ChatHistoryPage> {
    const matchExists = await Match.exists({ matchId });
    if (!matchExists) {
      throw new HttpError(404, `Match "${matchId}" not found`);
    }

    const limit = Math.min(50, Math.max(1, options?.limit ?? 30));
    const filter: Record<string, unknown> = { matchId };

    if (options?.before) {
      const decoded = decodeChatCursor(options.before);
      if (!decoded) {
        throw new HttpError(400, 'Invalid chat pagination cursor');
      }
      filter.$or = [
        { createdAt: { $lt: decoded.createdAt } },
        { createdAt: decoded.createdAt, _id: { $lt: decoded.id } },
      ];
    }

    const rows = await ChatMessage.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean();

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const oldest = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && oldest
        ? encodeChatCursor(new Date(oldest.createdAt), oldest._id as Types.ObjectId)
        : null;

    // Return ascending chronological order for chat UI rendering
    const chronological = pageRows.reverse().map((row) =>
      formatChatMessage({
        _id: row._id as Types.ObjectId,
        matchId: row.matchId,
        userId: row.userId as Types.ObjectId,
        displayName: row.displayName,
        text: row.text,
        createdAt: row.createdAt,
      }),
    );

    return {
      matchId,
      messages: chronological,
      nextCursor,
      hasMore,
    };
  }
}

export const chatService = new ChatService();
