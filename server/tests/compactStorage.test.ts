import { BSON } from 'bson';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { applyDelivery, createInitialMatchState } from '../src/services/cricketEngine.js';
import { serializeBall, toCompactBallDoc } from '../src/services/matchSerializer.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/testDb.js';

describe('Compact Ball Storage, Backward Compatibility & Simulator Config (Phase 3A)', () => {
  const app = createApp();

  beforeAll(async () => {
    await connectTestDb();
  }, 60000);

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  it('losslessly encodes and decodes dot, boundary, wide, no-ball, free-hit, wicket, and innings-2 chase balls', () => {
    let state = createInitialMatchState('demo', 1, 0);

    const deliveries = [
      { battingRuns: 0 as const, extraType: 'none' as const },
      { battingRuns: 4 as const, extraType: 'none' as const },
      { battingRuns: 0 as const, extraType: 'wide' as const },
      { battingRuns: 6 as const, extraType: 'no_ball' as const },
      { battingRuns: 1 as const, extraType: 'none' as const, wicket: { kind: 'caught' as const } }, // suppressed by free hit
      { battingRuns: 0 as const, extraType: 'none' as const, wicket: { kind: 'bowled' as const } },
    ];

    for (let i = 0; i < deliveries.length; i++) {
      const res = applyDelivery(state, deliveries[i]!, i);
      state = res.nextState;

      const compact = toCompactBallDoc(res.ball, new Date('2026-12-23T10:00:00.000Z'));
      const decoded = serializeBall(compact);

      expect(decoded).toEqual({
        ...res.ball,
        commentary: expect.any(String),
        createdAt: '2026-12-23T10:00:00.000Z',
      });
    }
  });

  it('achieves >45% BSON size reduction compared to legacy Ball documents', () => {
    const state = createInitialMatchState('demo', 1, 0);
    const res = applyDelivery(state, { battingRuns: 4, extraType: 'none' }, 0);
    const createdAt = new Date('2026-12-23T10:00:00.000Z');
    const objectId = new BSON.ObjectId();

    const legacySize = BSON.calculateObjectSize({
      _id: objectId,
      ...res.ball,
      createdAt,
      __v: 0,
    });
    const compactSize = BSON.calculateObjectSize({
      _id: objectId,
      ...toCompactBallDoc(res.ball, createdAt),
    });

    expect(compactSize).toBeLessThan(200);
    expect(compactSize).toBeLessThan(legacySize * 0.55);
  });

  it('coexists seamlessly with legacy v1 documents across REST APIs and restart recovery', async () => {
    const sim = new MatchSimulator();
    await sim.ensureMatchInitialized('demo');

    // Insert a legacy v1 ball at seq=1 directly
    await Ball.create({
      matchId: 'demo',
      cycle: 1,
      seq: 1,
      innings: 1,
      over: 1,
      deliveryNumber: 1,
      batter: 'R. Sharma',
      bowler: 'M. Lomror',
      battingRuns: 4,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      isFreeHit: false,
      wicket: { isWicket: false, kind: null, playerOut: null },
      scoreSnapshot: {
        runs: 4,
        wickets: 0,
        legalBalls: 1,
        overs: '0.1',
        runRate: 24,
        requiredRunRate: null,
        target: null,
      },
    });

    // Recover match state from legacy ball and step a new compact v2 ball at seq=2
    const restarted = new MatchSimulator();
    const recovered = await restarted.ensureMatchInitialized('demo');
    expect(recovered.lastSeq).toBe(1);
    expect(recovered.totalRuns).toBe(4);

    const step2 = await restarted.stepMatch('demo', { battingRuns: 6, extraType: 'none' });
    expect(step2.ball?.v).toBe(2);
    expect(step2.ball?.seq).toBe(2);

    // REST /balls must return identical canonical schema for both seq=1 (legacy) and seq=2 (compact)
    const ballsRes = await request(app).get('/api/matches/demo/balls?since=0');
    expect(ballsRes.status).toBe(200);
    expect(ballsRes.body.balls).toHaveLength(2);
    expect(ballsRes.body.balls[0]).toMatchObject({
      seq: 1,
      batter: 'R. Sharma',
      battingRuns: 4,
      scoreSnapshot: { runs: 4, overs: '0.1' },
    });
    expect(ballsRes.body.balls[1]).toMatchObject({
      seq: 2,
      batter: 'R. Sharma',
      battingRuns: 6,
      scoreSnapshot: { runs: 10, overs: '0.2' },
    });

    // Snapshot & bounded history also work seamlessly
    const snapRes = await request(app).get('/api/matches/demo/snapshot');
    expect(snapRes.status).toBe(200);
    expect(snapRes.body.snapshotSeq).toBe(2);
    expect(snapRes.body.recentBalls).toHaveLength(2);

    const matchDoc = await Match.findOne({ matchId: 'demo' }).lean();
    expect(matchDoc?.totalRuns).toBe(10);
  });

  it('validates SIMULATOR_INTERVAL_MS and rejects intervals above 3000 ms', () => {
    expect(parseEnv({}).SIMULATOR_INTERVAL_MS).toBe(2500);
    expect(parseEnv({ SIMULATOR_INTERVAL_MS: '3000' }).SIMULATOR_INTERVAL_MS).toBe(3000);
    expect(parseEnv({ SIMULATOR_INTERVAL_MS: '2000' }).SIMULATOR_INTERVAL_MS).toBe(2000);

    expect(() => parseEnv({ SIMULATOR_INTERVAL_MS: '3001' })).toThrow();
    expect(() => parseEnv({ SIMULATOR_INTERVAL_MS: '10000' })).toThrow();
    expect(() => parseEnv({ SIMULATOR_INTERVAL_MS: '200' })).toThrow();
    expect(() => parseEnv({ SIMULATOR_INTERVAL_MS: 'abc' })).toThrow();
  });
});
