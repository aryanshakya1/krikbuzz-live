import { z } from 'zod';
import { loadServerDotenv } from './loadEnv.js';

loadServerDotenv();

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
  GEMINI_PRIMARY_QA_RPD: z.coerce.number().int().min(0).max(500).default(300),
  GEMINI_PRIMARY_SUMMARY_RPD: z.coerce.number().int().min(0).max(500).default(50),
  GEMINI_PRIMARY_MODERATION_RPD: z.coerce.number().int().min(0).max(500).default(50),
  GEMINI_MODERATION_BUDGET_RPD: z.coerce.number().int().min(0).max(500).default(350),
  GEMINI_FALLBACK_QA_RPD: z.coerce.number().int().min(0).max(500).default(50),
  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(5).default(5),
  CHAT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(10000).max(60000).default(10000),
  CHAT_USER_DAILY_MODERATION_LIMIT: z.coerce.number().int().min(1).max(500).default(60),
  CHAT_MODERATION_CACHE_TTL_MS: z.coerce.number().int().min(1000).max(86400000).default(3600000),
  CHAT_MODERATION_CACHE_MAX: z.coerce.number().int().min(10).max(10000).default(500),
  ASK_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(30).default(5),
  ASK_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(300000).default(60000),
  ASK_USER_DAILY_LIMIT: z.coerce.number().int().min(1).max(200).default(20),
  ASK_CACHE_TTL_MS: z.coerce.number().int().min(1000).max(300000).default(15000),
  ASK_CACHE_MAX: z.coerce.number().int().min(10).max(5000).default(300),
  ASK_OVERALL_DEADLINE_MS: z.coerce.number().int().min(500).max(60000).default(12000),
  SUMMARY_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(30).default(3),
  SUMMARY_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(300000).default(60000),
  SUMMARY_USER_DAILY_LIMIT: z.coerce.number().int().min(1).max(100).default(5),
  SUMMARY_OVERALL_DEADLINE_MS: z.coerce.number().int().min(500).max(60000).default(8000),
  PUSH_ENABLED: z.string().optional().default('false'),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().optional().default(''),
  PUSH_MAX_SUBSCRIPTIONS_PER_USER: z.coerce.number().int().min(1).max(10).default(3),
  PUSH_MAX_TOTAL_SUBSCRIPTIONS: z.coerce.number().int().min(1).max(500).default(25),
  PUSH_DISPATCH_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(5),
  PUSH_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(15000).default(5000),
  PUSH_NOTIFICATION_TTL_SECONDS: z.coerce.number().int().min(10).max(300).default(60),
  PUSH_MAX_QUEUE_SIZE: z.coerce.number().int().min(10).max(500).default(100),
  ADMIN_BOOTSTRAP_ON_STARTUP: z.string().optional().default('false'),
  ADMIN_NAME: z.string().optional().default('Match Admin'),
  ADMIN_EMAIL: z.string().optional().default(''),
  ADMIN_PASSWORD: z.string().optional().default(''),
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

  const primaryPurposeSum =
    raw.GEMINI_PRIMARY_QA_RPD + raw.GEMINI_PRIMARY_SUMMARY_RPD + raw.GEMINI_PRIMARY_MODERATION_RPD;
  if (primaryPurposeSum > raw.GEMINI_PRIMARY_RPD) {
    throw new Error(
      `Primary purpose allocations (${primaryPurposeSum}) exceed GEMINI_PRIMARY_RPD (${raw.GEMINI_PRIMARY_RPD})`,
    );
  }

  const fallbackPurposeSum = raw.GEMINI_MODERATION_BUDGET_RPD + raw.GEMINI_FALLBACK_QA_RPD;
  if (fallbackPurposeSum > raw.GEMINI_FALLBACK_RPD) {
    throw new Error(
      `Fallback purpose allocations (${fallbackPurposeSum}) exceed GEMINI_FALLBACK_RPD (${raw.GEMINI_FALLBACK_RPD})`,
    );
  }

  const pushEnabled = raw.PUSH_ENABLED.trim().toLowerCase() === 'true';
  const vapidPublicKey = raw.VAPID_PUBLIC_KEY.trim();
  const vapidPrivateKey = raw.VAPID_PRIVATE_KEY.trim();
  const vapidSubject = raw.VAPID_SUBJECT.trim();

  if (pushEnabled) {
    const pubBytes = Buffer.from(vapidPublicKey, 'base64url');
    const privBytes = Buffer.from(vapidPrivateKey, 'base64url');
    if (!/^[A-Za-z0-9_-]+$/.test(vapidPublicKey) || pubBytes.length !== 65) {
      throw new Error('VAPID_PUBLIC_KEY must be a valid base64url P-256 key when PUSH_ENABLED=true.');
    }
    if (!/^[A-Za-z0-9_-]+$/.test(vapidPrivateKey) || privBytes.length !== 32) {
      throw new Error('VAPID_PRIVATE_KEY must be a valid base64url EC private key when PUSH_ENABLED=true.');
    }
    const validSubject =
      /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(vapidSubject) ||
      /^https:\/\/[^\s]+$/i.test(vapidSubject);
    if (!validSubject) {
      throw new Error('VAPID_SUBJECT must be a valid mailto: or https:// URI when PUSH_ENABLED=true.');
    }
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
    PUSH_ENABLED: pushEnabled,
    VAPID_PUBLIC_KEY: vapidPublicKey,
    VAPID_PRIVATE_KEY: vapidPrivateKey,
    VAPID_SUBJECT: vapidSubject,
    ADMIN_BOOTSTRAP_ON_STARTUP:
      raw.ADMIN_BOOTSTRAP_ON_STARTUP.trim().toLowerCase() === 'true',
    ADMIN_NAME: raw.ADMIN_NAME.trim() || 'Match Admin',
    ADMIN_EMAIL: raw.ADMIN_EMAIL.trim().toLowerCase(),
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
