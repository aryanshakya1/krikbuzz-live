import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IUserChatQuotaUsage extends Document {
  userId: Types.ObjectId;
  pacificDate: string;
  used: number;
  updatedAt: Date;
}

const userChatQuotaUsageSchema = new Schema<IUserChatQuotaUsage>(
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

userChatQuotaUsageSchema.index({ userId: 1, pacificDate: 1 }, { unique: true });
// Bounded 3-day retention for per-user daily moderation counters without affecting active today records.
userChatQuotaUsageSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 3 * 24 * 60 * 60 });

export const UserChatQuotaUsage = mongoose.model<IUserChatQuotaUsage>(
  'UserChatQuotaUsage',
  userChatQuotaUsageSchema,
);
