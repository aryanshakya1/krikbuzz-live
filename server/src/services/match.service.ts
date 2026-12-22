import mongoose from 'mongoose';
import { HttpError } from '../middleware/errorHandler.js';
import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { matchSimulator } from '../simulator/matchSimulator.js';
import type { DeliveryInput } from './cricketEngine.js';
import {
  formatMatchResponse,
  serializeBall,
  type CanonicalBall,
  type FormattedMatch,
} from './matchSerializer.js';

export type { CanonicalBall, FormattedMatch };

export interface OverAnalytics {
  over: number;
  runs: number;
  cumulativeRuns: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  boundaries: number;
}

export interface InningsAnalytics {
  innings: 1 | 2;
  overs: OverAnalytics[];
  totalBoundaries: number;
  totalFours: number;
  totalSixes: number;
  dotBalls: number;
  legalBalls: number;
  dotBallPercentage: number;
  extras: number;
  wickets: number;
}

export interface MatchSnapshot {
  match: FormattedMatch;
  snapshotSeq: number;
  recentBalls: CanonicalBall[];
  analytics: {
    cycle: number;
    innings: InningsAnalytics[];
  };
}

export async function listMatches(): Promise<FormattedMatch[]> {
  const matches = await Match.find().sort({ matchId: 1 });
  return matches.map(formatMatchResponse);
}

export async function getMatchById(matchId: string): Promise<FormattedMatch> {
  const match = await Match.findOne({ matchId });
  if (!match) {
    throw new HttpError(404, `Match "${matchId}" not found`);
  }
  return formatMatchResponse(match);
}

export async function getBallsSince(matchId: string, sinceSeq: number): Promise<CanonicalBall[]> {
  const match = await Match.findOne({ matchId }).select('lastSeq').lean();
  if (!match) {
    throw new HttpError(404, `Match "${matchId}" not found`);
  }

  const balls = await Ball.find({ matchId, seq: { $gt: sinceSeq, $lte: match.lastSeq } })
    .sort({ seq: 1 })
    .lean();

  return balls.map(serializeBall);
}

function buildCycleAnalytics(balls: CanonicalBall[]): InningsAnalytics[] {
  const inningsMap = new Map<1 | 2, CanonicalBall[]>();
  for (const ball of balls) {
    const list = inningsMap.get(ball.innings) ?? [];
    list.push(ball);
    inningsMap.set(ball.innings, list);
  }

  const result: InningsAnalytics[] = [];
  for (const inningsNum of [1, 2] as const) {
    const inningsBalls = inningsMap.get(inningsNum);
    if (!inningsBalls || inningsBalls.length === 0) {
      continue;
    }

    const overMap = new Map<number, OverAnalytics>();
    let cumulativeRuns = 0;
    let totalFours = 0;
    let totalSixes = 0;
    let dotBalls = 0;
    let legalBalls = 0;
    let extras = 0;
    let wickets = 0;

    for (const b of inningsBalls) {
      const ballRuns = b.battingRuns + b.extras;
      cumulativeRuns += ballRuns;
      if (b.battingRuns === 4) totalFours += 1;
      if (b.battingRuns === 6) totalSixes += 1;
      if (b.isLegal) {
        legalBalls += 1;
        if (b.battingRuns === 0 && b.extras === 0 && !b.wicket.isWicket) {
          dotBalls += 1;
        }
      }
      extras += b.extras;
      if (b.wicket.isWicket) wickets += 1;

      const overEntry = overMap.get(b.over) ?? {
        over: b.over,
        runs: 0,
        cumulativeRuns: 0,
        wickets: 0,
        legalBalls: 0,
        extras: 0,
        boundaries: 0,
      };
      overEntry.runs += ballRuns;
      overEntry.cumulativeRuns = cumulativeRuns;
      if (b.wicket.isWicket) overEntry.wickets += 1;
      if (b.isLegal) overEntry.legalBalls += 1;
      overEntry.extras += b.extras;
      if (b.battingRuns === 4 || b.battingRuns === 6) overEntry.boundaries += 1;
      overMap.set(b.over, overEntry);
    }

    const overs = Array.from(overMap.values()).sort((a, b) => a.over - b.over);
    result.push({
      innings: inningsNum,
      overs,
      totalBoundaries: totalFours + totalSixes,
      totalFours,
      totalSixes,
      dotBalls,
      legalBalls,
      dotBallPercentage: legalBalls > 0 ? Number(((dotBalls / legalBalls) * 100).toFixed(1)) : 0,
      extras,
      wickets,
    });
  }

  return result;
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
      err.message.includes('Transaction numbers are only allowed on a replica set'))
  );
}

export async function getBallHistoryPage(
  matchId: string,
  options: { beforeSeq: number; limit: number; cycle?: number; innings?: 1 | 2 },
): Promise<{ balls: CanonicalBall[]; hasMore: boolean }> {
  const match = await Match.findOne({ matchId }).select('lastSeq').lean();
  if (!match) {
    throw new HttpError(404, `Match "${matchId}" not found`);
  }

  const effectiveBefore = Math.min(options.beforeSeq, match.lastSeq + 1);
  const query: Record<string, unknown> = {
    matchId,
    seq: { $lt: effectiveBefore },
  };
  if (options.cycle !== undefined) {
    query.cycle = options.cycle;
  }
  if (options.innings !== undefined) {
    query.innings = options.innings;
  }

  const docs = await Ball.find(query)
    .sort({ seq: -1 })
    .limit(options.limit + 1)
    .lean();

  const hasMore = docs.length > options.limit;
  const page = (hasMore ? docs.slice(0, options.limit) : docs).reverse();

  return {
    balls: page.map(serializeBall),
    hasMore,
  };
}

export async function getMatchSnapshot(matchId: string): Promise<MatchSnapshot> {
  const readSnapshot = async (session?: mongoose.ClientSession): Promise<MatchSnapshot> => {
    const matchDoc = await Match.findOne({ matchId }, null, session ? { session } : undefined);
    if (!matchDoc) {
      throw new HttpError(404, `Match "${matchId}" not found`);
    }

    const formattedMatch = formatMatchResponse(matchDoc);
    const cycleBallsDocs = await Ball.find(
      {
        matchId,
        cycle: formattedMatch.cycle,
        seq: { $lte: formattedMatch.lastSeq },
      },
      null,
      session ? { session } : undefined,
    )
      .sort({ seq: 1 })
      .lean();

    const cycleBalls = cycleBallsDocs.map(serializeBall);
    const recentBalls = cycleBalls.slice(-30);

    return {
      match: formattedMatch,
      snapshotSeq: formattedMatch.lastSeq,
      recentBalls,
      analytics: {
        cycle: formattedMatch.cycle,
        innings: buildCycleAnalytics(cycleBalls),
      },
    };
  };

  const session = await mongoose.startSession();
  try {
    let snapshot: MatchSnapshot | null = null;
    await session.withTransaction(
      async () => {
        snapshot = await readSnapshot(session);
      },
      { readConcern: { level: 'snapshot' } },
    );
    if (!snapshot) {
      throw new HttpError(500, 'Failed to read consistent match snapshot');
    }
    return snapshot;
  } catch (error) {
    if (!isUnsupportedTransactionError(error)) {
      throw error;
    }
    return readSnapshot();
  } finally {
    await session.endSession();
  }
}

export async function simulateNextBall(matchId: string, forcedDelivery?: DeliveryInput) {
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new HttpError(404, `Match "${matchId}" not found`);
  }

  const result = await matchSimulator.stepMatch(matchId, forcedDelivery);
  return {
    match: formatMatchResponse(result.match),
    ball: result.ball ? serializeBall(result.ball) : null,
    phaseTransitioned: result.phaseTransitioned,
  };
}
