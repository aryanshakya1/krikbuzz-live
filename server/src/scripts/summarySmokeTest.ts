import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { env } from '../config/env.js';
import { Match } from '../models/Match.js';
import { AiService } from '../services/ai/index.js';
import { SummaryService } from '../services/summary/summaryService.js';
import { matchSimulator } from '../simulator/matchSimulator.js';

async function main(): Promise<void> {
  if (!env.GEMINI_API_KEY) {
    console.error('GEMINI_API_KEY is not set in server/.env. Aborting summary smoke test.');
    process.exit(1);
  }

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    await matchSimulator.ensureMatchInitialized('demo');
    // Step through Innings 1 and Innings 2 until match completes (cycle 1)
    let safety = 0;
    while (safety < 300) {
      safety += 1;
      await matchSimulator.stepMatch('demo');
      const m = await Match.findOne({ matchId: 'demo' }).lean();
      if (m?.status === 'completed') break;
    }

    const ai = new AiService({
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
    const service = new SummaryService({ ai });
    const user1 = new mongoose.Types.ObjectId().toString();
    const user2 = new mongoose.Types.ObjectId().toString();

    const t1 = Date.now();
    const inn1 = await service.generateSummary({
      matchId: 'demo',
      innings: 1,
      cycle: 1,
      userId: user1,
    });
    console.log('Innings 1 Summary:', {
      summaryMode: inn1.summaryMode,
      summaryStyle: inn1.summaryStyle,
      cached: inn1.cached,
      latencyMs: Date.now() - t1,
      score: inn1.score,
      highlights: inn1.highlights,
    });

    const t2 = Date.now();
    const inn2 = await service.generateSummary({
      matchId: 'demo',
      innings: 2,
      cycle: 1,
      userId: user1,
    });
    console.log('Innings 2 Summary:', {
      summaryMode: inn2.summaryMode,
      summaryStyle: inn2.summaryStyle,
      cached: inn2.cached,
      latencyMs: Date.now() - t2,
      score: inn2.score,
      result: inn2.result,
      highlights: inn2.highlights,
    });

    // Repeated request from a different user must return persistent cache hit with 0 provider calls
    const t3 = Date.now();
    const inn1Cached = await service.generateSummary({
      matchId: 'demo',
      innings: 1,
      cycle: 1,
      userId: user2,
    });
    console.log('Innings 1 Repeat (Different User):', {
      summaryMode: inn1Cached.summaryMode,
      cached: inn1Cached.cached,
      latencyMs: Date.now() - t3,
    });

    const snap = await ai.quotaManager.getSnapshot(env.GEMINI_PRIMARY_MODEL);
    console.log('Primary model quota snapshot:', snap);
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

main().catch((err) => {
  console.error('Summary smoke test failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
