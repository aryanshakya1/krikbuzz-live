import { env } from '../config/env.js';
import { AiService } from '../services/ai/index.js';

async function main(): Promise<void> {
  if (!env.GEMINI_API_KEY) {
    console.error('GEMINI_API_KEY is not set in server/.env. Aborting smoke test.');
    process.exit(1);
  }

  // Minimal direct moderation smoke test using gemini-3.1-flash-lite without Decisions API calls.
  const service = new AiService({
    config: {
      enabled: true,
      decisionsApiEnabled: false,
      apiKey: env.GEMINI_API_KEY,
      timeoutMs: env.GEMINI_TIMEOUT_MS,
      primaryModel: env.GEMINI_PRIMARY_MODEL,
      fallbackModel: env.GEMINI_FALLBACK_MODEL,
      moderationModel: env.GEMINI_MODERATION_MODEL,
      maxRetries: 0,
    },
  });

  const result = await service.moderateMessage('What a clean cover drive for four!');
  console.log('Direct moderation smoke test:', {
    status: result.status,
    provider: result.provider,
    model: result.model,
    allowed: result.allowed,
    flagged: result.flagged,
    fallbackUsed: result.fallbackUsed,
    latencyMs: result.latencyMs,
    usage: result.usage,
  });
  console.log('Total API requests consumed:', 1);
}

main().catch((err) => {
  console.error('Smoke test failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
