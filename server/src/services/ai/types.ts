export type AiPurpose = 'moderation' | 'qa' | 'summary' | 'smoke_test';

export type AiErrorCode =
  | 'AI_DISABLED'
  | 'CONFIGURATION_ERROR'
  | 'INVALID_MODEL'
  | 'QUOTA_EXHAUSTED'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'VALIDATION_ERROR'
  | 'PROVIDER_ERROR';

export interface ModelQuotaConfig {
  rpm: number;
  tpm: number;
  rpd: number;
  /** Daily requests reserved exclusively for critical purposes (moderation, qa, summary). */
  reservedRpd: number;
  /** Optional explicit per-purpose daily budgets (sum must not exceed rpd). */
  purposeBudgets?: Partial<Record<AiPurpose, number>>;
}

export interface AiUsageMetadata {
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
}

export interface TextGenerationResult {
  text: string;
  model: string;
  fallbackUsed: boolean;
  latencyMs: number;
  usage: AiUsageMetadata | null;
}

export interface StructuredGenerationResult<T> {
  data: T;
  model: string;
  fallbackUsed: boolean;
  latencyMs: number;
  usage: AiUsageMetadata | null;
}

export type ModerationStatus = 'allowed' | 'rejected' | 'unavailable';

export interface ModerationResult {
  status: ModerationStatus;
  allowed: boolean;
  flagged: boolean;
  reason: string;
  confidence: number | null;
  model: string;
  provider: 'decisions_api' | 'flash_lite' | 'fallback';
  fallbackUsed: boolean;
  errorCode?: AiErrorCode;
  latencyMs: number;
  usage: AiUsageMetadata | null;
}

export interface QuotaSnapshot {
  model: string;
  pacificDate: string;
  rpmUsed: number;
  rpmLimit: number;
  tpmUsed: number;
  tpmLimit: number;
  rpdUsed: number;
  rpdLimit: number;
  reservedRpd: number;
  purposeUsed: Record<AiPurpose, number>;
  purposeLimits: Partial<Record<AiPurpose, number>>;
  cooldownUntil: string | null;
}

/**
 * Strips Gemini API keys (AIza...) and any explicitly supplied secret values from error text.
 */
export function redactSecrets(input: string, extraSecrets: string[] = []): string {
  let sanitized = input.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]');
  sanitized = sanitized.replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED_API_KEY]');
  for (const secret of extraSecrets) {
    const trimmed = secret.trim();
    if (trimmed.length >= 8) {
      sanitized = sanitized.split(trimmed).join('[REDACTED_SECRET]');
    }
  }
  return sanitized;
}

export class AiError extends Error {
  public readonly code: AiErrorCode;
  public readonly statusCode: number;
  public readonly retryable: boolean;
  public readonly model?: string;

  constructor(
    code: AiErrorCode,
    message: string,
    options?: { statusCode?: number; retryable?: boolean; model?: string },
  ) {
    super(redactSecrets(message));
    this.name = 'AiError';
    this.code = code;
    this.statusCode = options?.statusCode ?? 503;
    this.retryable = options?.retryable ?? false;
    this.model = options?.model;
  }
}
