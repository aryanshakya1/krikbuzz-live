import type { BallData, InningsAnalytics, MatchData, MatchSnapshot } from '../types/api';

export const OFFLINE_DB_NAME = 'krikbuzz-offline-db';
export const OFFLINE_DB_VERSION = 1;
export const OFFLINE_STORE_NAME = 'matchSnapshots';
export const OFFLINE_SCHEMA_VERSION = 1;
export const MAX_OFFLINE_MATCH_RECORDS = 3;
export const MAX_OFFLINE_RECENT_BALLS = 20;

export interface OfflinePublicMatchSnapshot {
  schemaVersion: typeof OFFLINE_SCHEMA_VERSION;
  matchId: string;
  cycle: number;
  snapshotSeq: number;
  syncedAt: string;
  match: MatchData;
  analytics: {
    cycle: number;
    innings: InningsAnalytics[];
  };
  recentBalls: BallData[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNewerSnapshot(
  candidate: Pick<OfflinePublicMatchSnapshot, 'cycle' | 'snapshotSeq'>,
  existing: Pick<OfflinePublicMatchSnapshot, 'cycle' | 'snapshotSeq'>,
): boolean {
  if (candidate.cycle !== existing.cycle) {
    return candidate.cycle > existing.cycle;
  }
  return candidate.snapshotSeq > existing.snapshotSeq;
}

function sanitizeMatchForOffline(match: MatchData): MatchData {
  return {
    matchId: match.matchId,
    cycle: match.cycle,
    format: match.format,
    teams: {
      home: {
        name: match.teams.home.name,
        shortName: match.teams.home.shortName,
        players: [...match.teams.home.players],
      },
      away: {
        name: match.teams.away.name,
        shortName: match.teams.away.shortName,
        players: [...match.teams.away.players],
      },
    },
    currentInnings: match.currentInnings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    totalRuns: match.totalRuns,
    wickets: match.wickets,
    legalBalls: match.legalBalls,
    overs: match.overs,
    runRate: match.runRate,
    requiredRunRate: match.requiredRunRate,
    striker: match.striker,
    nonStriker: match.nonStriker,
    currentBowler: match.currentBowler,
    freeHit: match.freeHit,
    target: match.target,
    status: match.status,
    result: match.result,
    lastSeq: match.lastSeq,
    inningsStats: match.inningsStats.map((inn) => ({
      innings: inn.innings,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.runs,
      wickets: inn.wickets,
      legalBalls: inn.legalBalls,
      batters: inn.batters.map((b) => ({
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        out: b.out,
        dismissal: b.dismissal,
      })),
      bowlers: inn.bowlers.map((bw) => ({
        name: bw.name,
        legalBalls: bw.legalBalls,
        runsConceded: bw.runsConceded,
        wickets: bw.wickets,
        wides: bw.wides,
        noBalls: bw.noBalls,
      })),
    })),
    recentBalls: match.recentBalls.slice(-MAX_OFFLINE_RECENT_BALLS).map((rb) => ({
      seq: rb.seq,
      label: rb.label,
      isWicket: rb.isWicket,
      isBoundary: rb.isBoundary,
    })),
    updatedAt: match.updatedAt,
  };
}

function sanitizeBallForOffline(ball: BallData): BallData {
  return {
    matchId: ball.matchId,
    cycle: ball.cycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    deliveryNumber: ball.deliveryNumber,
    batter: ball.batter,
    bowler: ball.bowler,
    battingRuns: ball.battingRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    isLegal: ball.isLegal,
    isFreeHit: ball.isFreeHit,
    wicket: {
      isWicket: ball.wicket.isWicket,
      kind: ball.wicket.kind,
      playerOut: ball.wicket.playerOut,
    },
    scoreSnapshot: {
      runs: ball.scoreSnapshot.runs,
      wickets: ball.scoreSnapshot.wickets,
      legalBalls: ball.scoreSnapshot.legalBalls,
      overs: ball.scoreSnapshot.overs,
      runRate: ball.scoreSnapshot.runRate,
      requiredRunRate: ball.scoreSnapshot.requiredRunRate,
      target: ball.scoreSnapshot.target,
    },
    createdAt: ball.createdAt,
    ...(typeof ball.commentary === 'string' ? { commentary: ball.commentary } : {}),
  };
}

export function buildOfflineSnapshot(params: {
  match: MatchData;
  analytics: { cycle: number; innings: InningsAnalytics[] };
  recentBalls: BallData[];
  snapshotSeq: number;
  syncedAt?: string;
}): OfflinePublicMatchSnapshot {
  const { match, analytics, recentBalls, snapshotSeq } = params;
  const syncedAt = params.syncedAt ?? new Date().toISOString();
  const boundedBalls = recentBalls
    .filter((b) => b.matchId === match.matchId && b.cycle === match.cycle)
    .slice(-MAX_OFFLINE_RECENT_BALLS)
    .map(sanitizeBallForOffline);

  return {
    schemaVersion: OFFLINE_SCHEMA_VERSION,
    matchId: match.matchId,
    cycle: match.cycle,
    snapshotSeq: Math.max(0, snapshotSeq),
    syncedAt,
    match: sanitizeMatchForOffline(match),
    analytics: {
      cycle: analytics.cycle,
      innings: analytics.innings.map((inn) => ({
        innings: inn.innings,
        overs: inn.overs.map((ov) => ({
          over: ov.over,
          runs: ov.runs,
          cumulativeRuns: ov.cumulativeRuns,
          wickets: ov.wickets,
          legalBalls: ov.legalBalls,
          extras: ov.extras,
          boundaries: ov.boundaries,
        })),
        totalBoundaries: inn.totalBoundaries,
        totalFours: inn.totalFours,
        totalSixes: inn.totalSixes,
        dotBalls: inn.dotBalls,
        legalBalls: inn.legalBalls,
        dotBallPercentage: inn.dotBallPercentage,
        extras: inn.extras,
        wickets: inn.wickets,
      })),
    },
    recentBalls: boundedBalls,
  };
}

export function validateOfflineSnapshot(raw: unknown): OfflinePublicMatchSnapshot | null {
  if (!isPlainObject(raw)) return null;
  if (raw.schemaVersion !== OFFLINE_SCHEMA_VERSION) return null;
  if (typeof raw.matchId !== 'string' || raw.matchId.trim().length === 0) return null;
  if (typeof raw.cycle !== 'number' || !Number.isInteger(raw.cycle) || raw.cycle < 1) return null;
  if (
    typeof raw.snapshotSeq !== 'number' ||
    !Number.isInteger(raw.snapshotSeq) ||
    raw.snapshotSeq < 0
  ) {
    return null;
  }
  if (typeof raw.syncedAt !== 'string' || Number.isNaN(Date.parse(raw.syncedAt))) return null;

  const match = raw.match;
  if (!isPlainObject(match)) return null;
  if (match.matchId !== raw.matchId || match.cycle !== raw.cycle) return null;
  if (match.currentInnings !== 1 && match.currentInnings !== 2) return null;
  if (
    typeof match.totalRuns !== 'number' ||
    typeof match.wickets !== 'number' ||
    typeof match.legalBalls !== 'number' ||
    typeof match.overs !== 'string' ||
    typeof match.runRate !== 'number'
  ) {
    return null;
  }
  if (!isPlainObject(match.teams) || !isPlainObject(match.teams.home) || !isPlainObject(match.teams.away)) {
    return null;
  }
  if (typeof match.teams.home.name !== 'string' || typeof match.teams.away.name !== 'string') {
    return null;
  }
  if (!Array.isArray(match.inningsStats)) return null;

  const analytics = raw.analytics;
  if (!isPlainObject(analytics) || analytics.cycle !== raw.cycle || !Array.isArray(analytics.innings)) {
    return null;
  }

  if (!Array.isArray(raw.recentBalls)) return null;
  const maxSeq = raw.snapshotSeq;
  const recentBallsValid = raw.recentBalls.every(
    (b) =>
      isPlainObject(b) &&
      b.matchId === raw.matchId &&
      b.cycle === raw.cycle &&
      typeof b.seq === 'number' &&
      b.seq <= maxSeq,
  );
  if (!recentBallsValid) return null;

  return raw as unknown as OfflinePublicMatchSnapshot;
}

export function toMatchSnapshot(offline: OfflinePublicMatchSnapshot): MatchSnapshot {
  return {
    match: offline.match,
    snapshotSeq: offline.snapshotSeq,
    recentBalls: offline.recentBalls,
    analytics: offline.analytics,
  };
}

function getIndexedDbFactory(): IDBFactory | null {
  try {
    if (typeof window !== 'undefined' && window.indexedDB) {
      return window.indexedDB;
    }
    if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
      return globalThis.indexedDB;
    }
  } catch {
    return null;
  }
  return null;
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  const idb = getIndexedDbFactory();
  if (!idb) return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const req = idb.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(OFFLINE_STORE_NAME)) {
          db.createObjectStore(OFFLINE_STORE_NAME, { keyPath: 'matchId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadOfflineSnapshot(
  matchId: string,
): Promise<OfflinePublicMatchSnapshot | null> {
  const db = await openOfflineDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(OFFLINE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OFFLINE_STORE_NAME);
      const req = store.get(matchId);

      req.onsuccess = () => {
        const validated = validateOfflineSnapshot(req.result);
        if (!validated && req.result !== undefined) {
          // Clean up corrupt or incompatible-schema record gracefully.
          try {
            store.delete(matchId);
          } catch {
            // Ignore cleanup failure.
          }
        }
        resolve(validated);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => {
        db.close();
        resolve(null);
      };
      tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function saveOfflineSnapshot(
  snapshot: OfflinePublicMatchSnapshot,
  options?: { forceReplace?: boolean },
): Promise<boolean> {
  const validated = validateOfflineSnapshot(snapshot);
  if (!validated) return false;

  const db = await openOfflineDb();
  if (!db) return false;

  return new Promise((resolve) => {
    let saved = false;
    try {
      const tx = db.transaction(OFFLINE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(OFFLINE_STORE_NAME);
      const getAllReq = store.getAll();

      getAllReq.onsuccess = () => {
        const records = Array.isArray(getAllReq.result) ? getAllReq.result : [];
        const existingRaw = records.find(
          (r) => isPlainObject(r) && r.matchId === validated.matchId,
        );
        const existingValid = validateOfflineSnapshot(existingRaw);

        if (
          !options?.forceReplace &&
          existingValid &&
          !isNewerSnapshot(validated, existingValid)
        ) {
          saved = false;
          return;
        }

        store.put(validated);
        saved = true;

        // Enforce bounded record count across matches.
        const others = records
          .filter((r) => isPlainObject(r) && r.matchId !== validated.matchId)
          .sort((a, b) => {
            const ta = typeof a.syncedAt === 'string' ? Date.parse(a.syncedAt) : 0;
            const tb = typeof b.syncedAt === 'string' ? Date.parse(b.syncedAt) : 0;
            return ta - tb;
          });
        while (others.length + 1 > MAX_OFFLINE_MATCH_RECORDS) {
          const oldest = others.shift();
          if (oldest && typeof oldest.matchId === 'string') {
            store.delete(oldest.matchId);
          }
        }
      };

      tx.oncomplete = () => {
        db.close();
        resolve(saved);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export class OfflineSnapshotWriter {
  private pending: OfflinePublicMatchSnapshot | null = null;
  private pendingForceReplace = false;
  private timer: number | null = null;
  private readonly minIntervalMs: number;

  constructor(minIntervalMs = 1500) {
    this.minIntervalMs = minIntervalMs;
  }

  public schedule(
    snapshot: OfflinePublicMatchSnapshot,
    immediate = false,
    forceReplace = false,
  ): void {
    if (
      !forceReplace &&
      this.pending &&
      !isNewerSnapshot(snapshot, this.pending)
    ) {
      return;
    }
    this.pending = snapshot;
    if (forceReplace) {
      this.pendingForceReplace = true;
    }

    if (immediate) {
      void this.flush();
      return;
    }

    if (this.timer === null && typeof window !== 'undefined') {
      this.timer = window.setTimeout(() => {
        this.timer = null;
        void this.flush();
      }, this.minIntervalMs);
    }
  }

  public async flush(): Promise<void> {
    if (this.timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    const target = this.pending;
    const forceReplace = this.pendingForceReplace;
    this.pending = null;
    this.pendingForceReplace = false;
    if (!target) return;
    await saveOfflineSnapshot(target, { forceReplace });
  }

  public dispose(): void {
    if (this.timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
    this.pendingForceReplace = false;
  }
}
