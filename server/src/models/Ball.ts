import mongoose, { Schema, type Document } from 'mongoose';

export type ExtraType = 'none' | 'wide' | 'no_ball';

export interface WicketInfo {
  isWicket: boolean;
  kind: string | null;
  playerOut: string | null;
}

export interface ScoreSnapshot {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  requiredRunRate: number | null;
  target: number | null;
}

/**
 * Ball document supporting both:
 * - Compact v2 storage (short keys, omitted defaults, derived snapshot fields computed on read)
 * - Legacy v1 storage (full nested wicket/scoreSnapshot fields for backward compatibility)
 */
export interface BallFields {
  matchId: string;
  cycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;

  // Compact v2 fields
  v?: number;
  dn?: number;
  bt?: string;
  bw?: string;
  r?: number;
  ex?: number;
  et?: number; // 1 = wide, 2 = no_ball (omitted when 'none')
  fh?: number; // 1 = free hit (omitted when false)
  wk?: number; // 0 = bowled, 1 = caught, 2 = lbw, 3 = run_out
  wo?: string; // playerOut (omitted when same as batter)
  sr?: number;
  sw?: number;
  sb?: number;
  tg?: number;

  // Legacy v1 fields (kept optional for backward-compatible reads)
  deliveryNumber?: number;
  batter?: string;
  bowler?: string;
  battingRuns?: number;
  extras?: number;
  extraType?: ExtraType;
  isLegal?: boolean;
  isFreeHit?: boolean;
  wicket?: WicketInfo;
  scoreSnapshot?: ScoreSnapshot;

  createdAt: Date;
}

export interface IBall extends Document, BallFields {}

const wicketSchema = new Schema<WicketInfo>(
  {
    isWicket: { type: Boolean, required: true, default: false },
    kind: { type: String, default: null },
    playerOut: { type: String, default: null },
  },
  { _id: false },
);

const scoreSnapshotSchema = new Schema<ScoreSnapshot>(
  {
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    legalBalls: { type: Number, required: true },
    overs: { type: String, required: true },
    runRate: { type: Number, required: true },
    requiredRunRate: { type: Number, default: null },
    target: { type: Number, default: null },
  },
  { _id: false },
);

const ballSchema = new Schema<IBall>(
  {
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true },
    seq: { type: Number, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true },

    // Compact v2 fields
    v: { type: Number },
    dn: { type: Number },
    bt: { type: String },
    bw: { type: String },
    r: { type: Number },
    ex: { type: Number },
    et: { type: Number },
    fh: { type: Number },
    wk: { type: Number },
    wo: { type: String },
    sr: { type: Number },
    sw: { type: Number },
    sb: { type: Number },
    tg: { type: Number },

    // Legacy v1 fields (optional for backward compatibility)
    deliveryNumber: { type: Number },
    batter: { type: String },
    bowler: { type: String },
    battingRuns: { type: Number },
    extras: { type: Number },
    extraType: { type: String, enum: ['none', 'wide', 'no_ball'] },
    isLegal: { type: Boolean },
    isFreeHit: { type: Boolean },
    wicket: { type: wicketSchema },
    scoreSnapshot: { type: scoreSnapshotSchema },
  },
  {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// Mandatory unique compound index for ordered replay and duplicate prevention.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
// Supports match-cycle and over-based queries (predictions settlement & Q&A).
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });

export const Ball = mongoose.model<IBall>('Ball', ballSchema);
