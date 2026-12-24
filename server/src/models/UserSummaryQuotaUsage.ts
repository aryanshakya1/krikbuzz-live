import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IUserSummaryQuotaUsage extends Document {
  userId: Types.ObjectId;
  pacificDate: string;
  used: number;
  updatedAt: Date;
}

const userSummaryQuotaUsageSchema = new Schema<IUserSummaryQuotaUsage>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    pacificDate: { type: String, required: true },
    used: { type: Number, required: true, default: 0 },
  },
  {
    versionKey: false,
    timestamps: { createdAt: false, updatedAt: true },
  },
);

userSummaryQuotaUsageSchema.index({ userId: 1, pacificDate: 1 }, { unique: true });
userSummaryQuotaUsageSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 3 * 24 * 60 * 60 });

export const UserSummaryQuotaUsage = mongoose.model<IUserSummaryQuotaUsage>(
  'UserSummaryQuotaUsage',
  userSummaryQuotaUsageSchema,
);
