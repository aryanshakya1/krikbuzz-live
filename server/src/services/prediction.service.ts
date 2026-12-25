import mongoose, { type ClientSession, Types } from 'mongoose';
import { HttpError } from '../middleware/errorHandler.js';
import { Ball } from '../models/Ball.js';
import { Match, type IMatch } from '../models/Match.js';
import {
  Prediction,
  type IPrediction,
  type PredictionBucket,
  type PredictionStatus,
} from '../models/Prediction.js';
import { MAX_LEGAL_BALLS, MAX_WICKETS } from './cricketEngine.js';
import { serializeBall } from './matchSerializer.js';

export const PREDICTION_BUCKETS: readonly PredictionBucket[] = ['0-5', '6-10', '11+'];

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

export interface FormattedPrediction {
  id: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number;
  settledAt: string | null;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  adjacentPredictions: number;
  settledPredictions: number;
}

export function classifyRunsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(
  predicted: PredictionBucket,
  actual: PredictionBucket,
): number {
  const diff = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actual]);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function formatPrediction(doc: IPrediction | (Omit<IPrediction, 'save'> & { _id: Types.ObjectId })): FormattedPrediction {
  return {
    id: doc._id.toString(),
    matchId: doc.matchId,
    cycle: doc.cycle,
    innings: doc.innings,
    over: doc.over,
    bucket: doc.bucket,
    status: doc.status,
    actualRuns: doc.actualRuns,
    actualBucket: doc.actualBucket,
    points: doc.points,
    settledAt: doc.settledAt ? new Date(doc.settledAt).toISOString() : null,
    createdAt: new Date(doc.createdAt).toISOString(),
  };
}

export interface EligiblePredictionWindow {
  eligibleCycle: number | null;
  eligibleInnings: (1 | 2) | null;
  eligibleOver: number | null;
  currentOver: number;
  currentOverStarted: boolean;
}

/**
 * Determines the single eligible upcoming over for a match.
 * - While 'live': current over if no delivery (including wide/no-ball) has committed in it,
 *   otherwise currentOver + 1 (up to 20).
 * - While 'innings_break': Over 1 of Innings 2 in the current cycle.
 * - While 'completed': Over 1 of Innings 1 in the next match cycle (cycle + 1).
 */
export async function getEligibleUpcomingOver(
  match: Pick<IMatch, 'matchId' | 'cycle' | 'currentInnings' | 'legalBalls' | 'status'>,
): Promise<EligiblePredictionWindow> {
  const currentOver = Math.min(20, Math.floor(match.legalBalls / 6) + 1);

  if (match.status === 'innings_break') {
    const nextInningsOverStarted = Boolean(
      await Ball.exists({
        matchId: match.matchId,
        cycle: match.cycle,
        innings: 2,
        over: 1,
      }),
    );
    return {
      eligibleCycle: nextInningsOverStarted ? null : match.cycle,
      eligibleInnings: nextInningsOverStarted ? null : 2,
      eligibleOver: nextInningsOverStarted ? null : 1,
      currentOver,
      currentOverStarted: true,
    };
  }

  if (match.status === 'completed') {
    const nextCycle = match.cycle + 1;
    const nextCycleOverStarted = Boolean(
      await Ball.exists({
        matchId: match.matchId,
        cycle: nextCycle,
        innings: 1,
        over: 1,
      }),
    );
    return {
      eligibleCycle: nextCycleOverStarted ? null : nextCycle,
      eligibleInnings: nextCycleOverStarted ? null : 1,
      eligibleOver: nextCycleOverStarted ? null : 1,
      currentOver,
      currentOverStarted: true,
    };
  }

  const currentOverStarted = Boolean(
    await Ball.exists({
      matchId: match.matchId,
      cycle: match.cycle,
      innings: match.currentInnings,
      over: currentOver,
    }),
  );

  if (!currentOverStarted) {
    return {
      eligibleCycle: match.cycle,
      eligibleInnings: match.currentInnings,
      eligibleOver: currentOver,
      currentOver,
      currentOverStarted: false,
    };
  }

  const nextOver = currentOver + 1;
  return {
    eligibleCycle: nextOver <= 20 ? match.cycle : null,
    eligibleInnings: nextOver <= 20 ? match.currentInnings : null,
    eligibleOver: nextOver <= 20 ? nextOver : null,
    currentOver,
    currentOverStarted: true,
  };
}

/**
 * Validates and persists a fan prediction for an eligible upcoming over.
 * Must be executed inside MatchSimulator.runWithMatchLock(matchId, ...) to guarantee
 * strict ordering against concurrent simulator deliveries and phase transitions.
 */
export async function submitPrediction(input: {
  matchId: string;
  userId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
}): Promise<FormattedPrediction> {
  const match = await Match.findOne({ matchId: input.matchId });
  if (!match) {
    throw new HttpError(404, `Match "${input.matchId}" not found`);
  }

  const { eligibleCycle, eligibleInnings, eligibleOver, currentOver, currentOverStarted } =
    await getEligibleUpcomingOver(match);

  if (eligibleCycle === null || eligibleInnings === null || eligibleOver === null) {
    throw new HttpError(409, 'No upcoming overs remain in the current innings');
  }

  if (input.innings !== eligibleInnings) {
    if (match.status === 'innings_break') {
      throw new HttpError(
        409,
        'Predictions are currently open only for upcoming Innings 2, Over 1',
      );
    }
    if (match.status === 'completed') {
      throw new HttpError(
        409,
        `Predictions are currently open only for upcoming Cycle ${eligibleCycle} Innings 1, Over 1`,
      );
    }
    throw new HttpError(
      409,
      `Predictions are only open for current innings (${eligibleInnings})`,
    );
  }

  if (
    match.status === 'live' &&
    (input.over < currentOver || (input.over === currentOver && currentOverStarted))
  ) {
    throw new HttpError(409, `Over ${input.over} is already locked or completed`);
  }

  if (input.over !== eligibleOver) {
    throw new HttpError(409, `Predictions are only open for upcoming over ${eligibleOver}`);
  }

  try {
    const created = await Prediction.create({
      userId: new Types.ObjectId(input.userId),
      matchId: input.matchId,
      cycle: eligibleCycle,
      innings: eligibleInnings,
      over: eligibleOver,
      bucket: input.bucket,
      status: 'pending',
    });

    return formatPrediction(created);
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    ) {
      throw new HttpError(
        409,
        `You have already submitted a prediction for Innings ${eligibleInnings}, Over ${eligibleOver}`,
      );
    }
    throw error;
  }
}

/**
 * Idempotently settles all pending predictions for a completed (or innings-ending) over
 * using authoritative persisted Ball records.
 */
export async function settleOverPredictions(
  matchId: string,
  cycle: number,
  innings: 1 | 2,
  over: number,
  session?: ClientSession,
): Promise<number> {
  const pendingCount = await Prediction.countDocuments(
    { matchId, cycle, innings, over, status: 'pending' },
    session ? { session } : undefined,
  );
  if (pendingCount === 0) {
    return 0;
  }

  const ballDocs = await Ball.find(
    { matchId, cycle, innings, over },
    null,
    session ? { session } : undefined,
  ).lean();

  if (ballDocs.length === 0) {
    return 0;
  }

  let actualRuns = 0;
  for (const raw of ballDocs) {
    const ball = serializeBall(raw);
    actualRuns += ball.battingRuns + ball.extras;
  }

  const actualBucket = classifyRunsToBucket(actualRuns);
  const now = new Date();
  let totalSettled = 0;

  for (const bucket of PREDICTION_BUCKETS) {
    const points = scorePrediction(bucket, actualBucket);
    const res = await Prediction.updateMany(
      { matchId, cycle, innings, over, bucket, status: 'pending' },
      {
        $set: {
          status: 'settled',
          actualRuns,
          actualBucket,
          points,
          settledAt: now,
        },
      },
      session ? { session } : undefined,
    );
    totalSettled += res.modifiedCount;
  }

  return totalSettled;
}

/**
 * Marks predictions for overs that never occurred (e.g. innings ended all-out or chase completed
 * in an earlier over) as 'void' with 0 points so they never remain pending indefinitely.
 */
export async function voidUnplayedOvers(
  matchId: string,
  cycle: number,
  innings: 1 | 2,
  lastPlayedOver: number,
  session?: ClientSession,
): Promise<number> {
  const now = new Date();
  const res = await Prediction.updateMany(
    {
      matchId,
      cycle,
      innings,
      over: { $gt: lastPlayedOver },
      status: 'pending',
    },
    {
      $set: {
        status: 'void',
        actualRuns: null,
        actualBucket: null,
        points: 0,
        settledAt: now,
      },
    },
    session ? { session } : undefined,
  );
  return res.modifiedCount;
}

/**
 * Startup recovery: settles any pending predictions whose overs have already completed
 * (or whose innings/cycle already finished) in MongoDB.
 */
export async function reconcilePendingPredictions(matchId: string): Promise<boolean> {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) {
    return false;
  }

  const pending = await Prediction.find({ matchId, status: 'pending' })
    .select('cycle innings over')
    .lean();

  if (pending.length === 0) {
    return false;
  }

  const uniqueKeys = new Map<string, { cycle: number; innings: 1 | 2; over: number }>();
  for (const p of pending) {
    uniqueKeys.set(`${p.cycle}-${p.innings}-${p.over}`, {
      cycle: p.cycle,
      innings: p.innings,
      over: p.over,
    });
  }

  let anyUpdated = false;
  for (const item of uniqueKeys.values()) {
    const isPastCycle = item.cycle < match.cycle;
    const isPastInnings = item.cycle === match.cycle && item.innings < match.currentInnings;
    const isCurrentInningsEnded =
      item.cycle === match.cycle &&
      item.innings === match.currentInnings &&
      match.status !== 'live';

    const ballsInOver = await Ball.find({
      matchId,
      cycle: item.cycle,
      innings: item.innings,
      over: item.over,
    })
      .sort({ seq: 1 })
      .lean();

    if (ballsInOver.length > 0) {
      const legalInOver = ballsInOver.filter((b) => serializeBall(b).isLegal).length;
      const lastBall = serializeBall(ballsInOver[ballsInOver.length - 1]!);
      const inningsEndedInThisOver =
        lastBall.scoreSnapshot.wickets >= MAX_WICKETS ||
        lastBall.scoreSnapshot.legalBalls >= MAX_LEGAL_BALLS ||
        (lastBall.innings === 2 &&
          lastBall.scoreSnapshot.target !== null &&
          lastBall.scoreSnapshot.runs >= lastBall.scoreSnapshot.target);

      if (
        legalInOver >= 6 ||
        inningsEndedInThisOver ||
        isPastCycle ||
        isPastInnings ||
        isCurrentInningsEnded
      ) {
        const settled = await settleOverPredictions(matchId, item.cycle, item.innings, item.over);
        if (settled > 0) anyUpdated = true;
      }
    } else if (isPastCycle || isPastInnings || isCurrentInningsEnded) {
      const voided = await voidUnplayedOvers(
        matchId,
        item.cycle,
        item.innings,
        item.over - 1,
      );
      if (voided > 0) anyUpdated = true;
    }
  }

  return anyUpdated;
}

/**
 * Aggregates settled predictions across the entire persistent match (all cycles)
 * with deterministic tie-breaking and zero private user fields exposed.
 */
export async function getLeaderboard(matchId: string, limit = 50): Promise<LeaderboardEntry[]> {
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new HttpError(404, `Match "${matchId}" not found`);
  }

  const rows = await Prediction.aggregate<{
    _id: Types.ObjectId;
    name: string;
    totalPoints: number;
    correctPredictions: number;
    adjacentPredictions: number;
    settledPredictions: number;
  }>([
    { $match: { matchId, status: 'settled' } },
    {
      $group: {
        _id: '$userId',
        totalPoints: { $sum: '$points' },
        correctPredictions: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
        adjacentPredictions: { $sum: { $cond: [{ $eq: ['$points', 3] }, 1, 0] } },
        settledPredictions: { $sum: 1 },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: '_id',
        foreignField: '_id',
        pipeline: [{ $project: { _id: 0, name: 1 } }],
        as: 'userDoc',
      },
    },
    {
      $addFields: {
        name: { $ifNull: [{ $arrayElemAt: ['$userDoc.name', 0] }, 'Fan'] },
      },
    },
    {
      $project: {
        userDoc: 0,
      },
    },
    {
      $sort: {
        totalPoints: -1,
        correctPredictions: -1,
        settledPredictions: -1,
        name: 1,
        _id: 1,
      },
    },
    { $limit: limit },
  ]);

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: row._id.toString(),
    name: row.name,
    totalPoints: row.totalPoints,
    correctPredictions: row.correctPredictions,
    adjacentPredictions: row.adjacentPredictions,
    settledPredictions: row.settledPredictions,
  }));
}

export async function getUserPredictions(matchId: string, userId: string): Promise<{
  cycle: number;
  eligibleCycle: number | null;
  eligibleInnings: (1 | 2) | null;
  eligibleOver: number | null;
  currentOver: number;
  currentOverStarted: boolean;
  predictions: FormattedPrediction[];
}> {
  const match = await Match.findOne({ matchId });
  if (!match) {
    throw new HttpError(404, `Match "${matchId}" not found`);
  }

  const eligibility = await getEligibleUpcomingOver(match);
  const cyclesToQuery =
    eligibility.eligibleCycle !== null && eligibility.eligibleCycle !== match.cycle
      ? [match.cycle, eligibility.eligibleCycle]
      : [match.cycle];

  const docs = await Prediction.find({
    matchId,
    userId: new Types.ObjectId(userId),
    cycle: { $in: cyclesToQuery },
  })
    .sort({ cycle: -1, innings: -1, over: -1 })
    .limit(50)
    .lean();

  return {
    cycle: match.cycle,
    ...eligibility,
    predictions: docs.map((d) =>
      formatPrediction(d as unknown as Omit<IPrediction, 'save'> & { _id: Types.ObjectId }),
    ),
  };
}

export function isOverSettlementNeeded(
  ball: { isLegal: boolean; scoreSnapshot: { legalBalls: number } },
  nextStatus: IMatch['status'],
): boolean {
  const overCompleted = ball.isLegal && ball.scoreSnapshot.legalBalls % 6 === 0;
  const inningsEnded = nextStatus === 'innings_break' || nextStatus === 'completed';
  return overCompleted || inningsEnded;
}

export function isMongoDuplicateError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}
export { mongoose };
