import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Ball } from '../src/models/Ball.js';
import { InningsSummary } from '../src/models/InningsSummary.js';
import { Match } from '../src/models/Match.js';
import { User } from '../src/models/User.js';
import { AiService, QuotaManager, type GeminiClientAdapter } from '../src/services/ai/index.js';
import { buildCompletedInningsHighlights } from '../src/services/summary/inningsFactBuilder.js';
import { UserDailySummaryBudget } from '../src/services/summary/summaryRateLimiter.js';
import { SummaryService, summaryService } from '../src/services/summary/summaryService.js';
import { summaryPlanSchema, validateSummaryPlan } from '../src/services/summary/summaryValidator.js';
import { matchSimulator } from '../src/simulator/matchSimulator.js';

function createMockGemini(overrides: Partial<GeminiClientAdapter> = {}): GeminiClientAdapter {
  return {
    listModels: vi.fn(async () => []),
    generateContent: vi.fn(async () => ({
      text: '{}',
      usage: { promptTokens: 20, candidatesTokens: 10, totalTokens: 30 },
    })),
    ...overrides,
  };
}

let replset: MongoMemoryReplSet;
const app = createApp();

async function signupFan(name: string, email: string): Promise<{ id: string; token: string }> {
  const user = await User.create({
    name,
    email,
    passwordHash: 'hash',
    role: 'fan',
  });
  const token = jwt.sign(
    { sub: user._id.toString(), role: user.role, name: user.name, email: user.email },
    env.JWT_SECRET,
    { expiresIn: '1h' },
  );
  return { id: user._id.toString(), token };
}

async function completeCurrentInnings1ByAllOut(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await matchSimulator.stepMatch('demo', {
      battingRuns: i === 0 ? 4 : 0,
      extraType: 'none',
      wicket: { kind: 'bowled' },
    });
  }
}

describe('Phase 3F — Gold AI Innings Summaries', () => {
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
    summaryService.resetInMemoryState();
    summaryService.setAiService(new AiService({ config: { enabled: false, apiKey: '' } }));
  });

  it('rejects in-progress innings (409), invalid params (400/404), and unauthenticated generation (401)', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    await matchSimulator.stepMatch('demo', { battingRuns: 4, extraType: 'none' });
    const fan = await signupFan('Summary Fan', 'sum1@example.com');

    // Innings 1 is still in progress
    const getInProgress = await request(app).get('/api/matches/demo/innings/1/summary');
    expect(getInProgress.status).toBe(409);

    const postInProgress = await request(app)
      .post('/api/matches/demo/innings/1/summary/generate')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({});
    expect(postInProgress.status).toBe(409);

    // Unauthenticated POST -> 401
    const unauthPost = await request(app)
      .post('/api/matches/demo/innings/1/summary/generate')
      .send({});
    expect(unauthPost.status).toBe(401);

    // Invalid innings -> 400
    const badInn = await request(app).get('/api/matches/demo/innings/3/summary');
    expect(badInn.status).toBe(400);

    // Unknown match -> 404
    const unknownMatch = await request(app).get('/api/matches/unknown/innings/1/summary');
    expect(unknownMatch.status).toBe(404);
  });

  it('builds deterministic 3-highlight summaries for completed innings 1 & 2, partial overs, zero wickets, tied match, and historical cycles', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    // Partial over all-out in Innings 1 (10 balls = 1.4 overs)
    await completeCurrentInnings1ByAllOut();

    // GET triggers 0 Gemini calls and returns deterministic summary with 3 distinct highlights
    const inn1Res = await request(app).get('/api/matches/demo/innings/1/summary');
    expect(inn1Res.status).toBe(200);
    expect(inn1Res.body.summaryMode).toBe('deterministic_fallback');
    expect(inn1Res.body.cached).toBe(false);
    expect(inn1Res.body.score.wickets).toBe(10);
    expect(inn1Res.body.score.overs).toBe('1.4');
    expect(inn1Res.body.highlights).toHaveLength(3);
    const ids1 = inn1Res.body.highlights.map((h: { id: string }) => h.id);
    expect(new Set(ids1).size).toBe(3);

    // Complete Innings 2 by tying the match (target = 5 -> score 4 runs and lose 10 wickets)
    await matchSimulator.stepMatch('demo', { battingRuns: 4, extraType: 'none' });
    for (let i = 0; i < 10; i += 1) {
      await matchSimulator.stepMatch('demo', {
        battingRuns: 0,
        extraType: 'none',
        wicket: { kind: 'caught' },
      });
    }

    const inn2Res = await request(app).get('/api/matches/demo/innings/2/summary');
    expect(inn2Res.status).toBe(200);
    expect(inn2Res.body.highlights).toHaveLength(3);
    expect(inn2Res.body.result).toMatch(/tied/i);

    // Advance simulator into Cycle 2; Cycle 1 summaries must remain retrievable and isolated
    await matchSimulator.stepMatch('demo', { battingRuns: 6, extraType: 'none' });
    const matchAfterReset = await Match.findOne({ matchId: 'demo' });
    expect(matchAfterReset?.cycle).toBe(2);

    const histCycle1 = await request(app).get('/api/matches/demo/innings/1/summary?cycle=1');
    expect(histCycle1.status).toBe(200);
    expect(histCycle1.body.cycle).toBe(1);
    expect(histCycle1.body.score.wickets).toBe(10);

    // Cycle 2 Innings 1 is still in progress
    const cycle2InProgress = await request(app).get('/api/matches/demo/innings/1/summary?cycle=2');
    expect(cycle2InProgress.status).toBe(409);

    // Zero-wicket & legacy v1 compatibility check: uncommitted seq > lastSeq must be ignored, while committed legacy v1 decodes cleanly
    await Ball.create({
      matchId: 'demo',
      cycle: 1,
      seq: 99999,
      innings: 2,
      over: 2,
      deliveryNumber: 1,
      batter: 'V. Kohli',
      bowler: 'J. Bumrah',
      battingRuns: 0,
      extras: 1,
      extraType: 'wide',
      isLegal: false,
      isFreeHit: false,
      wicket: { isWicket: false, kind: null, playerOut: null },
      scoreSnapshot: {
        runs: 5,
        wickets: 10,
        legalBalls: 10,
        overs: '1.4',
        runRate: 3,
        requiredRunRate: null,
        target: 5,
      },
    });
    // Before lastSeq advances, seq 99999 is excluded (uncommitted safety)
    const beforeCommit = await buildCompletedInningsHighlights(matchAfterReset!, 1, 2);
    expect(beforeCommit.facts.extras).toBe(0);

    // Once committed (seq <= lastSeq), legacy v1 ball is decoded cleanly
    matchAfterReset!.lastSeq = 99999;
    const rebuilt = await buildCompletedInningsHighlights(matchAfterReset!, 1, 2);
    expect(rebuilt.facts.extras).toBeGreaterThanOrEqual(1);
    expect(rebuilt.candidates.length).toBeGreaterThanOrEqual(3);
  });

  it('validates strict Gemini SummaryPlan (rejects invalid/duplicate/extra fields), persists cache across restarts, and deduplicates', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    await completeCurrentInnings1ByAllOut();
    const fan1 = await signupFan('AI Fan 1', 'aifan1@example.com');
    const fan2 = await signupFan('AI Fan 2', 'aifan2@example.com');

    // Unit validation checks
    expect(
      summaryPlanSchema.safeParse({
        selectedHighlightIds: ['final_total', 'top_batter', 'top_bowler'],
        summaryStyle: 'balanced',
        extraField: 'hack',
      }).success,
    ).toBe(false);

    const match = await Match.findOne({ matchId: 'demo' });
    const { candidateMap } = await buildCompletedInningsHighlights(match!, 1, 1);
    expect(
      validateSummaryPlan(
        {
          selectedHighlightIds: ['final_total', 'final_total', 'top_batter'],
          summaryStyle: 'balanced',
        },
        candidateMap,
      ).valid,
    ).toBe(false);
    expect(
      validateSummaryPlan(
        {
          selectedHighlightIds: ['final_total', 'unknown_id', 'top_batter'],
          summaryStyle: 'balanced',
        },
        candidateMap,
      ).valid,
    ).toBe(false);

    let releaseAi!: () => void;
    const aiGate = new Promise<void>((r) => {
      releaseAi = r;
    });
    let aiEntered!: () => void;
    const enteredPromise = new Promise<void>((r) => {
      aiEntered = r;
    });

    const client = createMockGemini({
      generateContent: vi
        .fn()
        // 1st call: invalid duplicate IDs -> deterministic fallback (NOT persisted)
        .mockResolvedValueOnce({
          text: JSON.stringify({
            selectedHighlightIds: ['final_total', 'final_total', 'top_batter'],
            summaryStyle: 'balanced',
          }),
          usage: null,
        })
        // 2nd call: valid selection held open on barrier while simulator advances
        .mockImplementationOnce(async () => {
          aiEntered();
          await aiGate;
          return {
            text: JSON.stringify({
              selectedHighlightIds: ['top_batter', 'top_bowler', 'final_total'],
              summaryStyle: 'bowling_focused',
            }),
            usage: { promptTokens: 40, candidatesTokens: 20, totalTokens: 60 },
          };
        }),
    });

    summaryService.setAiService(
      new AiService({
        config: { enabled: true, apiKey: 'AIzaTestKey12345678901234567890', maxRetries: 0 },
        quotaManager: new QuotaManager({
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
        }),
        client,
      }),
    );

    // Invalid Gemini response -> deterministic fallback & NOT persisted in InningsSummary
    const invalidRes = await request(app)
      .post('/api/matches/demo/innings/1/summary/generate')
      .set('Authorization', `Bearer ${fan1.token}`)
      .send({ cycle: 1 });
    expect(invalidRes.status).toBe(200);
    expect(invalidRes.body.summaryMode).toBe('deterministic_fallback');
    expect(await InningsSummary.countDocuments()).toBe(0);

    // Concurrent valid generation from 2 users -> deduplicates to 1 Gemini call while simulator advances
    const concurrentGen = Promise.all([
      request(app)
        .post('/api/matches/demo/innings/1/summary/generate')
        .set('Authorization', `Bearer ${fan1.token}`)
        .send({ cycle: 1 }),
      request(app)
        .post('/api/matches/demo/innings/1/summary/generate')
        .set('Authorization', `Bearer ${fan2.token}`)
        .send({ cycle: 1 }),
    ]);

    await enteredPromise;
    // Simulator progresses Innings 2 freely while Gemini is unresolved
    const simStep = await matchSimulator.stepMatch('demo', { battingRuns: 6, extraType: 'none' });
    expect(simStep.ball?.innings).toBe(2);

    releaseAi();
    const [g1, g2] = await concurrentGen;
    expect(g1.status).toBe(200);
    expect(g2.status).toBe(200);
    expect(g1.body.summaryMode).toBe('gemini_grounded');
    expect(g1.body.summaryStyle).toBe('bowling_focused');
    expect(client.generateContent).toHaveBeenCalledTimes(2); // 1 invalid + 1 deduplicated valid
    expect(await InningsSummary.countDocuments()).toBe(1);

    // Restart simulation: new SummaryService instance reads persistent cache with 0 Gemini calls
    const freshService = new SummaryService({
      ai: new AiService({ config: { enabled: true, apiKey: 'AIzaTestKey12345678901234567890' }, client }),
    });
    const afterRestart = await freshService.generateSummary({
      matchId: 'demo',
      innings: 1,
      cycle: 1,
      userId: fan2.id,
    });
    expect(afterRestart.summaryMode).toBe('gemini_grounded');
    expect(afterRestart.cached).toBe(true);
    expect(client.generateContent).toHaveBeenCalledTimes(2); // Still 2!
  });

  it('enforces 3/60s rate limit, persistent daily budget, and overall generation deadline', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    await completeCurrentInnings1ByAllOut();
    const fan = await signupFan('Limit Fan', 'limitfan@example.com');

    // Rate limit: 3 attempts succeed, 4th returns 429 + Retry-After
    for (let i = 0; i < 3; i += 1) {
      const ok = await request(app)
        .post('/api/matches/demo/innings/1/summary/generate')
        .set('Authorization', `Bearer ${fan.token}`)
        .send({});
      expect(ok.status).toBe(200);
    }
    const limited = await request(app)
      .post('/api/matches/demo/innings/1/summary/generate')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({});
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // Persistent UserDailySummaryBudget across restarts
    const uid = new mongoose.Types.ObjectId().toString();
    const b1 = new UserDailySummaryBudget({ dailyLimit: 2 });
    expect(await b1.consume(uid)).toBe(true);
    expect(await b1.consume(uid)).toBe(true);
    const b2 = new UserDailySummaryBudget({ dailyLimit: 2 });
    expect(await b2.consume(uid)).toBe(false);

    // Overall deadline triggers deterministic fallback cleanly
    const slowClient = createMockGemini({
      generateContent: vi.fn(
        () =>
          new Promise((resolve) => {
            setTimeout(
              () =>
                resolve({
                  text: JSON.stringify({
                    selectedHighlightIds: ['final_total', 'top_batter', 'top_bowler'],
                    summaryStyle: 'balanced',
                  }),
                  usage: null,
                }),
              250,
            );
          }),
      ),
    });
    const deadlineSvc = new SummaryService({
      ai: new AiService({
        config: { enabled: true, apiKey: 'AIzaTestKey12345678901234567890', maxRetries: 0 },
        client: slowClient,
      }),
      overallDeadlineMs: 40,
    });
    const timedOut = await deadlineSvc.generateSummary({
      matchId: 'demo',
      innings: 1,
      cycle: 1,
      userId: uid,
    });
    expect(timedOut.summaryMode).toBe('deterministic_fallback');
    expect(timedOut.highlights).toHaveLength(3);
  });

  it('reconstructs historical innings with exact equality to authoritative InningsState (wides, no-balls, free hits, run-outs, 120 balls) and rejects incomplete cycles', async () => {
    await matchSimulator.ensureMatchInitialized('demo');

    // Play a varied Innings 1 with wides, no-balls (creating free hits), boundaries, run-out, and 120 legal balls
    await matchSimulator.stepMatch('demo', { battingRuns: 0, extraType: 'wide' });
    await matchSimulator.stepMatch('demo', { battingRuns: 4, extraType: 'no_ball' });
    await matchSimulator.stepMatch('demo', { battingRuns: 6, extraType: 'none' }); // free hit 6
    await matchSimulator.stepMatch('demo', { battingRuns: 0, extraType: 'none', wicket: { kind: 'run_out' } });
    for (let i = 2; i < 120; i += 1) {
      await matchSimulator.stepMatch('demo', {
        battingRuns: i % 10 === 0 ? 4 : i % 3 === 0 ? 1 : 0,
        extraType: 'none',
      });
    }

    // Capture authoritative Innings 1 state before Innings 2 and Cycle 2
    const afterInn1 = await Match.findOne({ matchId: 'demo' });
    const authInn1 = afterInn1!.inningsStats.find((s) => s.innings === 1)!;
    expect(authInn1.legalBalls).toBe(120);

    // Complete Innings 2 via successful chase
    const target = afterInn1!.target!;
    let chased = 0;
    while (chased < target) {
      await matchSimulator.stepMatch('demo', { battingRuns: 6, extraType: 'none' });
      chased += 6;
    }
    const afterInn2 = await Match.findOne({ matchId: 'demo' });
    expect(afterInn2?.status).toBe('completed');
    const authInn2 = afterInn2!.inningsStats.find((s) => s.innings === 2)!;

    // Advance into Cycle 2 so Cycle 1 is purely historical (reconstructed from Ball docs only)
    await matchSimulator.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
    const inCycle2 = await Match.findOne({ matchId: 'demo' });
    expect(inCycle2?.cycle).toBe(2);

    const recon1 = await buildCompletedInningsHighlights(inCycle2!, 1, 1);
    expect(recon1.facts.runs).toBe(authInn1.runs);
    expect(recon1.facts.wickets).toBe(authInn1.wickets);
    expect(recon1.facts.legalBalls).toBe(authInn1.legalBalls);
    expect(recon1.facts.extras).toBe(2); // 1 wide + 1 no_ball
    expect(recon1.facts.fours).toBe(authInn1.batters.reduce((s, b) => s + b.fours, 0));
    expect(recon1.facts.sixes).toBe(authInn1.batters.reduce((s, b) => s + b.sixes, 0));
    // Run-out must NOT be credited to bowler
    expect(recon1.candidates.find((c) => c.id === 'top_bowler')?.text).toContain('without taking a bowler-credited wicket');

    const recon2 = await buildCompletedInningsHighlights(inCycle2!, 1, 2);
    expect(recon2.facts.runs).toBe(authInn2.runs);
    expect(recon2.facts.wickets).toBe(authInn2.wickets);
    expect(recon2.facts.legalBalls).toBe(authInn2.legalBalls);
    expect(recon2.facts.target).toBe(target);
    expect(recon2.facts.result).toBe(afterInn2!.result);

    // Incomplete historical cycle check: inject an interrupted Cycle 1b (say cycle 1 with only 2 balls in innings 2 and < target)
    // Simulate by setting match.cycle = 3 while cycle 2 only had 1 ball in innings 1
    inCycle2!.cycle = 3;
    await inCycle2!.save();
    await expect(buildCompletedInningsHighlights(inCycle2!, 2, 1)).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});
