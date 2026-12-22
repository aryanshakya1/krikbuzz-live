import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  MONGODB_URI: z.string().optional().default(''),
  JWT_SECRET: z.string().optional().default(''),
  JWT_EXPIRES_IN: z.string().default('7d'),
  SIMULATOR_ENABLED: z.string().optional().default(''),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;

if (raw.NODE_ENV === 'production' && raw.JWT_SECRET.trim().length < 32) {
  console.error('JWT_SECRET must be at least 32 characters in production.');
  process.exit(1);
}

export const env = {
  ...raw,
  JWT_SECRET:
    raw.JWT_SECRET.trim() || 'krikbuzz-dev-only-jwt-secret-change-before-production',
  SIMULATOR_ENABLED:
    raw.SIMULATOR_ENABLED !== ''
      ? raw.SIMULATOR_ENABLED === 'true'
      : raw.NODE_ENV !== 'test',
};
