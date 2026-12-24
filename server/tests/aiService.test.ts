import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { parseEnv } from '../src/config/env.js';
import {
  AiError,
  AiService,
  QuotaManager,
  getPacificDateString,
  redactSecrets,
  type GeminiClientAdapter,
} from '../src/services/ai/index.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/testDb.js';

function createMockClient(overrides: Partial<GeminiClientAdapter> = {}): GeminiClientAdapter {
  return {
    listModels: vi.fn(async () => [
      { name: 'gemini-3.5-flash-lite', supportedActions: ['generateContent'] },
      { name: 'gemini-3.1-flash-lite', supportedActions: ['generateContent'] },
    ]),
    generateContent: vi.fn(async () => ({
      text: 'OK',
      usage: { promptTokens: 10, candidatesTokens: 5, totalTokens: 15 },
    })),
    createDecision: vi.fn(async () => ({
      flagged: false,
      confidence: 0.96,
      usage: { promptTokens: 12, candidatesTokens: 0, totalTokens: 12 },
    })),
    ...overrides,
  };
}

describe('Gemini AI Service & Quota Manager (Phase 3A)', () => {
  beforeAll(async () => {
    await connectTestDb();
  }, 60000);

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  it('handles AI disabled mode and missing/invalid configuration safely', async () => {
    const disabled = new AiService({
      config: { enabled: false, apiKey: '' },
      client: createMockClient(),
    });
    expect(disabled.isEnabled()).toBe(false);
    await expect(disabled.generateText({ prompt: 'Hello' })).rejects.toMatchObject({
      code: 'AI_DISABLED',
      statusCode: 503,
    });

    const modDisabled = await disabled.moderateMessage('Hello fans');
    expect(modDisabled).toMatchObject({
      status: 'unavailable',
      allowed: false,
      flagged: true,
      errorCode: 'AI_DISABLED',
      provider: 'fallback',
      fallbackUsed: true,
    });

    const missingKey = new AiService({
      config: { enabled: true, apiKey: '' },
      client: createMockClient(),
    });
    await expect(missingKey.generateText({ prompt: 'Hello' })).rejects.toMatchObject({
      code: 'CONFIGURATION_ERROR',
      statusCode: 500,
    });

    expect(() => parseEnv({ GEMINI_TIMEOUT_MS: '100' })).toThrow(/Invalid environment configuration/);
    expect(() => parseEnv({ GEMINI_PRIMARY_RPM: '999' })).toThrow(/Invalid environment configuration/);
  });

  it('supports text generation and Zod-validated structured JSON generation', async () => {
    const client = createMockClient({
      generateContent: vi
        .fn()
        .mockResolvedValueOnce({
          text: 'Match score is 42/0.',
          usage: { promptTokens: 20, candidatesTokens: 10, totalTokens: 30 },
        })
        .mockResolvedValueOnce({
          text: '```json\n{"answer":"42/0","confidence":0.95}\n```',
          usage: { promptTokens: 25, candidatesTokens: 12, totalTokens: 37 },
        })
        .mockResolvedValueOnce({
          text: '{"answer":123}',
          usage: { promptTokens: 25, candidatesTokens: 5, totalTokens: 30 },
        }),
    });

    const service = new AiService({
      config: { enabled: true, apiKey: 'AIzaTestKey12345678901234567890', maxRetries: 0 },
      client,
    });

    const textRes = await service.generateText({ prompt: 'Score?' });
    expect(textRes.text).toBe('Match score is 42/0.');
    expect(textRes.model).toBe('gemini-3.5-flash-lite');
    expect(textRes.fallbackUsed).toBe(false);
    expect(textRes.usage?.totalTokens).toBe(30);

    const schema = z.object({ answer: z.string(), confidence: z.number() });
    const structRes = await service.generateStructured({ prompt: 'Score?', schema });
    expect(structRes.data).toEqual({ answer: '42/0', confidence: 0.95 });

    await expect(service.generateStructured({ prompt: 'Score?', schema })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: 502,
    });
  });

  it('handles invalid model, timeout, HTTP 429, provider failure, and fallback cleanly', async () => {
    const apiKey = 'AIzaSecretKeyShouldNeverLeak987654321';

    // Invalid model on both primary and fallback
    const invalidClient = createMockClient({
      generateContent: vi.fn().mockRejectedValue(Object.assign(new Error(`404 NOT_FOUND for key=${apiKey}`), { status: 404 })),
    });
    const invalidSvc = new AiService({
      config: { enabled: true, apiKey, maxRetries: 0 },
      client: invalidClient,
    });
    await expect(invalidSvc.generateText({ prompt: 'Hi' })).rejects.toMatchObject({
      code: 'INVALID_MODEL',
      statusCode: 400,
    });

    // Timeout on primary -> falls back to secondary and succeeds
    const timeoutThenOkClient = createMockClient({
      generateContent: vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error('Request timed out'), { name: 'TimeoutError' }))
        .mockResolvedValueOnce({ text: 'Fallback ok', usage: null }),
    });
    const timeoutSvc = new AiService({
      config: { enabled: true, apiKey, maxRetries: 0 },
      client: timeoutThenOkClient,
    });
    const fallbackRes = await timeoutSvc.generateText({ prompt: 'Hi' });
    expect(fallbackRes.text).toBe('Fallback ok');
    expect(fallbackRes.model).toBe('gemini-3.1-flash-lite');
    expect(fallbackRes.fallbackUsed).toBe(true);

    // HTTP 429 does not retry aggressively and sets cooldown
    const rateLimitClient = createMockClient({
      generateContent: vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 }))
        .mockRejectedValueOnce(Object.assign(new Error('500 Internal Server Error'), { status: 500 })),
    });
    const rateLimitSvc = new AiService({
      config: { enabled: true, apiKey, maxRetries: 1 },
      client: rateLimitClient,
    });
    await expect(rateLimitSvc.generateText({ prompt: 'Hi' })).rejects.toBeInstanceOf(AiError);
    // Primary called once (no 429 retry), fallback called twice (1 + 1 retry on 500)
    expect(rateLimitClient.generateContent).toHaveBeenCalledTimes(3);
    const snap = await rateLimitSvc.quotaManager.getSnapshot('gemini-3.5-flash-lite');
    expect(snap?.cooldownUntil).not.toBeNull();
  });

  it('routes moderation to gemini-3.1-flash-lite without calling Decisions API and distinguishes allowed/rejected/unavailable', async () => {
    const client = createMockClient({
      generateContent: vi
        .fn()
        .mockResolvedValueOnce({
          text: '{"flagged":false,"reason":"Clean"}',
          usage: { promptTokens: 15, candidatesTokens: 8, totalTokens: 23 },
        })
        .mockResolvedValueOnce({
          text: '{"flagged":true,"reason":"Abusive language"}',
          usage: { promptTokens: 15, candidatesTokens: 8, totalTokens: 23 },
        })
        .mockRejectedValue(new Error('All providers down')),
    });

    const service = new AiService({
      config: { enabled: true, apiKey: 'AIzaTestKey12345678901234567890', maxRetries: 0 },
      client,
    });

    const allowedRes = await service.moderateMessage('great six!');
    expect(allowedRes).toMatchObject({
      status: 'allowed',
      allowed: true,
      flagged: false,
      model: 'gemini-3.1-flash-lite',
      provider: 'flash_lite',
      fallbackUsed: false,
    });
    expect(client.createDecision).not.toHaveBeenCalled();

    const rejectedRes = await service.moderateMessage('abusive message');
    expect(rejectedRes).toMatchObject({
      status: 'rejected',
      allowed: false,
      flagged: true,
      model: 'gemini-3.1-flash-lite',
      provider: 'flash_lite',
      fallbackUsed: false,
    });

    const unavailableRes = await service.moderateMessage('another message');
    expect(unavailableRes).toMatchObject({
      status: 'unavailable',
      allowed: false,
      flagged: true,
      errorCode: 'PROVIDER_ERROR',
      provider: 'fallback',
      fallbackUsed: true,
    });
    expect(client.createDecision).not.toHaveBeenCalled();
  });

  it('supports optional Decisions API only when explicitly enabled and accounts for retried attempts', async () => {
    const client = createMockClient({
      createDecision: vi
        .fn()
        .mockResolvedValueOnce({ flagged: true, confidence: 0.99, usage: { promptTokens: 10, candidatesTokens: 0, totalTokens: 10 } }),
      generateContent: vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error('Request timed out'), { name: 'TimeoutError' }))
        .mockResolvedValueOnce({ text: 'Recovered on retry', usage: { promptTokens: 10, candidatesTokens: 5, totalTokens: 15 } }),
    });

    const service = new AiService({
      config: {
        enabled: true,
        decisionsApiEnabled: true,
        moderationModel: 'gemini-decision-2',
        apiKey: 'AIzaTestKey12345678901234567890',
        maxRetries: 1,
      },
      client,
    });

    const modRes = await service.moderateMessage('abusive text');
    expect(modRes).toMatchObject({
      status: 'rejected',
      allowed: false,
      flagged: true,
      provider: 'decisions_api',
    });
    expect(client.createDecision).toHaveBeenCalledTimes(1);

    const genRes = await service.generateText({ prompt: 'Score?' });
    expect(genRes.text).toBe('Recovered on retry');
    const snap = await service.quotaManager.getSnapshot('gemini-3.5-flash-lite');
    // 1 initial timed-out attempt + 1 retry attempt = 2 reservations counted
    expect(snap?.rpdUsed).toBe(2);
  });

  it('enforces concurrent daily-limit reservations and Pacific Time DST/midnight resets', async () => {
    // 5 concurrent reservations against rpd: 2 in MongoDB -> strictly 2 succeed, 3 rejected
    const qmDaily = new QuotaManager({
      'gemini-3.1-flash-lite': { rpm: 10, tpm: 10000, rpd: 2, reservedRpd: 0 },
    });
    const dailyResults = await Promise.allSettled(
      Array.from({ length: 5 }, () => qmDaily.reserve('gemini-3.1-flash-lite', 50, 'moderation')),
    );
    expect(dailyResults.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(dailyResults.filter((r) => r.status === 'rejected')).toHaveLength(3);

    // Pacific Daylight Time (July: PDT = UTC-7 -> midnight PT is 07:00 UTC)
    expect(getPacificDateString(new Date('2026-07-15T06:59:00.000Z'))).toBe('2026-07-14');
    expect(getPacificDateString(new Date('2026-07-15T07:01:00.000Z'))).toBe('2026-07-15');
  });

  it('enforces concurrent quota reservations, Pacific-Time daily reset, and MongoDB persistence across restarts', async () => {
    let fakeNow = new Date('2026-12-24T07:59:00.000Z'); // 23:59 PT on Dec 23
    const qm1 = new QuotaManager(
      {
        'gemini-3.5-flash-lite': { rpm: 2, tpm: 1000, rpd: 5, reservedRpd: 2 },
      },
      { nowFn: () => fakeNow },
    );

    // 5 concurrent smoke_test requests against rpm: 2 (and non-critical RPD cap = 5 - 2 = 3)
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => qm1.reserve('gemini-3.5-flash-lite', 100, 'smoke_test')),
    );
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(3);

    // Restart simulation: new QuotaManager reads persisted RPD=2 from MongoDB
    const qm2 = new QuotaManager(
      {
        'gemini-3.5-flash-lite': { rpm: 10, tpm: 10000, rpd: 5, reservedRpd: 2 },
      },
      { nowFn: () => fakeNow },
    );
    const snapBeforeReset = await qm2.getSnapshot('gemini-3.5-flash-lite');
    expect(snapBeforeReset?.rpdUsed).toBe(2);
    expect(snapBeforeReset?.pacificDate).toBe('2026-12-23');

    // 3rd smoke_test succeeds (hits non-critical cap 3/3), 4th fails because 2 RPD are reserved
    await qm2.reserve('gemini-3.5-flash-lite', 50, 'smoke_test');
    await expect(qm2.reserve('gemini-3.5-flash-lite', 50, 'smoke_test')).rejects.toMatchObject({
      code: 'QUOTA_EXHAUSTED',
    });
    // Critical purpose ('moderation') can still use the reserved capacity
    await expect(qm2.reserve('gemini-3.5-flash-lite', 50, 'moderation')).resolves.toBeDefined();

    // Advance past Midnight Pacific Time (08:00 UTC in PST -> 00:00 PT on Dec 24)
    fakeNow = new Date('2026-12-24T08:01:00.000Z');
    expect(getPacificDateString(fakeNow)).toBe('2026-12-24');
    const snapAfterReset = await qm2.getSnapshot('gemini-3.5-flash-lite');
    expect(snapAfterReset?.rpdUsed).toBe(0);
  });

  it('redacts API keys and secrets from error messages', () => {
    const raw = 'Request to https://generativelanguage.googleapis.com/v1?key=AIzaSyDummySecretValue1234567890 failed';
    const sanitized = redactSecrets(raw, ['my-custom-secret-token']);
    expect(sanitized).not.toContain('AIzaSyDummySecretValue1234567890');
    expect(sanitized).toContain('[REDACTED_API_KEY]');

    const err = new AiError('PROVIDER_ERROR', 'Failed with key AIzaSyDummySecretValue1234567890');
    expect(err.message).not.toContain('AIzaSyDummySecretValue1234567890');
  });
});
