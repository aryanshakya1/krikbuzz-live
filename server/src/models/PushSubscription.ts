import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface IPushSubscription extends Document {
  userId: Types.ObjectId;
  matchId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  expirationTime: number | null;
  lastSuccessfulDeliveryAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const pushSubscriptionSchema = new Schema<IPushSubscription>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    matchId: { type: String, required: true, trim: true },
    endpoint: { type: String, required: true, trim: true },
    keys: {
      p256dh: { type: String, required: true, trim: true },
      auth: { type: String, required: true, trim: true },
    },
    expirationTime: { type: Number, default: null },
    lastSuccessfulDeliveryAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

pushSubscriptionSchema.index({ endpoint: 1 }, { unique: true });
pushSubscriptionSchema.index({ userId: 1, matchId: 1 });
pushSubscriptionSchema.index({ matchId: 1 });

export const PushSubscription = mongoose.model<IPushSubscription>(
  'PushSubscription',
  pushSubscriptionSchema,
);
