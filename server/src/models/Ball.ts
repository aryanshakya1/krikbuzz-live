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

export interface IBall extends Document {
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
  createdAt: Date;
}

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
    deliveryNumber: { type: Number, required: true },
    batter: { type: String, required: true },
    bowler: { type: String, required: true },
    battingRuns: { type: Number, required: true },
    extras: { type: Number, required: true },
    extraType: { type: String, enum: ['none', 'wide', 'no_ball'], required: true },
    isLegal: { type: Boolean, required: true },
    isFreeHit: { type: Boolean, required: true, default: false },
    wicket: { type: wicketSchema, required: true },
    scoreSnapshot: { type: scoreSnapshotSchema, required: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// Mandatory unique compound index for ordered replay and duplicate prevention.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
// Supports match-cycle and over-based queries (predictions settlement & Q&A).
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });

export const Ball = mongoose.model<IBall>('Ball', ballSchema);
