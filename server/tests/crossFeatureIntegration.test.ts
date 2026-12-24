import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Prediction } from '../src/models/Prediction.js';
import { User } from '../src/models/User.js';
import { AiService, QuotaManager, type GeminiClientAdapter } from '../src/services/ai/index.js';
import { askService } from '../src/services/ask/askService.js';
import { chatService } from '../src/services/chat/chatService.js';
import { summaryService } from '../src/services/summary/summaryService.js';
import { matchSimulator } from '../src/simulator/matchSimulator.js';
import { WebSocketHub } from '../src/websocket/wsHub.js';

let replset: MongoMemoryReplSet;
const app = createApp();

async function signupFan(name: string, email: string): Promise<{ id: string; token: string }> {
  const user = await User.create({ name, email, passwordHash: 'hash', role: 'fan' });
  const token = jwt.sign(
    { sub: user._id.toString(), role: user.role, name: user.name, email: user.email },
    env.JWT_SECRET,
    { expiresIn: '1h' },
  );
  return { id: user._id.toString(), token };
}

function connectWs(url: string): Promise<{
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
  waitForSync: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: Array<Record<string, unknown>> = [];
    let syncResolve: (() => void) | null = null;
    const syncPromise = new Promise<void>((r) => {
      syncResolve = r;
    });

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
      messages.push(parsed);
      if (parsed.type === 'sync') {
        syncResolve?.();
      }
    });
    ws.on('open', () => resolve({ ws, messages, waitForSync: () => syncPromise }));
    ws.on('error', reject);
  });
}

describe('Phase 3G — Cross-Feature Concurrency & Lifecycle Integration', () => {
  beforeAll(async () => {
    replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replset.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await replset.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    askService.resetInMemoryState();
    chatService.resetInMemoryState();
    summaryService.resetInMemoryState();
  });

  it('runs simulator, WS streaming/reconnect, prediction settlement, slow AI chat/Q&A/summary concurrently without blocking or seq corruption', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    const fan1 = await signupFan('Concurrent Fan 1', 'cfan1@example.com');
    const fan2 = await signupFan('Concurrent Fan 2', 'cfan2@example.com');

    // Start HTTP + WS server
    const server = http.createServer(app);
    const hub = new WebSocketHub({ simulator: matchSimulator });
    hub.attach(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const wsUrl = `ws://127.0.0.1:${port}/ws?matchId=demo&since=0`;

    // Shared QuotaManager enforcing 450/day model-wide caps and purpose isolation
    const sharedQuota = new QuotaManager({
      'gemini-3.5-flash-lite': {
        rpm: 12,
        tpm: 200000,
        rpd: 450,
        reservedRpd: 50,
        purposeBudgets: { qa: 300, summary: 50, moderation: 50 },
      },
      'gemini-3.1-flash-lite': {
        rpm: 12,
        tpm: 200000,
        rpd: 450,
        reservedRpd: 50,
        purposeBudgets: { moderation: 350, qa: 50, summary: 0 },
      },
    });

    let releaseSlowAi!: () => void;
    const slowAiGate = new Promise<void>((r) => {
      releaseSlowAi = r;
    });
    let askEntered!: () => void;
    const askEnteredPromise = new Promise<void>((r) => {
      askEntered = r;
    });

    const mockClient: GeminiClientAdapter = {
      listModels: vi.fn(async () => []),
      generateContent: vi.fn(async ({ model, prompt }) => {
        if (prompt.includes('<facts>')) {
          askEntered();
        }
        // Hold Q&A, Chat, and Summary AI calls behind barrier while simulator keeps ticking
        await slowAiGate;
        if (model === 'gemini-3.1-flash-lite') {
          return {
            text: JSON.stringify({ flagged: false, reason: 'clean' }),
            usage: { promptTokens: 20, candidatesTokens: 10, totalTokens: 30 },
          };
        }
        if (prompt.includes('<candidates>')) {
          return {
            text: JSON.stringify({
              selectedHighlightIds: ['top_batter', 'top_bowler', 'final_total'],
              summaryStyle: 'balanced',
            }),
            usage: { promptTokens: 30, candidatesTokens: 15, totalTokens: 45 },
          };
        }
        return {
          text: JSON.stringify({
            supported: true,
            answerStyle: 'concise',
            selectedFactIds: ['score', 'overs', 'run_rate'],
            refusalCode: null,
          }),
          usage: { promptTokens: 25, candidatesTokens: 12, totalTokens: 37 },
        };
      }),
    };

    const sharedAi = new AiService({
      config: { enabled: true, apiKey: 'AIzaTestKey12345678901234567890', maxRetries: 0 },
      quotaManager: sharedQuota,
      client: mockClient,
    });
    askService.setAiService(sharedAi);
    chatService.setAiService(sharedAi);
    summaryService.setAiService(sharedAi);

    try {
      const sub1 = await connectWs(wsUrl);
      await sub1.waitForSync();
      const sub2 = await connectWs(wsUrl);
      await sub2.waitForSync();

      // 1. Start Over 1 (1 ball), then place prediction for upcoming Over 2
      await matchSimulator.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
      const predRes = await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1.token}`)
        .send({ innings: 1, over: 2, bucket: '6-10' });
      expect(predRes.status).toBe(201);

      // 2. Complete Over 1 (5 more balls) & 2 balls of Over 2
      for (let i = 0; i < 7; i += 1) {
        await matchSimulator.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
      }
      const seqBeforeSlowAi = 8;

      // Disconnect sub2 at seq 8 to test ordered reconnect recovery later
      sub2.ws.close();

      // 3. Fire slow Chat + slow Ask concurrently while simulator continues advancing
      const chatPromise = request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan1.token}`)
        .send({ text: 'Great batting effort in the powerplay!' })
        .then((r) => r);

      const askPromise = request(app)
        .post('/api/matches/demo/ask')
        .set('Authorization', `Bearer ${fan2.token}`)
        .send({ question: 'What is the current score?' })
        .then((r) => r);

      await askEnteredPromise;

      // 4. Advance simulator to complete Over 2 (settling Over 2 prediction) and complete Innings 1 (all out)
      for (let i = 0; i < 4; i += 1) {
        await matchSimulator.stepMatch('demo', { battingRuns: 2, extraType: 'none' }); // 4*2 + 2*1 = 10 -> Over 2 settles as 6-10 (10 pts!)
      }
      // Bowl 10 wickets to end Innings 1
      for (let i = 0; i < 10; i += 1) {
        await matchSimulator.stepMatch('demo', {
          battingRuns: 0,
          extraType: 'none',
          wicket: { kind: 'bowled' },
        });
      }

      // 5. Fire slow Summary generation for completed Innings 1 while simulator advances into Innings 2
      const summaryPromise = request(app)
        .post('/api/matches/demo/innings/1/summary/generate')
        .set('Authorization', `Bearer ${fan1.token}`)
        .send({ cycle: 1 })
        .then((r) => r);

      // Simulator advances into Innings 2 concurrently
      await matchSimulator.stepMatch('demo', { battingRuns: 4, extraType: 'none' });

      // Release all blocked Gemini calls
      releaseSlowAi();

      const [chatRes, askRes, sumRes] = await Promise.all([chatPromise, askPromise, summaryPromise]);
      expect(chatRes.status).toBe(201);
      expect(askRes.status).toBe(200);
      expect(askRes.body.asOfSeq).toBe(seqBeforeSlowAi); // Original snapshot preserved!
      expect(sumRes.status).toBe(200);
      expect(sumRes.body.cycle).toBe(1);
      expect(sumRes.body.innings).toBe(1);
      expect(sumRes.body.summaryMode).toBe('gemini_grounded');

      // Wait briefly for WS broadcasts to flush
      await new Promise((r) => setTimeout(r, 80));

      // Verify ball sequence numbers on sub1 are strictly contiguous 1..23 (no gaps from chat/leaderboard)
      const ballSeqs = sub1.messages
        .filter((m) => m.type === 'ball')
        .map((m) => m.seq as number);
      expect(ballSeqs).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
      expect(sub1.messages.some((m) => m.type === 'chat')).toBe(true);
      expect(sub1.messages.some((m) => m.type === 'leaderboard')).toBe(true);

      // Verify prediction settled exactly once with 10 points
      const settled = await Prediction.findOne({ userId: fan1.id, over: 2 }).lean();
      expect(settled?.status).toBe('settled');
      expect(settled?.points).toBe(10);

      // Reconnect sub2 from seq 8 -> must recover 9..23 in order with 0 duplicates
      const sub2Reconnected = await connectWs(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${seqBeforeSlowAi}`);
      await sub2Reconnected.waitForSync();
      const recoveredSeqs = sub2Reconnected.messages
        .filter((m) => m.type === 'ball')
        .map((m) => m.seq as number);
      expect(recoveredSeqs).toEqual(Array.from({ length: 15 }, (_, i) => i + 9));

      // Verify shared quota isolation: 1 Q&A + 1 Summary on 3.5, 1 Moderation on 3.1
      const snap35 = await sharedQuota.getSnapshot('gemini-3.5-flash-lite');
      const snap31 = await sharedQuota.getSnapshot('gemini-3.1-flash-lite');
      expect(snap35.purposeUsed.qa).toBe(1);
      expect(snap35.purposeUsed.summary).toBe(1);
      expect(snap35.rpdUsed).toBe(2);
      expect(snap31.purposeUsed.moderation).toBe(1);
      expect(snap31.rpdUsed).toBe(1);

      sub1.ws.close();
      sub2Reconnected.ws.close();
    } finally {
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
