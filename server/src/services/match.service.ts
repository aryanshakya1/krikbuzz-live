import { HttpError } from '../middleware/errorHandler.js';
import { Ball } from '../models/Ball.js';
import { Match, type IMatch } from '../models/Match.js';
import {
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  type DeliveryInput,
} from './cricketEngine.js';
import { matchSimulator } from '../simulator/matchSimulator.js';

export interface FormattedMatch {
  matchId: string;
  cycle: number;
  format: 'T20';
  teams: IMatch['teams'];
  currentInnings: 1 | 2;
  battingTeam: 'home' | 'away';
  bowlingTeam: 'home' | 'away';
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  requiredRunRate: number | null;
  striker: string;
  nonStriker: string;
  currentBowler: string;
  freeHit: boolean;
  target: number | null;
  status: IMatch['status'];
  result: string | null;
  lastSeq: number;
  inningsStats: IMatch['inningsStats'];
  recentBalls: IMatch['recentBalls'];
  updatedAt: Date;
}

export function formatMatchResponse(doc: IMatch): FormattedMatch {
  return {
    matchId: doc.matchId,
    cycle: doc.cycle,
    format: doc.format,
    teams: doc.teams,
    currentInnings: doc.currentInnings,
    battingTeam: doc.battingTeam,
    bowlingTeam: doc.bowlingTeam,
    totalRuns: doc.totalRuns,
    wickets: doc.wickets,
    legalBalls: doc.legalBalls,
    overs: formatOvers(doc.legalBalls),
    runRate: calculateRunRate(doc.totalRuns, doc.legalBalls),
    requiredRunRate:
      doc.currentInnings === 2
        ? calculateRequiredRunRate(doc.target, doc.totalRuns, doc.legalBalls)
        : null,
    striker: doc.striker,
    nonStriker: doc.nonStriker,
    currentBowler: doc.currentBowler,
    freeHit: doc.freeHit,
    target: doc.target,
    status: doc.status,
    result: doc.result,
    lastSeq: doc.lastSeq,
    inningsStats: doc.inningsStats,
    recentBalls: doc.recentBalls,
    updatedAt: doc.updatedAt,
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

export async function getBallsSince(matchId: string, sinceSeq: number) {
  const match = await Match.findOne({ matchId }).select('lastSeq').lean();
  if (!match) {
    throw new HttpError(404, `Match "${matchId}" not found`);
  }

  return Ball.find({ matchId, seq: { $gt: sinceSeq, $lte: match.lastSeq } })
    .sort({ seq: 1 })
    .lean();
}

export async function simulateNextBall(matchId: string, forcedDelivery?: DeliveryInput) {
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new HttpError(404, `Match "${matchId}" not found`);
  }

  const result = await matchSimulator.stepMatch(matchId, forcedDelivery);
  return {
    match: formatMatchResponse(result.match),
    ball: result.ball,
    phaseTransitioned: result.phaseTransitioned,
  };
}
