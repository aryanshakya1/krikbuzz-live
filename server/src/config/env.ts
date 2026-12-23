import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

export const MAX_COMPETITION_SIMULATOR_INTERVAL_MS = 3000;
export const MIN_SIMULATOR_INTERVAL_MS = 500;
export const DEFAULT_SIMULATOR_INTERVAL_MS = 2500;

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  MONGODB_URI: z.string().optional().default(''),
  JWT_SECRET: z.string().optional().default(''),
  JWT_EXPIRES_IN: z.string().default('7d'),
  SIMULATOR_ENABLED: z.string().optional().default(''),
  SIMULATOR_INTERVAL_MS: z.coerce
    .number()
    .int('SIMULATOR_INTERVAL_MS must be an integer')
    .min(
      MIN_SIMULATOR_INTERVAL_MS,
      `SIMULATOR_INTERVAL_MS must be at least ${MIN_SIMULATOR_INTERVAL_MS} ms`,
    )
    .max(
      MAX_COMPETITION_SIMULATOR_INTERVAL_MS,
      `SIMULATOR_INTERVAL_MS must not exceed ${MAX_COMPETITION_SIMULATOR_INTERVAL_MS} ms for competition compliance`,
    )
    .default(DEFAULT_SIMULATOR_INTERVAL_MS),
});

export function parseEnv(rawEnv: Record<string, string | undefined>) {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    throw new Error(
      `Invalid environment configuration: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`,
    );
  }

  const raw = parsed.data;
  if (raw.NODE_ENV === 'production' && raw.JWT_SECRET.trim().length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production.');
  }

  return {
    ...raw,
    JWT_SECRET:
      raw.JWT_SECRET.trim() || 'krikbuzz-dev-only-jwt-secret-change-before-production',
    SIMULATOR_ENABLED:
      raw.SIMULATOR_ENABLED !== ''
        ? raw.SIMULATOR_ENABLED === 'true'
        : raw.NODE_ENV !== 'test',
  };
}

let envResult: ReturnType<typeof parseEnv>;
try {
  envResult = parseEnv(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

export const env = envResult;
