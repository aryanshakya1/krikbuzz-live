import mongoose from 'mongoose';
import { AiQuotaUsage } from '../../models/AiQuotaUsage.js';
import {
  AiError,
  type AiPurpose,
  type ModelQuotaConfig,
  type QuotaSnapshot,
} from './types.js';

interface RollingEntry {
  timestampMs: number;
  tokens: number;
}

interface DailyUsageState {
  pacificDate: string;
  requestsUsed: number;
  tokensUsed: number;
  purposeUsage: Record<AiPurpose, number>;
  cooldownUntilMs: number;
  hydratedFromDb: boolean;
}

function emptyPurposeUsage(): Record<AiPurpose, number> {
  return { moderation: 0, qa: 0, summary: 0, smoke_test: 0 };
}

const ONE_MINUTE_MS = 60_000;
const DEFAULT_COOLDOWN_MS = 60_000;
const MAX_ROLLING_ENTRIES = 2000;

/**
 * Returns the YYYY-MM-DD calendar date in America/Los_Angeles (Pacific Time),
 * matching Google Gemini API's midnight PT daily quota reset schedule.
 */
export function getPacificDateString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function estimateTokens(text: string): number {
  return Math.max(16, Math.ceil(text.length / 3) + 64);
}

function isCriticalPurpose(purpose: AiPurpose): boolean {
  return purpose === 'moderation' || purpose === 'qa' || purpose === 'summary';
}

export class QuotaManager {
  private readonly configs = new Map<string, ModelQuotaConfig>();
  private readonly rollingByModel = new Map<string, RollingEntry[]>();
  private readonly dailyByModel = new Map<string, DailyUsageState>();
  private readonly lockByModel = new Map<string, Promise<unknown>>();
  private readonly nowFn: () => Date;

  constructor(
    initialConfigs: Record<string, ModelQuotaConfig> = {},
    options?: { nowFn?: () => Date },
  ) {
    this.nowFn = options?.nowFn ?? (() => new Date());
    for (const [model, cfg] of Object.entries(initialConfigs)) {
      this.configureModel(model, cfg);
    }
  }

  public configureModel(model: string, config: ModelQuotaConfig): void {
    if (config.purposeBudgets) {
      const allocated = Object.values(config.purposeBudgets).reduce<number>(
        (sum, val) => sum + (val ?? 0),
        0,
      );
      if (allocated > config.rpd) {
        throw new AiError(
          'CONFIGURATION_ERROR',
          `Allocated purpose budgets (${allocated}) exceed model "${model}" RPD (${config.rpd})`,
          { statusCode: 500, model },
        );
      }
    }
    this.configs.set(model, config);
  }

  public getConfig(model: string): ModelQuotaConfig | undefined {
    return this.configs.get(model);
  }

  private async runWithModelLock<T>(model: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.lockByModel.get(model);
    const next = (prev ?? Promise.resolve()).then(() => fn());
    const tracked = next.finally(() => {
      if (this.lockByModel.get(model) === tracked) {
        this.lockByModel.delete(model);
      }
    });
    this.lockByModel.set(model, tracked);
    return tracked;
  }

  private pruneRolling(model: string, nowMs: number): RollingEntry[] {
    const existing = this.rollingByModel.get(model) ?? [];
    const cutoff = nowMs - ONE_MINUTE_MS;
    let firstValidIdx = 0;
    while (firstValidIdx < existing.length && existing[firstValidIdx]!.timestampMs <= cutoff) {
      firstValidIdx += 1;
    }
    const pruned = firstValidIdx > 0 ? existing.slice(firstValidIdx) : existing;
    if (pruned.length > MAX_ROLLING_ENTRIES) {
      const trimmed = pruned.slice(pruned.length - MAX_ROLLING_ENTRIES);
      this.rollingByModel.set(model, trimmed);
      return trimmed;
    }
    this.rollingByModel.set(model, pruned);
    return pruned;
  }

  private isDbConnected(): boolean {
    return mongoose.connection.readyState === 1;
  }

  private async getOrHydrateDailyState(model: string, pacificDate: string): Promise<DailyUsageState> {
    const cached = this.dailyByModel.get(model);
    if (cached && cached.pacificDate === pacificDate && (cached.hydratedFromDb || !this.isDbConnected())) {
      return cached;
    }

    let state: DailyUsageState = {
      pacificDate,
      requestsUsed: 0,
      tokensUsed: 0,
      purposeUsage: emptyPurposeUsage(),
      cooldownUntilMs: 0,
      hydratedFromDb: !this.isDbConnected(),
    };

    if (this.isDbConnected()) {
      const doc = await AiQuotaUsage.findOne({ modelName: model, pacificDate }).lean();
      if (doc) {
        state = {
          pacificDate,
          requestsUsed: doc.requestsUsed,
          tokensUsed: doc.tokensUsed,
          purposeUsage: {
            moderation: doc.purposeUsage?.moderation ?? 0,
            qa: doc.purposeUsage?.qa ?? 0,
            summary: doc.purposeUsage?.summary ?? 0,
            smoke_test: doc.purposeUsage?.smoke_test ?? 0,
          },
          cooldownUntilMs: doc.cooldownUntil ? new Date(doc.cooldownUntil).getTime() : 0,
          hydratedFromDb: true,
        };
      } else {
        state.hydratedFromDb = true;
      }
    }

    this.dailyByModel.set(model, state);
    return state;
  }

  /**
   * Atomically checks and reserves RPM, TPM, and RPD capacity for one outgoing API attempt.
   */
  public async reserve(
    model: string,
    estimatedTokens: number,
    purpose: AiPurpose,
  ): Promise<{ reservationId: number; pacificDate: string }> {
    const config = this.configs.get(model);
    if (!config) {
      throw new AiError('INVALID_MODEL', `Model "${model}" is not configured in QuotaManager`, {
        statusCode: 400,
        model,
      });
    }

    return this.runWithModelLock(model, async () => {
      const now = this.nowFn();
      const nowMs = now.getTime();
      const pacificDate = getPacificDateString(now);
      const daily = await this.getOrHydrateDailyState(model, pacificDate);

      if (daily.cooldownUntilMs > nowMs) {
        throw new AiError(
          'RATE_LIMITED',
          `Model "${model}" is in cooldown after HTTP 429 until ${new Date(daily.cooldownUntilMs).toISOString()}`,
          { statusCode: 429, retryable: false, model },
        );
      }

      const effectiveRpdLimit = isCriticalPurpose(purpose)
        ? config.rpd
        : Math.max(0, config.rpd - config.reservedRpd);

      const explicitPurposeCap = config.purposeBudgets?.[purpose];
      const purposeCap =
        explicitPurposeCap !== undefined
          ? explicitPurposeCap
          : purpose === 'smoke_test' && config.purposeBudgets
            ? Math.max(
                0,
                effectiveRpdLimit -
                  Object.values(config.purposeBudgets).reduce<number>((s, v) => s + (v ?? 0), 0),
              )
            : effectiveRpdLimit;

      if (daily.requestsUsed + 1 > effectiveRpdLimit) {
        throw new AiError(
          'QUOTA_EXHAUSTED',
          `Daily quota exhausted for "${model}" (${daily.requestsUsed}/${effectiveRpdLimit} RPD for ${pacificDate} PT)`,
          { statusCode: 429, retryable: false, model },
        );
      }

      if (daily.purposeUsage[purpose] + 1 > purposeCap) {
        throw new AiError(
          'QUOTA_EXHAUSTED',
          `Purpose "${purpose}" daily quota exhausted for "${model}" (${daily.purposeUsage[purpose]}/${purposeCap} RPD for ${pacificDate} PT)`,
          { statusCode: 429, retryable: false, model },
        );
      }

      const rolling = this.pruneRolling(model, nowMs);
      const rpmUsed = rolling.length;
      const tpmUsed = rolling.reduce((sum, entry) => sum + entry.tokens, 0);

      if (rpmUsed + 1 > config.rpm) {
        throw new AiError(
          'QUOTA_EXHAUSTED',
          `Per-minute request quota exhausted for "${model}" (${rpmUsed}/${config.rpm} RPM)`,
          { statusCode: 429, retryable: true, model },
        );
      }

      if (tpmUsed + estimatedTokens > config.tpm) {
        throw new AiError(
          'QUOTA_EXHAUSTED',
          `Per-minute token quota exhausted for "${model}" (${tpmUsed}/${config.tpm} TPM)`,
          { statusCode: 429, retryable: true, model },
        );
      }

      if (this.isDbConnected()) {
        const updatedDoc = await this.reserveDailyInDbAtomically(
          model,
          pacificDate,
          effectiveRpdLimit,
          purpose,
          purposeCap,
          estimatedTokens,
        );
        if (!updatedDoc) {
          throw new AiError(
            'QUOTA_EXHAUSTED',
            `Daily quota exhausted for "${model}" (${effectiveRpdLimit} RPD / ${purpose}:${purposeCap} for ${pacificDate} PT)`,
            { statusCode: 429, retryable: false, model },
          );
        }
        daily.requestsUsed = updatedDoc.requestsUsed;
        daily.tokensUsed = updatedDoc.tokensUsed;
        daily.purposeUsage = updatedDoc.purposeUsage;
        daily.hydratedFromDb = true;
      } else {
        daily.requestsUsed += 1;
        daily.tokensUsed += estimatedTokens;
        daily.purposeUsage[purpose] += 1;
      }

      // Reserve synchronously in rolling 60s window after DB atomic RPD check succeeds.
      const entry: RollingEntry = { timestampMs: nowMs, tokens: estimatedTokens };
      rolling.push(entry);

      return { reservationId: rolling.length - 1, pacificDate };
    });
  }

  /**
   * Atomically increments requestsUsed and purposeUsage.<purpose> only while both
   * are below their configured daily limits.
   */
  private async reserveDailyInDbAtomically(
    modelName: string,
    pacificDate: string,
    effectiveRpdLimit: number,
    purpose: AiPurpose,
    purposeCap: number,
    estimatedTokens: number,
  ): Promise<{ requestsUsed: number; tokensUsed: number; purposeUsage: Record<AiPurpose, number> } | null> {
    if (effectiveRpdLimit <= 0 || purposeCap <= 0) {
      return null;
    }

    const purposeField = `purposeUsage.${purpose}`;
    const updated = await AiQuotaUsage.findOneAndUpdate(
      {
        modelName,
        pacificDate,
        requestsUsed: { $lt: effectiveRpdLimit },
        [purposeField]: { $lt: purposeCap },
      },
      { $inc: { requestsUsed: 1, tokensUsed: estimatedTokens, [purposeField]: 1 } },
      { new: true },
    ).lean();

    if (updated) {
      return {
        requestsUsed: updated.requestsUsed,
        tokensUsed: updated.tokensUsed,
        purposeUsage: {
          moderation: updated.purposeUsage?.moderation ?? 0,
          qa: updated.purposeUsage?.qa ?? 0,
          summary: updated.purposeUsage?.summary ?? 0,
          smoke_test: updated.purposeUsage?.smoke_test ?? 0,
        },
      };
    }

    const existing = await AiQuotaUsage.findOne({ modelName, pacificDate }).lean();
    if (existing) {
      return null;
    }

    try {
      const initialPurpose = emptyPurposeUsage();
      initialPurpose[purpose] = 1;
      const created = await AiQuotaUsage.create({
        modelName,
        pacificDate,
        requestsUsed: 1,
        tokensUsed: estimatedTokens,
        purposeUsage: initialPurpose,
      });
      return {
        requestsUsed: created.requestsUsed,
        tokensUsed: created.tokensUsed,
        purposeUsage: initialPurpose,
      };
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      ) {
        const retried = await AiQuotaUsage.findOneAndUpdate(
          {
            modelName,
            pacificDate,
            requestsUsed: { $lt: effectiveRpdLimit },
            [purposeField]: { $lt: purposeCap },
          },
          { $inc: { requestsUsed: 1, tokensUsed: estimatedTokens, [purposeField]: 1 } },
          { new: true },
        ).lean();
        return retried
          ? {
              requestsUsed: retried.requestsUsed,
              tokensUsed: retried.tokensUsed,
              purposeUsage: {
                moderation: retried.purposeUsage?.moderation ?? 0,
                qa: retried.purposeUsage?.qa ?? 0,
                summary: retried.purposeUsage?.summary ?? 0,
                smoke_test: retried.purposeUsage?.smoke_test ?? 0,
              },
            }
          : null;
      }
      throw error;
    }
  }

  /**
   * Reconciles estimated tokens against actual usageMetadata returned by Gemini.
   */
  public async recordActualUsage(
    model: string,
    pacificDate: string,
    estimatedTokens: number,
    actualTotalTokens: number,
  ): Promise<void> {
    const delta = actualTotalTokens - estimatedTokens;
    if (delta === 0) {
      return;
    }

    await this.runWithModelLock(model, async () => {
      const daily = this.dailyByModel.get(model);
      if (daily && daily.pacificDate === pacificDate) {
        daily.tokensUsed = Math.max(0, daily.tokensUsed + delta);
      }

      const rolling = this.rollingByModel.get(model);
      if (rolling && rolling.length > 0) {
        const last = rolling[rolling.length - 1]!;
        last.tokens = Math.max(0, last.tokens + delta);
      }

      if (this.isDbConnected()) {
        await AiQuotaUsage.findOneAndUpdate(
          { modelName: model, pacificDate },
          { $inc: { tokensUsed: delta } },
        );
      }
    });
  }

  /**
   * Records an HTTP 429 cooldown window so subsequent requests avoid hammering the provider.
   */
  public async markRateLimited(model: string, cooldownMs = DEFAULT_COOLDOWN_MS): Promise<void> {
    await this.runWithModelLock(model, async () => {
      const now = this.nowFn();
      const pacificDate = getPacificDateString(now);
      const daily = await this.getOrHydrateDailyState(model, pacificDate);
      const untilMs = now.getTime() + Math.max(1000, cooldownMs);
      daily.cooldownUntilMs = Math.max(daily.cooldownUntilMs, untilMs);

      if (this.isDbConnected()) {
        await AiQuotaUsage.findOneAndUpdate(
          { modelName: model, pacificDate },
          { $set: { cooldownUntil: new Date(daily.cooldownUntilMs) } },
          { upsert: true },
        );
      }
    });
  }

  public async getSnapshot(model: string): Promise<QuotaSnapshot | null> {
    const config = this.configs.get(model);
    if (!config) {
      return null;
    }

    return this.runWithModelLock(model, async () => {
      const now = this.nowFn();
      const nowMs = now.getTime();
      const pacificDate = getPacificDateString(now);
      const daily = await this.getOrHydrateDailyState(model, pacificDate);
      const rolling = this.pruneRolling(model, nowMs);

      return {
        model,
        pacificDate,
        rpmUsed: rolling.length,
        rpmLimit: config.rpm,
        tpmUsed: rolling.reduce((sum, e) => sum + e.tokens, 0),
        tpmLimit: config.tpm,
        rpdUsed: daily.requestsUsed,
        rpdLimit: config.rpd,
        reservedRpd: config.reservedRpd,
        purposeUsed: { ...daily.purposeUsage },
        purposeLimits: config.purposeBudgets ?? {},
        cooldownUntil:
          daily.cooldownUntilMs > nowMs ? new Date(daily.cooldownUntilMs).toISOString() : null,
      };
    });
  }
}
