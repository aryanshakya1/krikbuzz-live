import type { BallFields, ExtraType, ScoreSnapshot, WicketInfo } from '../models/Ball.js';
import type { IMatch } from '../models/Match.js';
import { generateBallCommentarySafe } from './commentary/commentaryEngine.js';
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
  commentary?: string;
  createdAt: string;
}

export interface CompactBallDocument {
  matchId: string;
  cycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  v: 2;
  dn: number;
  bt: string;
  bw: string;
  r: number;
  sr: number;
  sw: number;
  sb: number;
  ex?: number;
  et?: number;
  fh?: number;
  wk?: number;
  wo?: string;
  tg?: number;
  createdAt?: Date;
}

const WICKET_KIND_TO_CODE: Record<string, number> = {
  bowled: 0,
  caught: 1,
  lbw: 2,
  run_out: 3,
};

const CODE_TO_WICKET_KIND: Record<number, string> = {
  0: 'bowled',
  1: 'caught',
  2: 'lbw',
  3: 'run_out',
};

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

/**
 * Encodes a canonical ball record into a lossless compact v2 BSON document.
 */
export function toCompactBallDoc(
  ball: GeneratedBallRecord | CanonicalBall,
  createdAt?: Date,
): CompactBallDocument {
  const doc: CompactBallDocument = {
    matchId: ball.matchId,
    cycle: ball.cycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    v: 2,
    dn: ball.deliveryNumber,
    bt: ball.batter,
    bw: ball.bowler,
    r: ball.battingRuns,
    sr: ball.scoreSnapshot.runs,
    sw: ball.scoreSnapshot.wickets,
    sb: ball.scoreSnapshot.legalBalls,
  };

  if (ball.extraType === 'wide') {
    doc.et = 1;
  } else if (ball.extraType === 'no_ball') {
    doc.et = 2;
  }

  const expectedDefaultExtra = ball.extraType === 'none' ? 0 : 1;
  if (ball.extras !== expectedDefaultExtra) {
    doc.ex = ball.extras;
  }

  if (ball.isFreeHit) {
    doc.fh = 1;
  }

  if (ball.wicket.isWicket && ball.wicket.kind) {
    doc.wk = WICKET_KIND_TO_CODE[ball.wicket.kind] ?? 0;
    if (ball.wicket.playerOut && ball.wicket.playerOut !== ball.batter) {
      doc.wo = ball.wicket.playerOut;
    }
  }

  if (ball.scoreSnapshot.target !== null) {
    doc.tg = ball.scoreSnapshot.target;
  }

  if (createdAt) {
    doc.createdAt = createdAt;
  }

  return doc;
}

export type BallLike =
  | (Partial<BallFields> & {
      matchId: string;
      cycle: number;
      seq: number;
      innings: 1 | 2;
      over: number;
      createdAt?: Date | string;
    })
  | GeneratedBallRecord;

/**
 * Decodes either a compact v2 MongoDB document or a legacy v1 document/GeneratedBallRecord
 * into the exact canonical public API / WebSocket Ball representation.
 */
export function serializeBall(ball: BallLike): CanonicalBall {
  const raw = ball as Partial<BallFields> & Partial<GeneratedBallRecord> & { createdAt?: Date | string };
  const createdAt =
    raw.createdAt instanceof Date
      ? raw.createdAt.toISOString()
      : typeof raw.createdAt === 'string'
        ? raw.createdAt
        : new Date().toISOString();

  // Compact v2 path
  if (raw.v === 2 || raw.sr !== undefined) {
    const extraType: ExtraType = raw.et === 1 ? 'wide' : raw.et === 2 ? 'no_ball' : 'none';
    const isLegal = extraType === 'none';
    const extras = raw.ex !== undefined ? raw.ex : extraType === 'none' ? 0 : 1;
    const batter = raw.bt ?? '';
    const runs = raw.sr ?? 0;
    const wickets = raw.sw ?? 0;
    const legalBalls = raw.sb ?? 0;
    const target = raw.tg ?? null;
    const isWicket = raw.wk !== undefined;

    const canonical: CanonicalBall = {
      matchId: raw.matchId!,
      cycle: raw.cycle!,
      seq: raw.seq!,
      innings: raw.innings!,
      over: raw.over!,
      deliveryNumber: raw.dn ?? 1,
      batter,
      bowler: raw.bw ?? '',
      battingRuns: raw.r ?? 0,
      extras,
      extraType,
      isLegal,
      isFreeHit: raw.fh === 1,
      wicket: isWicket
        ? {
            isWicket: true,
            kind: CODE_TO_WICKET_KIND[raw.wk!] ?? 'bowled',
            playerOut: raw.wo ?? batter,
          }
        : { isWicket: false, kind: null, playerOut: null },
      scoreSnapshot: {
        runs,
        wickets,
        legalBalls,
        overs: formatOvers(legalBalls),
        runRate: calculateRunRate(runs, legalBalls),
        requiredRunRate:
          raw.innings === 2 ? calculateRequiredRunRate(target, runs, legalBalls) : null,
        target,
      },
      createdAt,
    };
    canonical.commentary = generateBallCommentarySafe(canonical);
    return canonical;
  }

  // Legacy v1 / GeneratedBallRecord path
  const legacyCanonical: CanonicalBall = {
    matchId: raw.matchId!,
    cycle: raw.cycle!,
    seq: raw.seq!,
    innings: raw.innings!,
    over: raw.over!,
    deliveryNumber: raw.deliveryNumber!,
    batter: raw.batter!,
    bowler: raw.bowler!,
    battingRuns: raw.battingRuns!,
    extras: raw.extras!,
    extraType: raw.extraType!,
    isLegal: raw.isLegal!,
    isFreeHit: raw.isFreeHit!,
    wicket: {
      isWicket: raw.wicket!.isWicket,
      kind: raw.wicket!.kind,
      playerOut: raw.wicket!.playerOut,
    },
    scoreSnapshot: {
      runs: raw.scoreSnapshot!.runs,
      wickets: raw.scoreSnapshot!.wickets,
      legalBalls: raw.scoreSnapshot!.legalBalls,
      overs: raw.scoreSnapshot!.overs,
      runRate: raw.scoreSnapshot!.runRate,
      requiredRunRate: raw.scoreSnapshot!.requiredRunRate,
      target: raw.scoreSnapshot!.target,
    },
    createdAt,
  };
  legacyCanonical.commentary = generateBallCommentarySafe(legacyCanonical);
  return legacyCanonical;
}
