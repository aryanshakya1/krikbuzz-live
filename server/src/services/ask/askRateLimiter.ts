import mongoose, { Types } from 'mongoose';
import { UserAskQuotaUsage } from '../../models/UserAskQuotaUsage.js';
import { getPacificDateString } from '../ai/quotaManager.js';
import { SlidingWindowRateLimiter } from '../chat/rateLimiter.js';

const MAX_TRACKED_USERS = 10_000;

export class AskRateLimiter extends SlidingWindowRateLimiter {}

export class UserDailyAskBudget {
  private readonly dailyLimit: number;
  private readonly nowFn: () => Date;
  private readonly counts = new Map<string, { pacificDate: string; used: number }>();
  private readonly lockByUser = new Map<string, Promise<unknown>>();

  constructor(options?: { dailyLimit?: number; nowFn?: () => Date }) {
    this.dailyLimit = options?.dailyLimit ?? 20;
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
        const updated = await UserAskQuotaUsage.findOneAndUpdate(
          { userId: uid, pacificDate, used: { $lt: this.dailyLimit } },
          { $inc: { used: 1 } },
          { new: true },
        ).lean();
        if (updated) return true;

        const existing = await UserAskQuotaUsage.findOne({ userId: uid, pacificDate }).lean();
        if (existing) return false;

        try {
          await UserAskQuotaUsage.create({ userId: uid, pacificDate, used: 1 });
          return true;
        } catch (error) {
          if (
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            (error as { code?: number }).code === 11000
          ) {
            const retried = await UserAskQuotaUsage.findOneAndUpdate(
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
