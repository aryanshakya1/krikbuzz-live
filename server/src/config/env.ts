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
  AI_ENABLED: z.string().optional().default('false'),
  GEMINI_DECISIONS_API_ENABLED: z.string().optional().default('false'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(8000),
  GEMINI_PRIMARY_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
  GEMINI_FALLBACK_MODEL: z.string().trim().min(1).default('gemini-3.1-flash-lite'),
  GEMINI_MODERATION_MODEL: z.string().trim().min(1).default('gemini-3.1-flash-lite'),
  GEMINI_PRIMARY_RPM: z.coerce.number().int().min(1).max(15).default(12),
  GEMINI_PRIMARY_TPM: z.coerce.number().int().min(1000).max(250000).default(200000),
  GEMINI_PRIMARY_RPD: z.coerce.number().int().min(1).max(500).default(450),
  GEMINI_FALLBACK_RPM: z.coerce.number().int().min(1).max(15).default(12),
  GEMINI_FALLBACK_TPM: z.coerce.number().int().min(1000).max(250000).default(200000),
  GEMINI_FALLBACK_RPD: z.coerce.number().int().min(1).max(500).default(450),
  GEMINI_MODERATION_RPM: z.coerce.number().int().min(1).max(200).default(12),
  GEMINI_MODERATION_TPM: z.coerce.number().int().min(1000).max(250000).default(200000),
  GEMINI_MODERATION_RPD: z.coerce.number().int().min(1).max(10000).default(450),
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
    AI_ENABLED: raw.AI_ENABLED.trim().toLowerCase() === 'true',
    GEMINI_DECISIONS_API_ENABLED:
      raw.GEMINI_DECISIONS_API_ENABLED.trim().toLowerCase() === 'true',
    GEMINI_API_KEY: raw.GEMINI_API_KEY.trim(),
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
