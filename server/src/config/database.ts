import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

export type DatabaseStatus = 'connected' | 'disconnected' | 'not_configured';

/**
 * Reports actual MongoDB connection state without ever faking connectivity.
 */
export function getDatabaseStatus(): DatabaseStatus {
  if (!env.MONGODB_URI.trim()) {
    return 'not_configured';
  }
  return mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
}

/**
 * Connects to MongoDB if MONGODB_URI is provided.
 * During initial scaffolding, missing credentials log a warning instead of crashing.
 */
export async function connectDatabase(): Promise<void> {
  const uri = env.MONGODB_URI.trim();
  if (!uri) {
    logger.warn('MONGODB_URI is not configured; starting without database connection');
    return;
  }

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
    });
    logger.info('Connected to MongoDB');
  } catch (error) {
    logger.error('Failed to connect to MongoDB', {
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB');
  }
}
