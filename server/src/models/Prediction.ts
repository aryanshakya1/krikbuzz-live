import mongoose, { Schema, type Document, type Types } from 'mongoose';

export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'pending' | 'settled' | 'void';

export interface IPrediction extends Document {
  userId: Types.ObjectId;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number;
  settledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const predictionSchema = new Schema<IPrediction>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true, min: 1, max: 20 },
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    status: {
      type: String,
      enum: ['pending', 'settled', 'void'],
      required: true,
      default: 'pending',
    },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, enum: ['0-5', '6-10', '11+', null], default: null },
    points: { type: Number, required: true, default: 0 },
    settledAt: { type: Date, default: null },
  },
  {
    versionKey: false,
    timestamps: true,
  },
);

// Mandatory compound unique index: one prediction per fan per match/cycle/innings/over.
predictionSchema.index(
  { matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 },
  { unique: true },
);

// Supports fast over settlement lookups.
predictionSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1, status: 1 });

// Supports leaderboard aggregation across settled predictions for a match.
predictionSchema.index({ matchId: 1, status: 1, userId: 1 });

// Supports fetching a fan's own predictions in a cycle.
predictionSchema.index({ matchId: 1, userId: 1, cycle: 1, innings: 1, over: 1 });

export const Prediction = mongoose.model<IPrediction>('Prediction', predictionSchema);
