import { createHash } from 'node:crypto';
import type { ModerationResult } from '../ai/types.js';

export const MODERATION_POLICY_VERSION = 'v1';

interface CacheEntry {
  result: ModerationResult;
  expiresAtMs: number;
}

export class ModerationCache {
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<ModerationResult>>();

  constructor(options?: { maxEntries?: number; ttlMs?: number; nowFn?: () => number }) {
    this.maxEntries = options?.maxEntries ?? 500;
    this.ttlMs = options?.ttlMs ?? 3_600_000;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  public static buildKey(normalizedText: string, policyVersion = MODERATION_POLICY_VERSION): string {
    return createHash('sha256')
      .update(`${policyVersion}:${normalizedText}`)
      .digest('hex');
  }

  public get(key: string): ModerationResult | null {
    const entry = this.entries.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAtMs <= this.nowFn()) {
      this.entries.delete(key);
      return null;
    }
    // Refresh LRU order
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.result;
  }

  public set(key: string, result: ModerationResult): void {
    // Never cache unavailable/failed moderation results
    if (result.status === 'unavailable') {
      return;
    }

    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }

    this.entries.set(key, {
      result,
      expiresAtMs: this.nowFn() + this.ttlMs,
    });
  }

  /**
   * Deduplicates concurrent identical moderation calls and caches validated results.
   */
  public async getOrModerate(
    normalizedText: string,
    moderateFn: () => Promise<ModerationResult>,
  ): Promise<{ result: ModerationResult; cacheHit: boolean }> {
    const key = ModerationCache.buildKey(normalizedText);
    const cached = this.get(key);
    if (cached) {
      return { result: cached, cacheHit: true };
    }

    const existingFlight = this.inFlight.get(key);
    if (existingFlight) {
      const result = await existingFlight;
      return { result, cacheHit: false };
    }

    const promise = moderateFn()
      .then((res) => {
        this.set(key, res);
        return res;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    const result = await promise;
    return { result, cacheHit: false };
  }

  public clear(): void {
    this.entries.clear();
  }

  public size(): number {
    return this.entries.size;
  }
}
