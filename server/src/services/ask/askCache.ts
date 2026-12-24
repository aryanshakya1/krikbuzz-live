import { createHash } from 'node:crypto';
import { ASK_ANSWER_SCHEMA_VERSION, type AskResponse } from './ask.types.js';

interface CacheEntry {
  value: AskResponse;
  expiresAtMs: number;
}

export class AskCache {
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly nowFn: () => number;
  private readonly entries = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<AskResponse>>();

  constructor(options?: { maxEntries?: number; ttlMs?: number; nowFn?: () => number }) {
    this.maxEntries = options?.maxEntries ?? 300;
    this.defaultTtlMs = options?.ttlMs ?? 15_000;
    this.nowFn = options?.nowFn ?? (() => Date.now());
  }

  public static buildKey(input: {
    matchId: string;
    cycle: number;
    snapshotVersion: string;
    normalizedQuestion: string;
    toolKey: string;
  }): string {
    return createHash('sha256')
      .update(
        `${ASK_ANSWER_SCHEMA_VERSION}:${input.matchId}:${input.cycle}:${input.snapshotVersion}:${input.toolKey}:${input.normalizedQuestion}`,
      )
      .digest('hex');
  }

  public get(key: string): AskResponse | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs <= this.nowFn()) {
      this.entries.delete(key);
      return null;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return { ...entry.value, cached: true };
  }

  public set(key: string, value: AskResponse, ttlMsOverride?: number): void {
    // Only cache grounded Gemini or deterministic answers (never transient errors)
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }

    this.entries.set(key, {
      value: { ...value, cached: false },
      expiresAtMs: this.nowFn() + (ttlMsOverride ?? this.defaultTtlMs),
    });
  }

  public async getOrCompute(
    key: string,
    computeFn: () => Promise<AskResponse>,
    ttlMsOverride?: number,
    shouldCache?: (res: AskResponse) => boolean,
  ): Promise<AskResponse> {
    const cached = this.get(key);
    if (cached) {
      return cached;
    }

    const existing = this.inFlight.get(key);
    if (existing) {
      const res = await existing;
      return { ...res, cached: true };
    }

    const promise = computeFn()
      .then((res) => {
        if (!shouldCache || shouldCache(res)) {
          this.set(key, res, ttlMsOverride);
        }
        return res;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  public clear(): void {
    this.entries.clear();
  }

  public size(): number {
    return this.entries.size;
  }
}
