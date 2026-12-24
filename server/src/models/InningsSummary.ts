import mongoose, { Schema, type Document } from 'mongoose';

export type SummaryStyle = 'balanced' | 'batting_focused' | 'bowling_focused';

export interface IInningsSummary extends Document {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  finalSeq: number;
  summaryVersion: string;
  selectedHighlightIds: string[];
  summaryStyle: SummaryStyle;
  modelName: string;
  generatedAt: Date;
}

const inningsSummarySchema = new Schema<IInningsSummary>(
  {
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    finalSeq: { type: Number, required: true },
    summaryVersion: { type: String, required: true, default: 'v1' },
    selectedHighlightIds: {
      type: [String],
      required: true,
      validate: {
        validator: (arr: string[]) => arr.length === 3 && new Set(arr).size === 3,
        message: 'selectedHighlightIds must contain exactly 3 unique IDs',
      },
    },
    summaryStyle: {
      type: String,
      enum: ['balanced', 'batting_focused', 'bowling_focused'],
      required: true,
    },
    modelName: { type: String, required: true },
    generatedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
    timestamps: false,
  },
);

inningsSummarySchema.index(
  { matchId: 1, cycle: 1, innings: 1, finalSeq: 1, summaryVersion: 1 },
  { unique: true },
);

export const InningsSummary = mongoose.model<IInningsSummary>(
  'InningsSummary',
  inningsSummarySchema,
);
