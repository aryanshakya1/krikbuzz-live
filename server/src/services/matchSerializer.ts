import type { ExtraType, IBall, ScoreSnapshot, WicketInfo } from '../models/Ball.js';
import type { IMatch } from '../models/Match.js';
import {
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  type GeneratedBallRecord,
} from './cricketEngine.js';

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

export interface CanonicalBall {
  matchId: string;
  cycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  deliveryNumber: number;
  batter: string;
  bowler: string;
  battingRuns: number;
  extras: number;
  extraType: ExtraType;
  isLegal: boolean;
  isFreeHit: boolean;
  wicket: WicketInfo;
  scoreSnapshot: ScoreSnapshot;
  createdAt: string;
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

export function serializeBall(
  ball: Pick<
    IBall | GeneratedBallRecord,
    | 'matchId'
    | 'cycle'
    | 'seq'
    | 'innings'
    | 'over'
    | 'deliveryNumber'
    | 'batter'
    | 'bowler'
    | 'battingRuns'
    | 'extras'
    | 'extraType'
    | 'isLegal'
    | 'isFreeHit'
    | 'wicket'
    | 'scoreSnapshot'
  > & { createdAt?: Date | string },
): CanonicalBall {
  const createdAt =
    ball.createdAt instanceof Date
      ? ball.createdAt.toISOString()
      : typeof ball.createdAt === 'string'
        ? ball.createdAt
        : new Date().toISOString();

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
    createdAt,
  };
}
