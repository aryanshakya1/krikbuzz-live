import mongoose, { Types } from 'mongoose';
import { UserChatQuotaUsage } from '../../models/UserChatQuotaUsage.js';
import { getPacificDateString } from '../ai/quotaManager.js';

const MAX_TRACKED_USERS = 10_000;

export class SlidingWindowRateLimiter {
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly nowFn: () => number;
  private readonly buckets = new Map<string, number[]>();

  constructor(options?: { maxAttempts?: number; windowMs?: number; nowFn?: () => number }) {
    this.maxAttempts = options?.maxAttempts ?? 5;
    this.windowMs = options?.windowMs ?? 10_000;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  public consume(userId: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = this.nowFn();
    const cutoff = now - this.windowMs;

    const existing = this.buckets.get(userId) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= this.maxAttempts) {
      this.buckets.set(userId, active);
      const oldest = active[0] ?? now;
      const retryAfterMs = Math.max(1000, oldest + this.windowMs - now);
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(now);
    this.buckets.set(userId, active);

    if (this.buckets.size > MAX_TRACKED_USERS) {
      this.pruneIdleUsers(cutoff);
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  private pruneIdleUsers(cutoff: number): void {
    for (const [key, timestamps] of this.buckets.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, active);
      }
    }
  }

  public clear(): void {
    this.buckets.clear();
  }
}

export class UserDailyModerationBudget {
  private readonly dailyLimit: number;
  private readonly nowFn: () => Date;
  private readonly counts = new Map<string, { pacificDate: string; used: number }>();
  private readonly lockByUser = new Map<string, Promise<unknown>>();

  constructor(options?: { dailyLimit?: number; nowFn?: () => Date }) {
    this.dailyLimit = options?.dailyLimit ?? 60;
    this.nowFn = options?.nowFn ?? (() => new Date());
  }

  private async runWithUserLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.lockByUser.get(userId);
    const next = (prev ?? Promise.resolve()).then(() => fn());
    const tracked = next.finally(() => {
      if (this.lockByUser.get(userId) === tracked) {
        this.lockByUser.delete(userId);
      }
    });
    this.lockByUser.set(userId, tracked);
    return tracked;
  }

  public async consume(userId: string): Promise<boolean> {
    return this.runWithUserLock(userId, async () => {
      const pacificDate = getPacificDateString(this.nowFn());

      if (mongoose.connection.readyState === 1 && Types.ObjectId.isValid(userId)) {
        const uid = new Types.ObjectId(userId);
        const updated = await UserChatQuotaUsage.findOneAndUpdate(
          { userId: uid, pacificDate, used: { $lt: this.dailyLimit } },
          { $inc: { used: 1 } },
          { new: true },
        ).lean();
        if (updated) {
          return true;
        }

        const existing = await UserChatQuotaUsage.findOne({ userId: uid, pacificDate }).lean();
        if (existing) {
          return false;
        }

        try {
          await UserChatQuotaUsage.create({ userId: uid, pacificDate, used: 1 });
          return true;
        } catch (error) {
          if (
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            (error as { code?: number }).code === 11000
          ) {
            const retried = await UserChatQuotaUsage.findOneAndUpdate(
              { userId: uid, pacificDate, used: { $lt: this.dailyLimit } },
              { $inc: { used: 1 } },
              { new: true },
            ).lean();
            return Boolean(retried);
          }
          throw error;
        }
      }

      const entry = this.counts.get(userId);
      if (!entry || entry.pacificDate !== pacificDate) {
        if (this.counts.size >= MAX_TRACKED_USERS) {
          this.counts.clear();
        }
        this.counts.set(userId, { pacificDate, used: 1 });
        return true;
      }

      if (entry.used >= this.dailyLimit) {
        return false;
      }

      entry.used += 1;
      return true;
    });
  }

  public clear(): void {
    this.counts.clear();
  }
}
