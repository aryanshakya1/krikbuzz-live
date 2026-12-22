import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { getBallsSince } from '../src/services/match.service.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';

describe('MongoDB ACID Transactions (MongoMemoryReplSet)', () => {
  let replSet: MongoMemoryReplSet | null = null;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri());
    await Promise.all(
      Object.values(mongoose.connection.models).map((model) => model.syncIndexes()),
    );
  }, 90000);

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    await Promise.all(Object.values(collections).map((col) => col.deleteMany({})));
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) {
      await replSet.stop();
      replSet = null;
    }
  });

  it('commits Ball and Match atomically inside a MongoDB transaction', async () => {
    const sessionSpy = vi.spyOn(mongoose, 'startSession');
    const sim = new MatchSimulator();
    const emitted: number[] = [];
    sim.onBallCommitted((ball) => emitted.push(ball.seq));

    const result = await sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' });

    expect(sessionSpy).toHaveBeenCalledTimes(1);
    expect(result.ball?.seq).toBe(1);
    expect(result.match.lastSeq).toBe(1);
    expect(result.match.totalRuns).toBe(4);
    expect(emitted).toEqual([1]);

    const storedBalls = await Ball.find({ matchId: 'demo' }).lean();
    expect(storedBalls).toHaveLength(1);
  });

  it('rolls back Ball insertion, emits no event, and preserves seq continuity when Match update fails', async () => {
    const sim = new MatchSimulator();
    await sim.stepMatch('demo', { battingRuns: 1, extraType: 'none' });

    const emitted: number[] = [];
    sim.onBallCommitted((ball) => emitted.push(ball.seq));

    // Simulate Match update failure inside the transaction AFTER Ball.create succeeds.
    const updateSpy = vi
      .spyOn(Match, 'findOneAndUpdate')
      .mockRejectedValueOnce(new Error('Simulated Match update failure'));

    await expect(
      sim.stepMatch('demo', { battingRuns: 6, extraType: 'none' }),
    ).rejects.toThrow('Simulated Match update failure');

    // No event published on failed transaction
    expect(emitted).toEqual([]);

    // Ball(seq=2) must have been rolled back by the transaction!
    const ballsAfterFailure = await Ball.find({ matchId: 'demo' }).sort({ seq: 1 }).lean();
    expect(ballsAfterFailure.map((b) => b.seq)).toEqual([1]);

    const matchAfterFailure = await Match.findOne({ matchId: 'demo' }).lean();
    expect(matchAfterFailure?.lastSeq).toBe(1);
    expect(matchAfterFailure?.totalRuns).toBe(1);

    updateSpy.mockRestore();

    // Next step continues cleanly at seq=2
    const recovered = await sim.stepMatch('demo', { battingRuns: 6, extraType: 'none' });
    expect(recovered.ball?.seq).toBe(2);
    expect(recovered.match.lastSeq).toBe(2);
    expect(recovered.match.totalRuns).toBe(7);
    expect(emitted).toEqual([2]);

    // Simulated server restart preserves complete match-state consistency
    const restartedSim = new MatchSimulator();
    const matchAfterRestart = await restartedSim.ensureMatchInitialized('demo');
    expect(matchAfterRestart.lastSeq).toBe(2);
    expect(matchAfterRestart.totalRuns).toBe(7);

    const postRestartStep = await restartedSim.stepMatch('demo', {
      battingRuns: 2,
      extraType: 'none',
    });
    expect(postRestartStep.ball?.seq).toBe(3);
    expect(postRestartStep.match.totalRuns).toBe(9);
  });

  it('never exposes unapplied deliveries from getBallsSince before reconciliation', async () => {
    const sim = new MatchSimulator();
    await sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' });

    // Inject an unapplied ball ahead of Match.lastSeq (simulating pre-reconciliation window)
    await Ball.create({
      matchId: 'demo',
      cycle: 1,
      seq: 99,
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

    const committedBalls = await getBallsSince('demo', 0);
    expect(committedBalls.map((b) => b.seq)).toEqual([1]);
  });
});
