import mongoose, { Schema, type Document } from 'mongoose';

export interface IAiQuotaUsage extends Document {
  modelName: string;
  pacificDate: string;
  requestsUsed: number;
  tokensUsed: number;
  purposeUsage: {
    moderation: number;
    qa: number;
    summary: number;
    smoke_test: number;
  };
  cooldownUntil: Date | null;
  updatedAt: Date;
}

const aiQuotaUsageSchema = new Schema<IAiQuotaUsage>(
  {
    modelName: { type: String, required: true },
    pacificDate: { type: String, required: true },
    requestsUsed: { type: Number, required: true, default: 0 },
    tokensUsed: { type: Number, required: true, default: 0 },
    purposeUsage: {
      moderation: { type: Number, required: true, default: 0 },
      qa: { type: Number, required: true, default: 0 },
      summary: { type: Number, required: true, default: 0 },
      smoke_test: { type: Number, required: true, default: 0 },
    },
    cooldownUntil: { type: Date, default: null },
  },
  {
    versionKey: false,
    timestamps: { createdAt: false, updatedAt: true },
  },
);

aiQuotaUsageSchema.index({ modelName: 1, pacificDate: 1 }, { unique: true });
// Bounded 30-day retention for historical quota records without removing active/recent counters.
aiQuotaUsageSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export const AiQuotaUsage = mongoose.model<IAiQuotaUsage>('AiQuotaUsage', aiQuotaUsageSchema);
