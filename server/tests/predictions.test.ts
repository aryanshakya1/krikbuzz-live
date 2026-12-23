import http from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { Prediction } from '../src/models/Prediction.js';
import { User } from '../src/models/User.js';
import {
  classifyRunsToBucket,
  reconcilePendingPredictions,
  scorePrediction,
  settleOverPredictions,
} from '../src/services/prediction.service.js';
import { matchSimulator } from '../src/simulator/matchSimulator.js';
import { WebSocketHub } from '../src/websocket/wsHub.js';

describe('Predictions and Live Leaderboard (M4)', () => {
  let replSet: MongoMemoryReplSet | null = null;
  const app = createApp();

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
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) {
      await replSet.stop();
      replSet = null;
    }
  });

  async function signupFan(name: string, email: string) {
    const res = await request(app).post('/api/auth/signup').send({
      name,
      email,
      password: 'strong-password-123',
    });
    expect(res.status).toBe(201);
    return res.body as { token: string; user: { id: string; name: string; email: string } };
  }

  it('validates prediction inputs, auth, duplicate prevention, and eligible over rules', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    const fan = await signupFan('Aarav', 'aarav@example.com');

    // Unauthenticated rejected
    const unauth = await request(app)
      .post('/api/matches/demo/predictions')
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(unauth.status).toBe(401);

    // Invalid bucket rejected
    const badBucket = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '12+' });
    expect(badBucket.status).toBe(400);

    // Invalid innings / arbitrary future over rejected
    const badInnings = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 2, over: 1, bucket: '6-10' });
    expect(badInnings.status).toBe(409);

    const futureOver = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 5, bucket: '6-10' });
    expect(futureOver.status).toBe(409);

    // Valid prediction for Over 1 succeeds
    const okRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(okRes.status).toBe(201);
    expect(okRes.body.prediction).toMatchObject({
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
      bucket: '6-10',
      status: 'pending',
    });

    // Duplicate prediction rejected
    const dupRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(dupRes.status).toBe(409);
  });

  it('locks over on first legal delivery, first wide, and first no-ball, and handles concurrent submissions', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    const fan1 = await signupFan('Fan One', 'fan1@example.com');
    const fan2 = await signupFan('Fan Two', 'fan2@example.com');

    // 1. Concurrent duplicate submissions for fan1
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1.token}`)
        .send({ innings: 1, over: 1, bucket: '0-5' }),
      request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan1.token}`)
        .send({ innings: 1, over: 1, bucket: '11+' }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);

    // 2. First wide locks Over 1 immediately (even though legalBalls === 0)
    await matchSimulator.stepMatch('demo', { battingRuns: 0, extraType: 'wide' });
    const afterWide = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(afterWide.status).toBe(409);

    // Over 2 is now eligible
    const over2Ok = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2.token}`)
      .send({ innings: 1, over: 2, bucket: '6-10' });
    expect(over2Ok.status).toBe(201);

    // Complete Over 1 (6 legal balls), then bowl first delivery of Over 2 as a no-ball
    for (let i = 0; i < 6; i++) {
      await matchSimulator.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
    }
    await matchSimulator.stepMatch('demo', { battingRuns: 0, extraType: 'no_ball' });

    const fan3 = await signupFan('Fan Three', 'fan3@example.com');
    const afterNoBall = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan3.token}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    expect(afterNoBall.status).toBe(409);

    // Concurrent simulator delivery + prediction submission serialize cleanly without 500s
    const [simRes, predRes] = await Promise.all([
      matchSimulator.stepMatch('demo', { battingRuns: 1, extraType: 'none' }),
      request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan3.token}`)
        .send({ innings: 1, over: 3, bucket: '6-10' }),
    ]);
    expect(simRes.ball).toBeTruthy();
    expect(predRes.status).toBe(201);
  });

  it('classifies boundary values (0,5,6,10,11), scores 10/3/0, includes extras, and is idempotent', async () => {
    expect(classifyRunsToBucket(0)).toBe('0-5');
    expect(classifyRunsToBucket(5)).toBe('0-5');
    expect(classifyRunsToBucket(6)).toBe('6-10');
    expect(classifyRunsToBucket(10)).toBe('6-10');
    expect(classifyRunsToBucket(11)).toBe('11+');

    expect(scorePrediction('6-10', '6-10')).toBe(10);
    expect(scorePrediction('0-5', '6-10')).toBe(3);
    expect(scorePrediction('11+', '6-10')).toBe(3);
    expect(scorePrediction('0-5', '11+')).toBe(0);
    expect(scorePrediction('11+', '0-5')).toBe(0);

    await matchSimulator.ensureMatchInitialized('demo');
    const fanExact = await signupFan('Exact Fan', 'exact@example.com');
    const fanAdj = await signupFan('Adj Fan', 'adj@example.com');
    const fanMiss = await signupFan('Miss Fan', 'miss@example.com');

    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanExact.token}`)
      .send({ innings: 1, over: 1, bucket: '11+' });
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanAdj.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanMiss.token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });

    // Bowl 1 wide (+1) + 5 dot balls + 1 ball of 4 runs + 1 ball of 6 runs = 11 runs in Over 1
    await matchSimulator.stepMatch('demo', { battingRuns: 0, extraType: 'wide' });
    await matchSimulator.stepMatch('demo', { battingRuns: 4, extraType: 'none' });
    await matchSimulator.stepMatch('demo', { battingRuns: 6, extraType: 'none' });
    for (let i = 0; i < 4; i++) {
      await matchSimulator.stepMatch('demo', { battingRuns: 0, extraType: 'none' });
    }

    // Re-running settlement is idempotent (0 modified)
    const secondRun = await settleOverPredictions('demo', 1, 1, 1);
    expect(secondRun).toBe(0);

    const lbRes = await request(app).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard).toEqual([
      {
        rank: 1,
        userId: fanExact.user.id,
        name: 'Exact Fan',
        totalPoints: 10,
        correctPredictions: 1,
        adjacentPredictions: 0,
        settledPredictions: 1,
      },
      {
        rank: 2,
        userId: fanAdj.user.id,
        name: 'Adj Fan',
        totalPoints: 3,
        correctPredictions: 0,
        adjacentPredictions: 1,
        settledPredictions: 1,
      },
      {
        rank: 3,
        userId: fanMiss.user.id,
        name: 'Miss Fan',
        totalPoints: 0,
        correctPredictions: 0,
        adjacentPredictions: 0,
        settledPredictions: 1,
      },
    ]);
    // Ensure no email or passwordHash leaked
    expect(JSON.stringify(lbRes.body)).not.toContain('exact@example.com');
  });

  it('settles partial-over all-out endings, voids unplayed overs, isolates cycles, and recovers pending on restart', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    const fan = await signupFan('Cycle Fan', 'cycle@example.com');

    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });

    // 10 wickets in Over 1 & 2 ends Innings 1 mid-over 2 (seq 1..10)
    for (let i = 0; i < 6; i++) {
      await matchSimulator.stepMatch('demo', {
        battingRuns: 0,
        extraType: 'none',
        wicket: { kind: 'bowled' },
      });
    }
    // Predict Over 2 and Over 3 while Over 2 is still open; Over 2 ends at 4th ball (10th wicket), Over 3 never occurs
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });

    for (let i = 0; i < 4; i++) {
      await matchSimulator.stepMatch('demo', {
        battingRuns: 0,
        extraType: 'none',
        wicket: { kind: 'bowled' },
      });
    }

    const predsAfterInn1 = await Prediction.find({ matchId: 'demo' }).sort({ over: 1 }).lean();
    expect(predsAfterInn1[0]?.status).toBe('settled');
    expect(predsAfterInn1[0]?.points).toBe(10);
    expect(predsAfterInn1[1]?.status).toBe('settled');
    expect(predsAfterInn1[1]?.points).toBe(10);

    // Insert a pending prediction for Over 5 of Innings 1 (which never occurred) and simulate restart recovery
    await Prediction.create({
      userId: new mongoose.Types.ObjectId(fan.user.id),
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 5,
      bucket: '6-10',
      status: 'pending',
    });

    await matchSimulator.ensureMatchInitialized('demo');
    const voided = await Prediction.findOne({ matchId: 'demo', cycle: 1, innings: 1, over: 5 }).lean();
    expect(voided?.status).toBe('void');
    expect(voided?.points).toBe(0);

    // Transition to Innings 2, finish it, transition to Cycle 2, and confirm fan can predict Cycle 2 Over 1 without conflict
    await matchSimulator.stepMatch('demo'); // innings_break -> Innings 2
    for (let i = 0; i < 10; i++) {
      await matchSimulator.stepMatch('demo', {
        battingRuns: 0,
        extraType: 'none',
        wicket: { kind: 'bowled' },
      });
    }
    await matchSimulator.stepMatch('demo'); // completed -> Cycle 2

    const cycle2Pred = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(cycle2Pred.status).toBe(201);
    expect(cycle2Pred.body.prediction.cycle).toBe(2);
  });

  describe('Real-Time WebSocket Leaderboard Broadcast', () => {
    let server: http.Server | null = null;
    let hub: WebSocketHub | null = null;

    afterEach(async () => {
      if (hub) {
        await hub.close();
        hub = null;
      }
      if (server) {
        await new Promise<void>((resolve) => server!.close(() => resolve()));
        server = null;
      }
    });

    it('broadcasts type:"leaderboard" over /ws when an over settles', async () => {
      await matchSimulator.ensureMatchInitialized('demo');
      server = http.createServer(app);
      hub = new WebSocketHub({ simulator: matchSimulator });
      hub.attach(server);

      await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
      const { port } = server.address() as AddressInfo;

      const fan = await signupFan('WS Fan', 'wsfan@example.com');
      await request(app)
        .post('/api/matches/demo/predictions')
        .set('Authorization', `Bearer ${fan.token}`)
        .send({ innings: 1, over: 1, bucket: '6-10' });

      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=0`);
      const messages: Array<Record<string, unknown>> = [];
      await new Promise<void>((resolve) => {
        ws.on('message', (raw) => {
          const msg = JSON.parse(String(raw)) as Record<string, unknown>;
          messages.push(msg);
          if (msg.type === 'sync') resolve();
        });
      });

      const leaderboardPromise = new Promise<Record<string, unknown>>((resolve) => {
        ws.on('message', (raw) => {
          const msg = JSON.parse(String(raw)) as Record<string, unknown>;
          if (msg.type === 'leaderboard') resolve(msg);
        });
      });

      for (let i = 0; i < 6; i++) {
        await matchSimulator.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
      }

      const lbEvent = await leaderboardPromise;
      expect(lbEvent.type).toBe('leaderboard');
      expect(lbEvent.matchId).toBe('demo');
      expect(lbEvent.seq).toBeUndefined();
      expect(lbEvent.leaderboard).toEqual([
        expect.objectContaining({
          rank: 1,
          name: 'WS Fan',
          totalPoints: 10,
        }),
      ]);

      // Verify Match doc was not corrupted
      const matchDoc = await Match.findOne({ matchId: 'demo' }).lean();
      expect(matchDoc?.lastSeq).toBe(6);

      ws.close();
    });
  });

  it('settles legacy v1, compact v2 (with omitted defaults), and mixed overs identically at bucket boundaries', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    const fan = await signupFan('Compat Fan', 'compat@example.com');
    const userId = new mongoose.Types.ObjectId(fan.user.id);

    // Over 1: Entirely Legacy v1 (5 runs -> '0-5', wide + 4 runs -> 5 total)
    await Ball.create([
      {
        matchId: 'demo',
        cycle: 1,
        seq: 1,
        innings: 1,
        over: 1,
        deliveryNumber: 1,
        batter: 'R. Sharma',
        bowler: 'M. Lomror',
        battingRuns: 0,
        extras: 1,
        extraType: 'wide',
        isLegal: false,
        isFreeHit: false,
        wicket: { isWicket: false, kind: null, playerOut: null },
        scoreSnapshot: { runs: 1, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0, requiredRunRate: null, target: null },
      },
      {
        matchId: 'demo',
        cycle: 1,
        seq: 2,
        innings: 1,
        over: 1,
        deliveryNumber: 2,
        batter: 'R. Sharma',
        bowler: 'M. Lomror',
        battingRuns: 4,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isFreeHit: false,
        wicket: { isWicket: false, kind: null, playerOut: null },
        scoreSnapshot: { runs: 5, wickets: 0, legalBalls: 1, overs: '0.1', runRate: 30, requiredRunRate: null, target: null },
      },
    ]);
    await Prediction.create({
      userId,
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 1,
      bucket: '0-5',
      status: 'pending',
    });
    expect(await settleOverPredictions('demo', 1, 1, 1)).toBe(1);
    const settledV1 = await Prediction.findOne({ userId, over: 1 }).lean();
    expect(settledV1?.actualRuns).toBe(5);
    expect(settledV1?.actualBucket).toBe('0-5');
    expect(settledV1?.points).toBe(10);

    // Over 2: Entirely Compact v2 with omitted ex (wide et:1 -> 1 extra, no_ball et:2 -> 1 extra + 4 batting = 6 runs -> '6-10')
    await Ball.create([
      {
        matchId: 'demo',
        cycle: 1,
        seq: 3,
        innings: 1,
        over: 2,
        v: 2,
        dn: 1,
        bt: 'R. Sharma',
        bw: 'M. Lomror',
        r: 0,
        et: 1, // wide, ex omitted -> defaults to 1
        sr: 6,
        sw: 0,
        sb: 1,
      },
      {
        matchId: 'demo',
        cycle: 1,
        seq: 4,
        innings: 1,
        over: 2,
        v: 2,
        dn: 2,
        bt: 'R. Sharma',
        bw: 'M. Lomror',
        r: 4,
        et: 2, // no_ball, ex omitted -> defaults to 1
        sr: 11,
        sw: 0,
        sb: 1,
      },
    ]);
    await Prediction.create({
      userId,
      matchId: 'demo',
      cycle: 1,
      innings: 1,
      over: 2,
      bucket: '6-10',
      status: 'pending',
    });
    expect(await settleOverPredictions('demo', 1, 1, 2)).toBe(1);
    const settledV2 = await Prediction.findOne({ userId, over: 2 }).lean();
    expect(settledV2?.actualRuns).toBe(6);
    expect(settledV2?.actualBucket).toBe('6-10');
    expect(settledV2?.points).toBe(10);

    // Over 3: Mixed legacy v1 + compact v2 (10 runs -> '6-10') and Over 4 (11 runs -> '11+')
    await Ball.create([
      {
        matchId: 'demo',
        cycle: 1,
        seq: 5,
        innings: 1,
        over: 3,
        deliveryNumber: 1,
        batter: 'R. Sharma',
        bowler: 'M. Lomror',
        battingRuns: 6,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isFreeHit: false,
        wicket: { isWicket: false, kind: null, playerOut: null },
        scoreSnapshot: { runs: 17, wickets: 0, legalBalls: 2, overs: '0.2', runRate: 51, requiredRunRate: null, target: null },
      },
      {
        matchId: 'demo',
        cycle: 1,
        seq: 6,
        innings: 1,
        over: 3,
        v: 2,
        dn: 2,
        bt: 'R. Sharma',
        bw: 'M. Lomror',
        r: 4,
        sr: 21,
        sw: 0,
        sb: 3,
      },
      {
        matchId: 'demo',
        cycle: 1,
        seq: 7,
        innings: 1,
        over: 4,
        v: 2,
        dn: 1,
        bt: 'R. Sharma',
        bw: 'M. Lomror',
        r: 6,
        sr: 27,
        sw: 0,
        sb: 4,
      },
      {
        matchId: 'demo',
        cycle: 1,
        seq: 8,
        innings: 1,
        over: 4,
        v: 2,
        dn: 2,
        bt: 'R. Sharma',
        bw: 'M. Lomror',
        r: 4,
        et: 2, // +1 no-ball extra = 11 total
        sr: 32,
        sw: 0,
        sb: 4,
      },
    ]);
    await Prediction.create([
      { userId, matchId: 'demo', cycle: 1, innings: 1, over: 3, bucket: '6-10', status: 'pending' },
      { userId, matchId: 'demo', cycle: 1, innings: 1, over: 4, bucket: '11+', status: 'pending' },
    ]);
    await settleOverPredictions('demo', 1, 1, 3);
    await settleOverPredictions('demo', 1, 1, 4);
    expect((await Prediction.findOne({ userId, over: 3 }).lean())?.actualBucket).toBe('6-10');
    expect((await Prediction.findOne({ userId, over: 4 }).lean())?.actualBucket).toBe('11+');
  });

  it('enforces fan-only authorization (403 for admin) and rolls back settlement on transaction failure', async () => {
    await matchSimulator.ensureMatchInitialized('demo');
    const adminUser = await User.create({
      name: 'Admin User',
      email: 'admin-pred@example.com',
      passwordHash: 'hashed',
      role: 'admin',
    });
    const adminToken = jwt.sign(
      { sub: adminUser._id.toString(), role: 'admin', email: adminUser.email, name: adminUser.name },
      env.JWT_SECRET,
      { expiresIn: '1h' },
    );

    const adminRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(adminRes.status).toBe(403);

    const fan = await signupFan('Rollback Fan', 'rollback-pred@example.com');
    const predRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(predRes.status).toBe(201);

    // Play 5 legal balls of Over 1
    for (let i = 0; i < 5; i++) {
      await matchSimulator.stepMatch('demo', { battingRuns: 0, extraType: 'none' });
    }

    // Force Match.findOneAndUpdate to fail on the 6th ball (which triggers settlement)
    const leaderboardSpy = vi.fn();
    const unsub = matchSimulator.onLeaderboardUpdated(leaderboardSpy);
    const updateSpy = vi
      .spyOn(Match, 'findOneAndUpdate')
      .mockRejectedValueOnce(new Error('Simulated DB failure during settlement tx'));

    await expect(
      matchSimulator.stepMatch('demo', { battingRuns: 0, extraType: 'none' }),
    ).rejects.toThrow('Simulated DB failure during settlement tx');

    updateSpy.mockRestore();
    unsub();

    // Verify rollback: prediction stays pending, 0 points, no leaderboard broadcast, Ball count still 5
    expect(leaderboardSpy).not.toHaveBeenCalled();
    const predAfterRollback = await Prediction.findOne({
      userId: new mongoose.Types.ObjectId(fan.user.id),
      over: 1,
    }).lean();
    expect(predAfterRollback?.status).toBe('pending');
    expect(predAfterRollback?.points).toBe(0);
    expect(await Ball.countDocuments({ matchId: 'demo' })).toBe(5);

    // Retry the 6th ball cleanly -> settles once
    await matchSimulator.stepMatch('demo', { battingRuns: 0, extraType: 'none' });
    const predAfterCommit = await Prediction.findOne({
      userId: new mongoose.Types.ObjectId(fan.user.id),
      over: 1,
    }).lean();
    expect(predAfterCommit?.status).toBe('settled');
    expect(predAfterCommit?.points).toBe(10);

    // Startup reconciliation is idempotent and does not double-count
    expect(await reconcilePendingPredictions('demo')).toBe(false);
  });
});
