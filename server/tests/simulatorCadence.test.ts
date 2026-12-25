import http from 'node:http';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { Prediction } from '../src/models/Prediction.js';
import { User } from '../src/models/User.js';
import {
  getUserPredictions,
  reconcilePendingPredictions,
  submitPrediction,
} from '../src/services/prediction.service.js';
import { MatchSimulator, SAFE_MIN_DELAY_MS } from '../src/simulator/matchSimulator.js';
import { WebSocketHub } from '../src/websocket/wsHub.js';

let replset: MongoMemoryReplSet;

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
    ws.on('message', (raw) => {
      const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
      messages.push(parsed);
      if (parsed.type === 'sync') syncResolve?.();
    });
    ws.on('open', () => resolve({ ws, messages, waitForSync: () => syncPromise }));
    ws.on('error', reject);
  });
}

describe('Phase 4A — Production-Ready Simulator Cadence & Transition Orchestration', () => {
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('deducts processing duration from next timer delay, clamps slow overruns to SAFE_MIN_DELAY_MS, handles DB errors without tight retry, and cancels cleanly on stop', async () => {
    vi.useFakeTimers();
    let monotonicNow = 1000;
    const sim = new MatchSimulator({
      intervalMs: 2500,
      nowFn: () => monotonicNow,
    });

    vi.spyOn(sim, 'ensureMatchInitialized').mockResolvedValue({} as never);
    let mode: 'normal' | 'slow' | 'fail' = 'normal';
    let concurrentActive = 0;
    let maxConcurrent = 0;

    const tickSpy = vi.spyOn(sim, 'runAutomaticTick').mockImplementation(async () => {
      concurrentActive += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrentActive);
      try {
        if (mode === 'fail') {
          throw new Error('Simulated DB outage');
        }
        monotonicNow += mode === 'slow' ? 2700 : 120;
      } finally {
        concurrentActive -= 1;
      }
    });

    await sim.start('demo');
    // Initial schedule uses full interval (2500 ms)
    await vi.advanceTimersByTimeAsync(2499);
    expect(tickSpy).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(tickSpy).toHaveBeenCalledTimes(1);
    expect(sim.getCadenceDiagnostics().overrunCount).toBe(0);

    // Normal tick took 120 ms -> next delay = 2500 - 120 = 2380 ms
    mode = 'slow';
    await vi.advanceTimersByTimeAsync(2379);
    expect(tickSpy).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(tickSpy).toHaveBeenCalledTimes(2);
    expect(sim.getCadenceDiagnostics().overrunCount).toBe(1);

    // Slow overrun tick took 2700 ms > 2500 ms -> clamped to SAFE_MIN_DELAY_MS = 50 ms, no catch-up burst
    mode = 'fail';
    await vi.advanceTimersByTimeAsync(SAFE_MIN_DELAY_MS - 1);
    expect(tickSpy).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(tickSpy).toHaveBeenCalledTimes(3);

    // DB failure tick -> backs off to full intervalMs (2500 ms), no tight retry loop
    mode = 'normal';
    await vi.advanceTimersByTimeAsync(2499);
    expect(tickSpy).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(tickSpy).toHaveBeenCalledTimes(4);

    // Stop cancels timer cleanly and never ran overlapping ticks
    await sim.stop();
    expect(sim.isRunning()).toBe(false);
    expect(maxConcurrent).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(tickSpy).toHaveBeenCalledTimes(4);
  });

  it('eliminates full-interval transition gaps across innings_break and completed->cycle2 while preserving seq continuity and prediction settlement', async () => {
    const sim = new MatchSimulator({ intervalMs: 2500, rng: () => 0.5 });
    await sim.ensureMatchInitialized('demo');

    const fan = await User.create({
      name: 'Transition Fan',
      email: 'transfan@example.com',
      passwordHash: 'hash',
      role: 'fan',
    });

    // Place prediction on Innings 1 Over 1 before Ball 1
    await submitPrediction({
      matchId: 'demo',
      userId: fan._id.toString(),
      innings: 1,
      over: 1,
      bucket: '0-5',
    });

    // Bowl 10 wickets in Innings 1 with 12 runs -> ends innings_break at seq 10 (target 13)
    for (let i = 0; i < 10; i += 1) {
      await sim.stepMatch('demo', {
        battingRuns: i < 2 ? 6 : 0,
        extraType: 'none',
        wicket: { kind: 'bowled' },
      });
    }
    const atBreak = await Match.findOne({ matchId: 'demo' });
    expect(atBreak?.status).toBe('innings_break');
    expect(atBreak?.lastSeq).toBe(10);

    // Prediction settled once when innings ended (12 runs -> bucket 11+ vs 0-5 = 0 pts)
    const pred1 = await Prediction.findOne({ userId: fan._id, cycle: 1, innings: 1, over: 1 }).lean();
    expect(pred1?.status).toBe('settled');
    expect(pred1?.points).toBe(0);

    // Single automatic tick must transition innings_break -> live Innings 2 AND commit seq 11 immediately!
    const phases: string[] = [];
    const balls: number[] = [];
    sim.onPhaseChanged((m) => phases.push(`${m.status}:inn${m.currentInnings}:c${m.cycle}`));
    sim.onBallCommitted((b) => balls.push(b.seq));

    const inn2FirstTick = await sim.runAutomaticTick('demo');
    expect(inn2FirstTick.ball?.seq).toBe(11);
    expect(inn2FirstTick.ball?.innings).toBe(2);
    expect(inn2FirstTick.match.status).toBe('live');
    expect(phases).toEqual(['live:inn2:c1']);
    expect(balls).toEqual([11]);

    // End Innings 2 via successful chase (score remaining runs to pass target 13)
    await sim.stepMatch('demo', { battingRuns: 6, extraType: 'none' });
    const chaseEnd = await sim.stepMatch('demo', { battingRuns: 6, extraType: 'none' });
    expect(chaseEnd.match.status).toBe('completed');
    expect(chaseEnd.ball?.seq).toBe(13);

    // Single automatic tick must transition completed -> Cycle 2 Innings 1 AND commit seq 14 immediately!
    const cycle2FirstTick = await sim.runAutomaticTick('demo');
    expect(cycle2FirstTick.ball?.seq).toBe(14);
    expect(cycle2FirstTick.ball?.cycle).toBe(2);
    expect(cycle2FirstTick.ball?.innings).toBe(1);
    expect(phases).toEqual(['live:inn2:c1', 'live:inn1:c2']);
    expect(balls).toEqual([11, 12, 13, 14]);

    // Restart recovery preserves seq 14 and Cycle 2 state
    const restarted = new MatchSimulator({ intervalMs: 2500 });
    const recovered = await restarted.ensureMatchInitialized('demo');
    expect(recovered.cycle).toBe(2);
    expect(recovered.lastSeq).toBe(14);
  });

  it('rolls back failed delivery after transition cleanly and preserves WebSocket transition + ball ordering & reconnect recovery', async () => {
    const sim = new MatchSimulator({ intervalMs: 2500, rng: () => 0.5 });
    await sim.ensureMatchInitialized('demo');

    const app = createApp();
    const server = http.createServer(app);
    const hub = new WebSocketHub({ simulator: sim });
    hub.attach(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const sub1 = await connectWs(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
      await sub1.waitForSync();

      // End Innings 1 all-out (seq 1..10) with 6 runs so target = 7
      for (let i = 0; i < 10; i += 1) {
        await sim.stepMatch('demo', {
          battingRuns: i === 0 ? 6 : 0,
          extraType: 'none',
          wicket: { kind: 'bowled' },
        });
      }

      // Run automatic tick -> emits match_state (inn2 live) then ball (seq 11)
      await sim.runAutomaticTick('demo');
      await new Promise((r) => setTimeout(r, 40));

      const ballSeqs = sub1.messages.filter((m) => m.type === 'ball').map((m) => m.seq as number);
      expect(ballSeqs).toEqual(Array.from({ length: 11 }, (_, i) => i + 1));
      expect(sub1.messages.some((m) => m.type === 'match_state')).toBe(true);

      // Reconnecting client from seq 9 recovers 10 (inn 1) and 11 (inn 2) in order
      const sub2 = await connectWs(`ws://127.0.0.1:${port}/ws?matchId=demo&since=9`);
      await sub2.waitForSync();
      const recSeqs = sub2.messages.filter((m) => m.type === 'ball').map((m) => m.seq as number);
      expect(recSeqs).toEqual([10, 11]);

      // Verify transaction rollback on Match update failure leaves no phantom ball or event
      const updateSpy = vi
        .spyOn(Match, 'findOneAndUpdate')
        .mockRejectedValueOnce(new Error('Transient write error'));
      await expect(sim.runAutomaticTick('demo')).rejects.toThrow('Transient write error');
      updateSpy.mockRestore();
      const mAfterFail = await Match.findOne({ matchId: 'demo' });
      expect(mAfterFail?.lastSeq).toBe(11);
      expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(11);

      sub1.ws.close();
      sub2.ws.close();
    } finally {
      await hub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }, 15_000);

  it('allows Innings 2 Over 1 prediction during innings_break, preserves across reconciliation, locks on wide, and settles', async () => {
    await Prediction.syncIndexes();
    const fan = await User.create({
      name: 'First Over Fan',
      email: 'inn2fan@example.com',
      passwordHash: 'hash',
      role: 'fan',
    });
    const sim = new MatchSimulator({ intervalMs: 2500, rng: () => 0.1 });
    await sim.ensureMatchInitialized('demo');

    // Score 12 runs then end Innings 1 on 10 wickets (target = 13)
    await sim.stepMatch('demo', { battingRuns: 6, extraType: 'none', wicket: null });
    await sim.stepMatch('demo', { battingRuns: 6, extraType: 'none', wicket: null });
    for (let i = 0; i < 10; i += 1) {
      await sim.stepMatch('demo', { battingRuns: 0, extraType: 'none', wicket: { kind: 'bowled' } });
    }
    const atBreak = await Match.findOne({ matchId: 'demo' });
    expect(atBreak?.status).toBe('innings_break');
    expect(atBreak?.cycle).toBe(1);

    // Eligible window must point to Cycle 1, Innings 2, Over 1
    const stateBefore = await getUserPredictions('demo', fan.id);
    expect(stateBefore.eligibleCycle).toBe(1);
    expect(stateBefore.eligibleInnings).toBe(2);
    expect(stateBefore.eligibleOver).toBe(1);

    // Submit Innings 2 Over 1 during innings_break
    const created = await sim.runWithMatchLock('demo', () =>
      submitPrediction({
        matchId: 'demo',
        userId: fan.id,
        innings: 2,
        over: 1,
        bucket: '6-10',
      }),
    );
    expect(created.cycle).toBe(1);
    expect(created.innings).toBe(2);
    expect(created.over).toBe(1);
    expect(created.status).toBe('pending');

    // Duplicate submission for Innings 2 Over 1 rejected
    await expect(
      sim.runWithMatchLock('demo', () =>
        submitPrediction({
          matchId: 'demo',
          userId: fan.id,
          innings: 2,
          over: 1,
          bucket: '0-5',
        }),
      ),
    ).rejects.toThrow(/already submitted/i);

    // Restart / reconciliation preserves pending Innings 2 Over 1 prediction
    await reconcilePendingPredictions('demo');
    const afterReconcile = await Prediction.findById(created.id);
    expect(afterReconcile?.status).toBe('pending');

    // First delivery of Innings 2 is a wide (not legal, but still locks Over 1!)
    await sim.stepMatch('demo'); // transitions innings_break -> live (innings 2)
    await sim.stepMatch('demo', { battingRuns: 0, extraType: 'wide', wicket: null });

    await expect(
      sim.runWithMatchLock('demo', () =>
        submitPrediction({
          matchId: 'demo',
          userId: fan.id,
          innings: 2,
          over: 1,
          bucket: '0-5',
        }),
      ),
    ).rejects.toThrow(/already locked/i);

    // Finish Over 1 (6 legal balls of 1 run each = 1 wide + 6 = 7 runs -> '6-10')
    for (let i = 0; i < 6; i += 1) {
      await sim.stepMatch('demo', { battingRuns: 1, extraType: 'none', wicket: null });
    }
    const settled = await Prediction.findById(created.id);
    expect(settled?.status).toBe('settled');
    expect(settled?.actualRuns).toBe(7);
    expect(settled?.actualBucket).toBe('6-10');
    expect(settled?.points).toBe(10);
  }, 15_000);

  it('allows Cycle 2 Over 1 prediction during completed, serializes concurrent submit vs runAutomaticTick, and settles in Cycle 2', async () => {
    const fanA = await User.create({
      name: 'Cycle Fan A',
      email: 'cyclea@example.com',
      passwordHash: 'hash',
      role: 'fan',
    });
    const fanB = await User.create({
      name: 'Cycle Fan B',
      email: 'cycleb@example.com',
      passwordHash: 'hash',
      role: 'fan',
    });
    const sim = new MatchSimulator({ intervalMs: 2500, rng: () => 0.1 });
    await sim.ensureMatchInitialized('demo');

    // Complete Innings 1 & Innings 2 (all-out) to reach 'completed'
    for (let i = 0; i < 10; i += 1) {
      await sim.stepMatch('demo', { battingRuns: 0, extraType: 'none', wicket: { kind: 'bowled' } });
    }
    await sim.stepMatch('demo');
    for (let i = 0; i < 10; i += 1) {
      await sim.stepMatch('demo', { battingRuns: 0, extraType: 'none', wicket: { kind: 'bowled' } });
    }
    const completedMatch = await Match.findOne({ matchId: 'demo' });
    expect(completedMatch?.status).toBe('completed');
    expect(completedMatch?.cycle).toBe(1);

    // Fan A submits Cycle 2 Over 1 while match is 'completed'
    const predA = await sim.runWithMatchLock('demo', () =>
      submitPrediction({
        matchId: 'demo',
        userId: fanA.id,
        innings: 1,
        over: 1,
        bucket: '0-5',
      }),
    );
    expect(predA.cycle).toBe(2);
    expect(predA.innings).toBe(1);
    expect(predA.over).toBe(1);

    // getUserPredictions returns Fan A's Cycle 2 Over 1 prediction while match is still on Cycle 1
    const meState = await getUserPredictions('demo', fanA.id);
    expect(meState.eligibleCycle).toBe(2);
    expect(meState.eligibleInnings).toBe(1);
    expect(meState.eligibleOver).toBe(1);
    expect(meState.predictions.some((p) => p.id === predA.id)).toBe(true);

    // Concurrent race: runAutomaticTick() starts first, Fan B's submitPrediction() queues behind runWithMatchLock()
    const [tickResult, fanBOutcome] = await Promise.allSettled([
      sim.runAutomaticTick('demo'),
      sim.runWithMatchLock('demo', () =>
        submitPrediction({
          matchId: 'demo',
          userId: fanB.id,
          innings: 1,
          over: 1,
          bucket: '6-10',
        }),
      ),
    ]);

    expect(tickResult.status).toBe('fulfilled');
    if (tickResult.status === 'fulfilled') {
      expect(tickResult.value.ball?.cycle).toBe(2);
      expect(tickResult.value.ball?.over).toBe(1);
    }
    // Since runAutomaticTick acquired the lock first and committed Cycle 2 Ball 1, Fan B's Over 1 submit must reject with 409!
    expect(fanBOutcome.status).toBe('rejected');

    // Finish Cycle 2 Over 1 (5 more legal balls) and verify Fan A's Cycle 2 Over 1 prediction settles
    for (let i = 0; i < 5; i += 1) {
      await sim.stepMatch('demo', { battingRuns: 0, extraType: 'none', wicket: null });
    }
    const settledA = await Prediction.findById(predA.id);
    expect(settledA?.cycle).toBe(2);
    expect(settledA?.status).toBe('settled');
  }, 15_000);

  it('prevents timer scheduling when stop() is called mid-tick, serializes automatic + admin simulation, and avoids catch-up bursts', async () => {
    vi.useFakeTimers();
    try {
      let clockMs = 1000;
      const sim = new MatchSimulator({ intervalMs: 2500, nowFn: () => clockMs, rng: () => 0.1 });

      let releaseTick!: () => void;
      const tickGate = new Promise<void>((r) => {
        releaseTick = r;
      });
      let autoTickCalls = 0;
      const preInitMatch = await sim.ensureMatchInitialized('demo');
      const autoSpy = vi.spyOn(sim, 'runAutomaticTick').mockImplementation(() =>
        sim.runWithMatchLock('demo', async () => {
          autoTickCalls += 1;
          // Simulate slow processing > 2500 ms (3200 ms)
          clockMs += 3200;
          await tickGate;
          return { match: preInitMatch, ball: null, phaseTransitioned: false };
        }),
      );

      await sim.start('demo');
      expect(vi.getTimerCount()).toBe(1);

      // Fire first tick synchronously (now blocked on tickGate inside runWithMatchLock)
      vi.advanceTimersByTime(2500);
      await Promise.resolve();
      expect(autoTickCalls).toBe(1);

      // Call stop() while tick is still unresolved; stop() awaits inFlightByMatch
      const stopPromise = sim.stop();
      releaseTick();
      await stopPromise;

      // No new timer may be scheduled after stop()!
      expect(vi.getTimerCount()).toBe(0);
      expect(sim.isRunning()).toBe(false);
      expect(sim.getCadenceDiagnostics().overrunCount).toBe(1);

      // Advancing time further does not trigger any catch-up or extra ticks
      await vi.advanceTimersByTimeAsync(10_000);
      expect(autoTickCalls).toBe(1);
      autoSpy.mockRestore();
    } finally {
      vi.useRealTimers();
    }

    // Verify concurrent automatic tick + admin stepMatch serialize strictly with monotonic seq
    const sim2 = new MatchSimulator({ intervalMs: 2500, rng: () => 0.2 });
    await sim2.ensureMatchInitialized('demo');
    const [r1, r2, r3] = await Promise.all([
      sim2.runAutomaticTick('demo'),
      sim2.stepMatch('demo', { battingRuns: 4, extraType: 'none', wicket: null }),
      sim2.runAutomaticTick('demo'),
    ]);
    const seqs = [r1.ball?.seq, r2.ball?.seq, r3.ball?.seq];
    expect(seqs).toEqual([1, 2, 3]);

    // Restarting a fresh MatchSimulator after a persisted innings_break preserves seq continuity
    for (let i = 0; i < 10; i += 1) {
      await sim2.stepMatch('demo', { battingRuns: 0, extraType: 'none', wicket: { kind: 'bowled' } });
    }
    const atBreak = await Match.findOne({ matchId: 'demo' });
    expect(atBreak?.status).toBe('innings_break');
    const seqAtBreak = atBreak!.lastSeq;

    const restartedSim = new MatchSimulator({ intervalMs: 2500, rng: () => 0.2 });
    const afterRestart = await restartedSim.runAutomaticTick('demo');
    expect(afterRestart.ball?.seq).toBe(seqAtBreak + 1);
    expect(afterRestart.ball?.innings).toBe(2);
  }, 15_000);
});
