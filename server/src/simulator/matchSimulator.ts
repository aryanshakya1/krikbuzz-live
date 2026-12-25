import { EventEmitter } from 'node:events';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Ball, type IBall } from '../models/Ball.js';
import { Match, type IMatch } from '../models/Match.js';
import {
  advanceMatchPhase,
  applyDelivery,
  createInitialMatchState,
  generateRandomDelivery,
  type BattingRunValue,
  type DeliveryInput,
  type EngineMatchState,
  type GeneratedBallRecord,
  type WicketKind,
} from '../services/cricketEngine.js';
import {
  formatMatchResponse,
  serializeBall,
  toCompactBallDoc,
  type CanonicalBall,
  type FormattedMatch,
} from '../services/matchSerializer.js';
import {
  getLeaderboard,
  isOverSettlementNeeded,
  reconcilePendingPredictions,
  settleOverPredictions,
  voidUnplayedOvers,
  type LeaderboardEntry,
} from '../services/prediction.service.js';
import { logger } from '../utils/logger.js';

export const DEFAULT_MATCH_ID = 'demo';
export const DEFAULT_TICK_INTERVAL_MS = env.SIMULATOR_INTERVAL_MS;
export const SAFE_MIN_DELAY_MS = 50;
const MAX_CADENCE_SAMPLES = 500;
const MAX_PHASE_TRANSITIONS_PER_TICK = 2;

export interface SimulatorCadenceDiagnostics {
  targetIntervalMs: number;
  sampleCount: number;
  lastDeliveryGapMs: number | null;
  medianDeliveryGapMs: number | null;
  p95DeliveryGapMs: number | null;
  maxDeliveryGapMs: number | null;
  gapsExceeding3000Ms: number;
  lastProcessingDurationMs: number | null;
  medianProcessingDurationMs: number | null;
  maxProcessingDurationMs: number | null;
  lastInningsTransitionDurationMs: number | null;
  lastCycleTransitionDurationMs: number | null;
  overrunCount: number;
}

function computePercentile(sortedValues: number[], percentile: number): number | null {
  if (sortedValues.length === 0) return null;
  const idx = Math.min(sortedValues.length - 1, Math.floor(sortedValues.length * percentile));
  return sortedValues[idx] ?? null;
}

export interface CommittedBallEvent extends CanonicalBall {
  committedAt: number;
  match: FormattedMatch;
}

export interface LeaderboardUpdateEvent {
  matchId: string;
  leaderboard: LeaderboardEntry[];
}

export interface CommittedTickResult {
  match: IMatch;
  ball: IBall | null;
  phaseTransitioned: boolean;
}

function matchDocToEngineState(doc: IMatch): EngineMatchState {
  const plain = doc.toObject() as IMatch;
  return {
    matchId: plain.matchId,
    cycle: plain.cycle,
    format: plain.format,
    teams: plain.teams,
    currentInnings: plain.currentInnings,
    battingTeam: plain.battingTeam,
    bowlingTeam: plain.bowlingTeam,
    totalRuns: plain.totalRuns,
    wickets: plain.wickets,
    legalBalls: plain.legalBalls,
    striker: plain.striker,
    nonStriker: plain.nonStriker,
    currentBowler: plain.currentBowler,
    freeHit: plain.freeHit,
    target: plain.target,
    status: plain.status,
    result: plain.result,
    lastSeq: plain.lastSeq,
    inningsStats: plain.inningsStats,
    recentBalls: plain.recentBalls,
  };
}

function isUnsupportedTransactionError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const err = error as { code?: number; codeName?: string; message?: string };
  return (
    err.code === 20 ||
    err.codeName === 'IllegalOperation' ||
    (typeof err.message === 'string' &&
      (err.message.includes('Transaction numbers are only allowed on a replica set') ||
        err.message.includes('does not support retryable writes')))
  );
}

export class MatchSimulator {
  private readonly emitter = new EventEmitter();
  private readonly inFlightByMatch = new Map<string, Promise<unknown>>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private rng: () => number;
  private intervalMs: number;
  private readonly nowFn: () => number;

  // Bounded in-memory cadence diagnostics
  private readonly deliveryGapsMs: number[] = [];
  private readonly processingDurationsMs: number[] = [];
  private lastCommittedAtMonotonicMs: number | null = null;
  private lastDeliveryGapMs: number | null = null;
  private gapsExceeding3000Ms = 0;
  private lastProcessingDurationMs: number | null = null;
  private lastInningsTransitionDurationMs: number | null = null;
  private lastCycleTransitionDurationMs: number | null = null;
  private overrunCount = 0;

  constructor(options?: { intervalMs?: number; rng?: () => number; nowFn?: () => number }) {
    this.intervalMs = options?.intervalMs ?? DEFAULT_TICK_INTERVAL_MS;
    this.rng = options?.rng ?? Math.random;
    this.nowFn = options?.nowFn ?? (() => performance.now());
  }

  public getCadenceDiagnostics(): SimulatorCadenceDiagnostics {
    const sortedGaps = [...this.deliveryGapsMs].sort((a, b) => a - b);
    const sortedProc = [...this.processingDurationsMs].sort((a, b) => a - b);
    return {
      targetIntervalMs: this.intervalMs,
      sampleCount: this.deliveryGapsMs.length,
      lastDeliveryGapMs: this.lastDeliveryGapMs,
      medianDeliveryGapMs: computePercentile(sortedGaps, 0.5),
      p95DeliveryGapMs: computePercentile(sortedGaps, 0.95),
      maxDeliveryGapMs: sortedGaps.length > 0 ? sortedGaps[sortedGaps.length - 1]! : null,
      gapsExceeding3000Ms: this.gapsExceeding3000Ms,
      lastProcessingDurationMs: this.lastProcessingDurationMs,
      medianProcessingDurationMs: computePercentile(sortedProc, 0.5),
      maxProcessingDurationMs: sortedProc.length > 0 ? sortedProc[sortedProc.length - 1]! : null,
      lastInningsTransitionDurationMs: this.lastInningsTransitionDurationMs,
      lastCycleTransitionDurationMs: this.lastCycleTransitionDurationMs,
      overrunCount: this.overrunCount,
    };
  }

  private pushSample(target: number[], value: number): void {
    target.push(value);
    if (target.length > MAX_CADENCE_SAMPLES) {
      target.shift();
    }
  }

  /**
   * Internal event hook for WebSocket hub integration.
   * Only fires AFTER a ball has been persisted to MongoDB.
   */
  public onBallCommitted(listener: (ball: CommittedBallEvent) => void): () => void {
    this.emitter.on('ball', listener);
    return () => this.emitter.off('ball', listener);
  }

  /**
   * Fires when match transitions between innings_break -> innings 2 or completed -> next cycle.
   */
  public onPhaseChanged(listener: (match: FormattedMatch) => void): () => void {
    this.emitter.on('phase', listener);
    return () => this.emitter.off('phase', listener);
  }

  /**
   * Fires only AFTER prediction settlement commits to MongoDB.
   */
  public onLeaderboardUpdated(listener: (event: LeaderboardUpdateEvent) => void): () => void {
    this.emitter.on('leaderboard', listener);
    return () => this.emitter.off('leaderboard', listener);
  }

  public isRunning(): boolean {
    return this.running;
  }

  /**
   * Ensures the demo match exists in MongoDB and replays any unapplied Ball records
   * if Ball.seq is ahead of Match.lastSeq (e.g., crash recovery on standalone MongoDB).
   */
  public async ensureMatchInitialized(matchId = DEFAULT_MATCH_ID): Promise<IMatch> {
    let match = await Match.findOne({ matchId });
    const latestBall = await Ball.findOne({ matchId }).sort({ seq: -1 }).lean();
    const highestBallSeq = latestBall?.seq ?? 0;

    if (!match) {
      const initial = createInitialMatchState(matchId, 1, 0);
      match = await Match.create(initial);
      if (highestBallSeq === 0) {
        logger.info('Initialized demo match in MongoDB', { matchId, lastSeq: match.lastSeq });
        return match;
      }
    }

    if (highestBallSeq > match.lastSeq) {
      const unappliedBalls = await Ball.find({
        matchId,
        seq: { $gt: match.lastSeq },
      })
        .sort({ seq: 1 })
        .lean();

      let recoveredState = matchDocToEngineState(match);
      for (const rawBall of unappliedBalls) {
        const ball = serializeBall(rawBall);
        if (recoveredState.status !== 'live') {
          recoveredState = advanceMatchPhase(recoveredState);
        }
        const delivery: DeliveryInput = {
          battingRuns: ball.battingRuns as BattingRunValue,
          extraType: ball.extraType,
          wicket: ball.wicket?.isWicket && ball.wicket.kind
            ? { kind: ball.wicket.kind as WicketKind }
            : null,
        };
        const result = applyDelivery(
          recoveredState,
          delivery,
          Math.max(0, ball.deliveryNumber - 1),
        );
        recoveredState = {
          ...result.nextState,
          lastSeq: ball.seq,
        };
      }

      const updated = await Match.findOneAndUpdate(
        { matchId },
        { $set: recoveredState },
        { new: true },
      );
      if (updated) {
        match = updated;
      }
      logger.warn('Recovered match state from unapplied Balls collection', {
        matchId,
        recoveredSeq: match.lastSeq,
        replayedCount: unappliedBalls.length,
      });
    }

    await reconcilePendingPredictions(matchId);

    return match;
  }

  /**
   * Serializes an arbitrary operation (such as prediction submission) with simulator ticks
   * for the same matchId so locking checks and delivery commits never race.
   */
  public async runWithMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlightByMatch.get(matchId);
    const nextRun = (existing ?? Promise.resolve(null)).then(() => fn());

    const tracked = nextRun.finally(() => {
      if (this.inFlightByMatch.get(matchId) === tracked) {
        this.inFlightByMatch.delete(matchId);
      }
    });

    this.inFlightByMatch.set(matchId, tracked);
    return tracked;
  }

  /**
   * Serializes ticks per matchId so neither timer ticks nor admin /simulate calls can overlap.
   */
  public async stepMatch(
    matchId = DEFAULT_MATCH_ID,
    forcedDelivery?: DeliveryInput,
  ): Promise<CommittedTickResult> {
    return this.runWithMatchLock(matchId, () => this.executeStep(matchId, forcedDelivery, false));
  }

  /**
   * Executes one automatic simulator tick: advances any completed phase (innings break / match completed)
   * and immediately produces the next eligible delivery in the same serialized lock turn.
   */
  public async runAutomaticTick(matchId = DEFAULT_MATCH_ID): Promise<CommittedTickResult> {
    return this.runWithMatchLock(matchId, () => this.executeStep(matchId, undefined, true));
  }

  private async persistBallAndMatch(
    matchId: string,
    generatedBall: GeneratedBallRecord,
    nextState: EngineMatchState,
  ): Promise<{ persistedBall: IBall; updatedMatch: IMatch; settledCount: number }> {
    const compactBall = toCompactBallDoc(generatedBall);
    const shouldSettle = isOverSettlementNeeded(generatedBall, nextState.status);
    const inningsEnded = nextState.status === 'innings_break' || nextState.status === 'completed';

    const session = await mongoose.startSession();
    try {
      let persistedBall: IBall | null = null;
      let updatedMatch: IMatch | null = null;
      let settledCount = 0;

      await session.withTransaction(async () => {
        const created = await Ball.create([compactBall], { session });
        persistedBall = created[0] ?? null;
        updatedMatch = await Match.findOneAndUpdate(
          { matchId },
          { $set: nextState },
          { new: true, session },
        );

        if (shouldSettle) {
          settledCount += await settleOverPredictions(
            matchId,
            generatedBall.cycle,
            generatedBall.innings,
            generatedBall.over,
            session,
          );
        }
        if (inningsEnded) {
          await voidUnplayedOvers(
            matchId,
            generatedBall.cycle,
            generatedBall.innings,
            generatedBall.over,
            session,
          );
        }
      });

      if (!persistedBall || !updatedMatch) {
        throw new Error(`Transactional persistence failed for ball ${generatedBall.seq}`);
      }

      return { persistedBall, updatedMatch, settledCount };
    } catch (error) {
      if (!isUnsupportedTransactionError(error)) {
        throw error;
      }

      // Fallback for standalone MongoDB instances (e.g. local non-replSet or unit test DB):
      // Persist Ball first so startup recovery can replay if Match update is interrupted.
      const persistedBall = await Ball.create(compactBall);
      const updatedMatch = await Match.findOneAndUpdate(
        { matchId },
        { $set: nextState },
        { new: true },
      );

      if (!updatedMatch) {
        throw new Error(
          `Failed to update match "${matchId}" after persisting ball ${generatedBall.seq}`,
        );
      }

      let settledCount = 0;
      if (shouldSettle) {
        settledCount += await settleOverPredictions(
          matchId,
          generatedBall.cycle,
          generatedBall.innings,
          generatedBall.over,
        );
      }
      if (inningsEnded) {
        await voidUnplayedOvers(
          matchId,
          generatedBall.cycle,
          generatedBall.innings,
          generatedBall.over,
        );
      }

      return { persistedBall, updatedMatch, settledCount };
    } finally {
      await session.endSession();
    }
  }

  private async executeStep(
    matchId: string,
    forcedDelivery?: DeliveryInput,
    autoAdvanceAndDeliver = false,
  ): Promise<CommittedTickResult> {
    const matchDoc = await this.ensureMatchInitialized(matchId);
    let state = matchDocToEngineState(matchDoc);

    if (state.status !== 'live') {
      if (!autoAdvanceAndDeliver) {
        const advanced = advanceMatchPhase(state);
        const updated = await Match.findOneAndUpdate(
          { matchId },
          { $set: advanced },
          { new: true },
        );
        if (!updated) {
          throw new Error(`Match "${matchId}" disappeared during phase transition`);
        }

        if (!forcedDelivery) {
          this.emitter.emit('phase', formatMatchResponse(updated));
          return { match: updated, ball: null, phaseTransitioned: true };
        }
        state = matchDocToEngineState(updated);
      } else {
        let lastUpdated: IMatch | null = null;
        for (let step = 0; step < MAX_PHASE_TRANSITIONS_PER_TICK && state.status !== 'live'; step += 1) {
          const previousStatus = state.status;
          const t0 = this.nowFn();
          const advanced = advanceMatchPhase(state);
          const updated = await Match.findOneAndUpdate(
            { matchId },
            { $set: advanced },
            { new: true },
          );
          if (!updated) {
            throw new Error(`Match "${matchId}" disappeared during phase transition`);
          }
          const durationMs = Number(Math.max(0, this.nowFn() - t0).toFixed(2));
          if (previousStatus === 'innings_break') {
            this.lastInningsTransitionDurationMs = durationMs;
          } else if (previousStatus === 'completed') {
            this.lastCycleTransitionDurationMs = durationMs;
          }
          lastUpdated = updated;
          this.emitter.emit('phase', formatMatchResponse(updated));
          state = matchDocToEngineState(updated);
        }

        if (state.status !== 'live' && lastUpdated) {
          return { match: lastUpdated, ball: null, phaseTransitioned: true };
        }
      }
    }

    const currentOver = Math.floor(state.legalBalls / 6) + 1;
    const overBallCount = await Ball.countDocuments({
      matchId,
      cycle: state.cycle,
      innings: state.currentInnings,
      over: currentOver,
    });

    const delivery = forcedDelivery ?? generateRandomDelivery(state, this.rng);
    const { nextState, ball: generatedBall } = applyDelivery(state, delivery, overBallCount);

    const { persistedBall, updatedMatch, settledCount } = await this.persistBallAndMatch(
      matchId,
      generatedBall,
      nextState,
    );

    // Publish only after MongoDB persistence succeeds.
    const commitMonotonicMs = this.nowFn();
    if (this.lastCommittedAtMonotonicMs !== null) {
      const gapMs = Number(Math.max(0, commitMonotonicMs - this.lastCommittedAtMonotonicMs).toFixed(2));
      this.lastDeliveryGapMs = gapMs;
      this.pushSample(this.deliveryGapsMs, gapMs);
      if (gapMs > 3000) {
        this.gapsExceeding3000Ms += 1;
      }
    }
    this.lastCommittedAtMonotonicMs = commitMonotonicMs;

    const committedEvent: CommittedBallEvent = {
      ...serializeBall(persistedBall),
      committedAt: Date.now(),
      match: formatMatchResponse(updatedMatch),
    };
    this.emitter.emit('ball', committedEvent);

    if (settledCount > 0) {
      const leaderboard = await getLeaderboard(matchId);
      this.emitter.emit('leaderboard', { matchId, leaderboard });
    }

    return {
      match: updatedMatch,
      ball: persistedBall,
      phaseTransitioned: false,
    };
  }

  public async start(matchId = DEFAULT_MATCH_ID): Promise<void> {
    if (this.running) {
      return;
    }

    await this.ensureMatchInitialized(matchId);
    this.running = true;
    logger.info('Match simulator started', { matchId, intervalMs: this.intervalMs });
    this.scheduleNextTick(matchId, this.intervalMs);
  }

  private scheduleNextTick(matchId: string, delayMs = this.intervalMs): void {
    if (!this.running) {
      return;
    }
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    const boundedDelay = Math.max(SAFE_MIN_DELAY_MS, Math.round(delayMs));
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runTickAndReschedule(matchId);
    }, boundedDelay);
  }

  private async runTickAndReschedule(matchId: string): Promise<void> {
    if (!this.running) {
      return;
    }

    const tickStartMs = this.nowFn();
    let nextDelay = this.intervalMs;

    try {
      await this.runAutomaticTick(matchId);
      const elapsedMs = Number(Math.max(0, this.nowFn() - tickStartMs).toFixed(2));
      this.lastProcessingDurationMs = elapsedMs;
      this.pushSample(this.processingDurationsMs, elapsedMs);
      if (elapsedMs > this.intervalMs) {
        this.overrunCount += 1;
      }
      nextDelay = Math.max(SAFE_MIN_DELAY_MS, this.intervalMs - elapsedMs);
    } catch (error) {
      nextDelay = Math.max(SAFE_MIN_DELAY_MS, this.intervalMs);
      logger.error('Simulator tick failed; preserving state for retry', {
        matchId,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      this.scheduleNextTick(matchId, nextDelay);
    }
  }

  public async stop(): Promise<void> {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    await Promise.allSettled(this.inFlightByMatch.values());
    this.lastCommittedAtMonotonicMs = null;
    logger.info('Match simulator stopped');
  }
}

export const matchSimulator = new MatchSimulator();
