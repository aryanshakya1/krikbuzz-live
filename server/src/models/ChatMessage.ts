import mongoose, { Schema, type Document, type Types } from 'mongoose';

export interface IChatMessage extends Document {
  matchId: string;
  userId: Types.ObjectId;
  displayName: string;
  text: string;
  createdAt: Date;
}

const chatMessageSchema = new Schema<IChatMessage>(
  {
    matchId: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    displayName: { type: String, required: true, maxlength: 80 },
    text: { type: String, required: true, maxlength: 280 },
  },
  {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
  },
);

// Supports recent match chat retrieval and stable cursor pagination (createdAt + _id).
chatMessageSchema.index({ matchId: 1, createdAt: -1, _id: -1 });

export const ChatMessage = mongoose.model<IChatMessage>('ChatMessage', chatMessageSchema);
