import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/testDb.js';

describe('Persistent Simulator and Match APIs (M2)', () => {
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

  it('persists balls before publishing, increments seq monotonically, and survives restarts', async () => {
    const sim1 = new MatchSimulator({ rng: () => 0.5 });
    const committedEvents: number[] = [];

    sim1.onBallCommitted((ball) => {
      committedEvents.push(ball.seq);
    });

    await sim1.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
    await sim1.stepMatch('demo', { battingRuns: 4, extraType: 'none' });

    expect(committedEvents).toEqual([1, 2]);

    // Simulate server restart with a brand new MatchSimulator instance
    const sim2 = new MatchSimulator({ rng: () => 0.5 });
    await sim2.stepMatch('demo', { battingRuns: 6, extraType: 'none' });

    const match = await Match.findOne({ matchId: 'demo' }).lean();
    expect(match?.lastSeq).toBe(3);

    const balls = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
    expect(balls.map((b) => b.seq)).toEqual([1, 2, 3]);
  });

  it('prevents overlapping ticks when stepMatch is called concurrently', async () => {
    const sim = new MatchSimulator({ rng: () => 0.4 });
    await sim.ensureMatchInitialized('demo');

    const results = await Promise.all([
      sim.stepMatch('demo', { battingRuns: 1, extraType: 'none' }),
      sim.stepMatch('demo', { battingRuns: 2, extraType: 'none' }),
      sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' }),
    ]);

    const seqs = results.map((r) => r.ball?.seq).sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(seqs).toEqual([1, 2, 3]);
  });

  it('preserves sequence continuity across completed match cycles without deleting history', async () => {
    const sim = new MatchSimulator();
    await sim.ensureMatchInitialized('demo');

    // Bowl 10 wickets in Innings 1 (seq 1..10)
    for (let i = 0; i < 10; i++) {
      await sim.stepMatch('demo', {
        battingRuns: 0,
        extraType: 'none',
        wicket: { kind: 'bowled' },
      });
    }

    // Transition innings_break -> Innings 2
    const inn2Start = await sim.stepMatch('demo');
    expect(inn2Start.phaseTransitioned).toBe(true);
    expect(inn2Start.match.currentInnings).toBe(2);
    expect(inn2Start.match.lastSeq).toBe(10);

    // Bowl 10 wickets in Innings 2 (seq 11..20)
    let endRes = inn2Start;
    for (let i = 0; i < 10; i++) {
      endRes = await sim.stepMatch('demo', {
        battingRuns: 0,
        extraType: 'none',
        wicket: { kind: 'bowled' },
      });
    }
    expect(endRes.match.status).toBe('completed');
    expect(endRes.match.lastSeq).toBe(20);

    // Next step transitions to cycle 2, preserving lastSeq = 20
    const transitionRes = await sim.stepMatch('demo');
    expect(transitionRes.phaseTransitioned).toBe(true);
    expect(transitionRes.match.cycle).toBe(2);
    expect(transitionRes.match.lastSeq).toBe(20);

    // Next ball in cycle 2 gets seq 21
    const nextCycleBall = await sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' });
    expect(nextCycleBall.ball?.seq).toBe(21);
    expect(nextCycleBall.ball?.cycle).toBe(2);

    const allBalls = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
    expect(allBalls).toHaveLength(21);
    expect(allBalls[20]?.seq).toBe(21);
  });

  it('does not publish unpersisted balls when persistence fails and recovers cleanly', async () => {
    const sim = new MatchSimulator();
    await sim.ensureMatchInitialized('demo');

    const emitted: number[] = [];
    sim.onBallCommitted((ball) => emitted.push(ball.seq));

    const createSpy = vi.spyOn(Ball, 'create').mockRejectedValueOnce(new Error('Simulated DB error'));

    await expect(
      sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' }),
    ).rejects.toThrow('Simulated DB error');

    expect(emitted).toEqual([]);
    createSpy.mockRestore();

    // Next tick succeeds cleanly at seq 1
    await sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' });
    expect(emitted).toEqual([1]);
  });

  it('serves GET /api/matches, GET /api/matches/:id, and ordered since-filtered /balls', async () => {
    const sim = new MatchSimulator();
    await sim.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
    await sim.stepMatch('demo', { battingRuns: 2, extraType: 'none' });
    await sim.stepMatch('demo', { battingRuns: 6, extraType: 'none' });

    const listRes = await request(app).get('/api/matches');
    expect(listRes.status).toBe(200);
    expect(listRes.body.matches).toHaveLength(1);
    expect(listRes.body.matches[0].matchId).toBe('demo');
    expect(listRes.body.matches[0].lastSeq).toBe(3);

    const oneRes = await request(app).get('/api/matches/demo');
    expect(oneRes.status).toBe(200);
    expect(oneRes.body.match.totalRuns).toBe(9);

    const allBallsRes = await request(app).get('/api/matches/demo/balls');
    expect(allBallsRes.status).toBe(200);
    expect(allBallsRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3]);

    const sinceRes = await request(app).get('/api/matches/demo/balls?since=1');
    expect(sinceRes.status).toBe(200);
    expect(sinceRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([2, 3]);

    const badSince = await request(app).get('/api/matches/demo/balls?since=-5');
    expect(badSince.status).toBe(400);

    const nonNumericSince = await request(app).get('/api/matches/demo/balls?since=abc');
    expect(nonNumericSince.status).toBe(400);

    const unknownMatch = await request(app).get('/api/matches/unknown/balls');
    expect(unknownMatch.status).toBe(404);
  });

  it('replays unapplied Ball records on startup if Match.lastSeq lagged behind Balls', async () => {
    const sim = new MatchSimulator();
    await sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' });

    // Simulate a crash after Ball(seq=2) was written but before Match was updated.
    await Ball.create({
      matchId: 'demo',
      cycle: 1,
      seq: 2,
      innings: 1,
      over: 1,
      deliveryNumber: 2,
      batter: 'R. Sharma',
      bowler: 'M. Lomror',
      battingRuns: 6,
      extras: 0,
      extraType: 'none',
      isLegal: true,
      isFreeHit: false,
      wicket: { isWicket: false, kind: null, playerOut: null },
      scoreSnapshot: {
        runs: 10,
        wickets: 0,
        legalBalls: 2,
        overs: '0.2',
        runRate: 30,
        requiredRunRate: null,
        target: null,
      },
    });

    const restartedSim = new MatchSimulator();
    const recovered = await restartedSim.ensureMatchInitialized('demo');

    expect(recovered.lastSeq).toBe(2);
    expect(recovered.totalRuns).toBe(10);
    expect(recovered.legalBalls).toBe(2);
  });
});
