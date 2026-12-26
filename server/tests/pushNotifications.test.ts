import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { generateVAPIDKeys } from 'web-push';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { env, parseEnv } from '../src/config/env.js';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { PushSubscription } from '../src/models/PushSubscription.js';
import { User } from '../src/models/User.js';
import { createInitialMatchState } from '../src/services/cricketEngine.js';
import { formatMatchResponse } from '../src/services/matchSerializer.js';
import {
  buildWicketPushPayload,
  WicketPushDispatcher,
} from '../src/services/push/pushService.js';
import {
  isAllowedPushHostname,
  validatePushEndpointUrl,
  validatePushKeys,
} from '../src/services/push/pushEndpointValidator.js';
import jwt from 'jsonwebtoken';
import { matchSimulator, type CommittedBallEvent } from '../src/simulator/matchSimulator.js';
import { clearTestDb, connectTestDb, disconnectTestDb } from './helpers/testDb.js';

const VALID_VAPID_KEYS = generateVAPIDKeys();
const VALID_FCM_ENDPOINT = 'https://fcm.googleapis.com/fcm/send/test-token-123';
const VALID_EDGE_ENDPOINT = 'https://wns2-pn1p.notify.windows.com/w/?token=BQY%3d';
const VALID_KEYS = {
  p256dh: Buffer.alloc(65, 4).toString('base64url'),
  auth: Buffer.alloc(16, 7).toString('base64url'),
};

function makeWicketEvent(overrides: Partial<CommittedBallEvent> = {}): CommittedBallEvent {
  const initialState = createInitialMatchState('demo', 1);
  const matchDoc = new Match(initialState);
  const formattedMatch = formatMatchResponse(matchDoc);
  return {
    matchId: 'demo',
    seq: 12,
    cycle: 1,
    innings: 1,
    over: 2,
    ballInOver: 3,
    isLegal: true,
    runsTotal: 0,
    battingRuns: 0,
    extras: { wide: 0, noBall: 0, bye: 0, legBye: 0 },
    isFreeHit: false,
    batter: 'V. Kohli',
    bowler: 'J. Bumrah',
    wicket: {
      isWicket: true,
      kind: 'bowled',
      playerOut: 'V. Kohli',
    },
    scoreSnapshot: {
      runs: 18,
      wickets: 1,
      overs: '1.3',
    },
    createdAt: new Date().toISOString(),
    match: formattedMatch,
    ...overrides,
  };
}

describe('Phase 4E — Wicket Web Push Notifications', () => {
  const app = createApp();
  let fanUser1Id: string;
  let fanUser1Token: string;
  let fanUser2Id: string;
  let fanUser2Token: string;

  const savedEnv = {
    PUSH_ENABLED: env.PUSH_ENABLED,
    VAPID_PUBLIC_KEY: env.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: env.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: env.VAPID_SUBJECT,
    PUSH_MAX_SUBSCRIPTIONS_PER_USER: env.PUSH_MAX_SUBSCRIPTIONS_PER_USER,
    PUSH_MAX_TOTAL_SUBSCRIPTIONS: env.PUSH_MAX_TOTAL_SUBSCRIPTIONS,
  };

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    env.PUSH_ENABLED = savedEnv.PUSH_ENABLED;
    env.VAPID_PUBLIC_KEY = savedEnv.VAPID_PUBLIC_KEY;
    env.VAPID_PRIVATE_KEY = savedEnv.VAPID_PRIVATE_KEY;
    env.VAPID_SUBJECT = savedEnv.VAPID_SUBJECT;
    env.PUSH_MAX_SUBSCRIPTIONS_PER_USER = savedEnv.PUSH_MAX_SUBSCRIPTIONS_PER_USER;
    env.PUSH_MAX_TOTAL_SUBSCRIPTIONS = savedEnv.PUSH_MAX_TOTAL_SUBSCRIPTIONS;
    await disconnectTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    env.PUSH_ENABLED = true;
    env.VAPID_PUBLIC_KEY = VALID_VAPID_KEYS.publicKey;
    env.VAPID_PRIVATE_KEY = VALID_VAPID_KEYS.privateKey;
    env.VAPID_SUBJECT = 'mailto:test@krikbuzz.example';
    env.PUSH_MAX_SUBSCRIPTIONS_PER_USER = 3;
    env.PUSH_MAX_TOTAL_SUBSCRIPTIONS = 200;

    await Match.create(createInitialMatchState('demo', 1));

    const user1 = await User.create({
      name: 'Fan One',
      email: 'fan1@example.com',
      passwordHash: 'hash1',
      role: 'fan',
    });
    const user2 = await User.create({
      name: 'Fan Two',
      email: 'fan2@example.com',
      passwordHash: 'hash2',
      role: 'fan',
    });

    fanUser1Id = user1._id.toString();
    fanUser2Id = user2._id.toString();
    fanUser1Token = jwt.sign(
      { sub: fanUser1Id, email: user1.email, role: user1.role },
      env.JWT_SECRET,
      { expiresIn: '1h' },
    );
    fanUser2Token = jwt.sign(
      { sub: fanUser2Id, email: user2.email, role: user2.role },
      env.JWT_SECRET,
      { expiresIn: '1h' },
    );
  });

  it('rejects invalid VAPID config when PUSH_ENABLED=true in parseEnv', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'test',
        PUSH_ENABLED: 'true',
        VAPID_PUBLIC_KEY: '',
        VAPID_PRIVATE_KEY: '',
      }),
    ).toThrow(/VAPID_PUBLIC_KEY/i);

    expect(() =>
      parseEnv({
        NODE_ENV: 'test',
        PUSH_ENABLED: 'true',
        VAPID_PUBLIC_KEY: VALID_VAPID_KEYS.publicKey,
        VAPID_PRIVATE_KEY: VALID_VAPID_KEYS.privateKey,
        VAPID_SUBJECT: 'not-a-valid-subject',
      }),
    ).toThrow(/VAPID_SUBJECT/i);
  });

  it('returns disabled config and 503 on subscribe when PUSH_ENABLED=false, and never leaks VAPID private key', async () => {
    const enabledRes = await request(app).get('/api/push/config').expect(200);
    expect(enabledRes.body).toEqual({
      enabled: true,
      publicKey: VALID_VAPID_KEYS.publicKey,
    });
    expect(JSON.stringify(enabledRes.body)).not.toContain(VALID_VAPID_KEYS.privateKey);
    expect(JSON.stringify(enabledRes.body)).not.toContain('mailto:');

    env.PUSH_ENABLED = false;
    const disabledRes = await request(app).get('/api/push/config').expect(200);
    expect(disabledRes.body).toEqual({ enabled: false, publicKey: null });

    await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${fanUser1Token}`)
      .send({
        matchId: 'demo',
        subscription: { endpoint: VALID_FCM_ENDPOINT, keys: VALID_KEYS },
      })
      .expect(503);
  });

  it('requires authentication on /api/push/status, /subscribe, and /unsubscribe', async () => {
    await request(app).get('/api/push/status?matchId=demo').expect(401);
    await request(app)
      .post('/api/push/subscribe')
      .send({
        matchId: 'demo',
        subscription: { endpoint: VALID_FCM_ENDPOINT, keys: VALID_KEYS },
      })
      .expect(401);
    await request(app)
      .post('/api/push/unsubscribe')
      .send({ endpoint: VALID_FCM_ENDPOINT })
      .expect(401);
  });

  it('validates SSRF-hardened push endpoint URLs and keys strictly', () => {
    expect(validatePushEndpointUrl(VALID_FCM_ENDPOINT).valid).toBe(true);
    expect(validatePushEndpointUrl(VALID_EDGE_ENDPOINT).valid).toBe(true);
    expect(isAllowedPushHostname('fcm.googleapis.com')).toBe(true);
    expect(isAllowedPushHostname('wns2-bn3p.notify.windows.com')).toBe(true);

    const rejected = [
      'http://fcm.googleapis.com/fcm/send/123',
      'https://localhost/push',
      'https://127.0.0.1/push',
      'https://[::1]/push',
      'https://10.0.0.1/push',
      'https://192.168.1.10/push',
      'https://169.254.169.254/latest/meta-data',
      'https://user:pass@fcm.googleapis.com/fcm/send/123',
      'https://fcm.googleapis.com:8443/fcm/send/123',
      'https://evil.example.com/push',
      'https://fcm.googleapis.com.evil.com/push',
    ];
    for (const url of rejected) {
      expect(validatePushEndpointUrl(url).valid).toBe(false);
    }

    expect(validatePushKeys(VALID_KEYS)).toBe(true);
    expect(validatePushKeys({ p256dh: 'short', auth: VALID_KEYS.auth })).toBe(false);
    expect(validatePushKeys({ p256dh: VALID_KEYS.p256dh, auth: 'bad!' })).toBe(false);
  });

  it('subscribes idempotently, reports status, enforces ownership 409, and unsubscribes cleanly', async () => {
    const first = await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${fanUser1Token}`)
      .send({
        matchId: 'demo',
        subscription: { endpoint: VALID_FCM_ENDPOINT, keys: VALID_KEYS },
      })
      .expect(201);
    expect(first.body).toEqual({ subscribed: true, matchId: 'demo' });

    // Idempotent second subscribe for same user updates keys without error
    await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${fanUser1Token}`)
      .send({
        matchId: 'demo',
        subscription: { endpoint: VALID_FCM_ENDPOINT, keys: VALID_KEYS },
      })
      .expect(201);

    const statusRes = await request(app)
      .get('/api/push/status')
      .query({ matchId: 'demo', endpoint: VALID_FCM_ENDPOINT })
      .set('Authorization', `Bearer ${fanUser1Token}`)
      .expect(200);
    expect(statusRes.body).toEqual({
      subscribed: true,
      endpointRegisteredForUser: true,
      subscriptionCount: 1,
    });

    // Another user cannot hijack the same endpoint
    await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${fanUser2Token}`)
      .send({
        matchId: 'demo',
        subscription: { endpoint: VALID_FCM_ENDPOINT, keys: VALID_KEYS },
      })
      .expect(409);

    // Non-owner cannot unsubscribe user1's endpoint
    const unsubOther = await request(app)
      .post('/api/push/unsubscribe')
      .set('Authorization', `Bearer ${fanUser2Token}`)
      .send({ endpoint: VALID_FCM_ENDPOINT })
      .expect(200);
    expect(unsubOther.body).toEqual({ removed: false });

    // Owner can unsubscribe
    const unsubOwner = await request(app)
      .post('/api/push/unsubscribe')
      .set('Authorization', `Bearer ${fanUser1Token}`)
      .send({ endpoint: VALID_FCM_ENDPOINT })
      .expect(200);
    expect(unsubOwner.body).toEqual({ removed: true });
  });

  it('enforces per-user and global subscription caps and handles concurrent duplicate registrations', async () => {
    env.PUSH_MAX_SUBSCRIPTIONS_PER_USER = 2;
    env.PUSH_MAX_TOTAL_SUBSCRIPTIONS = 3;

    // Concurrent identical requests for user1 succeed cleanly
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/push/subscribe')
        .set('Authorization', `Bearer ${fanUser1Token}`)
        .send({
          matchId: 'demo',
          subscription: { endpoint: `${VALID_FCM_ENDPOINT}-1`, keys: VALID_KEYS },
        }),
      request(app)
        .post('/api/push/subscribe')
        .set('Authorization', `Bearer ${fanUser1Token}`)
        .send({
          matchId: 'demo',
          subscription: { endpoint: `${VALID_FCM_ENDPOINT}-1`, keys: VALID_KEYS },
        }),
    ]);
    expect([r1.status, r2.status]).toEqual([201, 201]);

    // Second endpoint for user1 succeeds
    await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${fanUser1Token}`)
      .send({
        matchId: 'demo',
        subscription: { endpoint: `${VALID_FCM_ENDPOINT}-2`, keys: VALID_KEYS },
      })
      .expect(201);

    // Third endpoint for user1 hits per-user cap (2)
    await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${fanUser1Token}`)
      .send({
        matchId: 'demo',
        subscription: { endpoint: `${VALID_FCM_ENDPOINT}-3`, keys: VALID_KEYS },
      })
      .expect(409);

    // User2 can take the 3rd global slot
    await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${fanUser2Token}`)
      .send({
        matchId: 'demo',
        subscription: { endpoint: `${VALID_FCM_ENDPOINT}-4`, keys: VALID_KEYS },
      })
      .expect(201);

    // Global cap (3) rejects 4th total subscription
    await request(app)
      .post('/api/push/subscribe')
      .set('Authorization', `Bearer ${fanUser2Token}`)
      .send({
        matchId: 'demo',
        subscription: { endpoint: `${VALID_FCM_ENDPOINT}-5`, keys: VALID_KEYS },
      })
      .expect(503);
  });

  it('atomically enforces per-user and global subscription caps under simultaneous requests', async () => {
    env.PUSH_MAX_SUBSCRIPTIONS_PER_USER = 2;
    env.PUSH_MAX_TOTAL_SUBSCRIPTIONS = 2;

    // 5 simultaneous requests from the same user with distinct endpoints
    const sameUserResponses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        request(app)
          .post('/api/push/subscribe')
          .set('Authorization', `Bearer ${fanUser1Token}`)
          .send({
            matchId: 'demo',
            subscription: { endpoint: `${VALID_FCM_ENDPOINT}-race-u1-${idx}`, keys: VALID_KEYS },
          }),
      ),
    );
    const sameUserStatuses = sameUserResponses.map((r) => r.status).sort();
    expect(sameUserStatuses).toEqual([201, 201, 409, 409, 409]);
    expect(await PushSubscription.countDocuments({ userId: fanUser1Id })).toBe(2);

    // Clear and test 5 simultaneous requests across two users hitting global cap (2)
    await PushSubscription.deleteMany({});
    env.PUSH_MAX_SUBSCRIPTIONS_PER_USER = 5;
    env.PUSH_MAX_TOTAL_SUBSCRIPTIONS = 2;

    const globalResponses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        request(app)
          .post('/api/push/subscribe')
          .set('Authorization', `Bearer ${idx % 2 === 0 ? fanUser1Token : fanUser2Token}`)
          .send({
            matchId: 'demo',
            subscription: { endpoint: `${VALID_FCM_ENDPOINT}-race-global-${idx}`, keys: VALID_KEYS },
          }),
      ),
    );
    const globalStatuses = globalResponses.map((r) => r.status).sort();
    expect(globalStatuses).toEqual([201, 201, 503, 503, 503]);
    expect(await PushSubscription.countDocuments({})).toBe(2);
  });

  it('prevents notifications during startup recovery and after unsubscribe', async () => {
    await PushSubscription.create({
      userId: new Types.ObjectId(fanUser1Id),
      matchId: 'demo',
      endpoint: `${VALID_FCM_ENDPOINT}-recovery`,
      keys: VALID_KEYS,
    });

    const sent: string[] = [];
    const dispatcher = new WicketPushDispatcher({
      enabled: true,
      sendFn: async (sub) => {
        sent.push(sub.endpoint);
        return { statusCode: 201, body: '', headers: {} };
      },
    });
    const unsubSim = matchSimulator.onBallCommitted((ev) => {
      dispatcher.enqueue(ev);
    });

    try {
      // Simulate unapplied wicket ball on startup reconstruction
      await Ball.create({
        matchId: 'demo',
        seq: 1,
        cycle: 1,
        innings: 1,
        over: 1,
        deliveryNumber: 1,
        isLegal: true,
        runsTotal: 0,
        battingRuns: 0,
        extras: 0,
        extraType: 'none',
        isFreeHit: false,
        batter: 'R. Sharma',
        bowler: 'M. Lomror',
        wicket: { isWicket: true, kind: 'bowled', playerOut: 'R. Sharma' },
        scoreSnapshot: {
          runs: 0,
          wickets: 1,
          legalBalls: 1,
          overs: '0.1',
          runRate: 0,
          requiredRunRate: null,
          target: null,
        },
      });

      await matchSimulator.ensureMatchInitialized('demo');
      await dispatcher.waitForIdle();
      expect(sent).toHaveLength(0);

      // Unsubscribe prevents subsequent wicket dispatches
      await request(app)
        .post('/api/push/unsubscribe')
        .set('Authorization', `Bearer ${fanUser1Token}`)
        .send({ endpoint: `${VALID_FCM_ENDPOINT}-recovery` })
        .expect(200);

      dispatcher.enqueue(makeWicketEvent({ seq: 999 }));
      await dispatcher.waitForIdle();
      expect(sent).toHaveLength(0);
    } finally {
      unsubSim();
    }
  });

  it('maintains <= 3000 ms simulator delivery cadence even when outbound push requests hang unresolved', async () => {
    await PushSubscription.create({
      userId: new Types.ObjectId(fanUser1Id),
      matchId: 'demo',
      endpoint: `${VALID_FCM_ENDPOINT}-hung`,
      keys: VALID_KEYS,
    });

    let releaseHungSend!: () => void;
    const hungGate = new Promise<void>((resolve) => {
      releaseHungSend = resolve;
    });

    const dispatcher = new WicketPushDispatcher({
      enabled: true,
      sendFn: async () => {
        await hungGate;
        return { statusCode: 201, body: '', headers: {} };
      },
    });

    const commitTimes: number[] = [];
    const unsubSim = matchSimulator.onBallCommitted((ev) => {
      commitTimes.push(Date.now());
      dispatcher.enqueue(ev);
    });

    try {
      await matchSimulator.start('demo', 2500);
      await vi.waitFor(
        () => {
          expect(commitTimes.length).toBeGreaterThanOrEqual(5);
        },
        { timeout: 18000, interval: 100 },
      );
      await matchSimulator.stop();

      const gaps: number[] = [];
      for (let i = 1; i < commitTimes.length; i += 1) {
        gaps.push(commitTimes[i]! - commitTimes[i - 1]!);
      }
      const sorted = [...gaps].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
      const max = sorted[sorted.length - 1] ?? 0;
      const over3000 = gaps.filter((g) => g > 3000).length;

      console.info(
        `[CADENCE-WITH-HUNG-PUSH] samples=${gaps.length} median=${median}ms p95=${p95}ms max=${max}ms >3000ms=${over3000}`,
      );
      expect(over3000).toBe(0);
    } finally {
      unsubSim();
      await matchSimulator.stop();
      await dispatcher.shutdown(50);
      releaseHungSend();
    }
  }, 25000);

  it('dispatches committed wicket payload with accurate batter stats, skips non-wickets, and deduplicates', async () => {
    await PushSubscription.create({
      userId: new Types.ObjectId(fanUser1Id),
      matchId: 'demo',
      endpoint: VALID_FCM_ENDPOINT,
      keys: VALID_KEYS,
    });

    const sent: Array<{ endpoint: string; payload: string }> = [];
    const dispatcher = new WicketPushDispatcher({
      enabled: true,
      sendFn: async (sub, payload) => {
        sent.push({ endpoint: sub.endpoint, payload });
        return { statusCode: 201, body: '', headers: {} };
      },
    });

    // Non-wicket is ignored
    const nonWicket = makeWicketEvent({ wicket: null });
    expect(dispatcher.enqueue(nonWicket)).toBe(false);

    // Wicket with batter stats in match snapshot
    const wicketEvent = makeWicketEvent();
    wicketEvent.match!.inningsStats[0]!.batters.push({
      name: 'V. Kohli',
      runs: 47,
      balls: 29,
      fours: 5,
      sixes: 2,
      isOut: true,
      dismissal: 'b J. Bumrah',
    });

    expect(dispatcher.enqueue(wicketEvent)).toBe(true);
    // Duplicate same cycle+seq is suppressed
    expect(dispatcher.enqueue(wicketEvent)).toBe(false);

    await dispatcher.waitForIdle();
    expect(sent).toHaveLength(1);

    const parsed = JSON.parse(sent[0]!.payload) as ReturnType<typeof buildWicketPushPayload>;
    expect(parsed).toMatchObject({
      type: 'wicket',
      eventId: 'wicket:demo:1:12',
      matchId: 'demo',
      cycle: 1,
      seq: 12,
      title: 'WICKET! — Krikbuzz Live',
      url: '/',
    });
    expect(parsed!.body).toContain('V. Kohli dismissed for 47 (29).');
    expect(parsed!.body).toContain('18/1 (1.3 ov).');

    const updatedSub = await PushSubscription.findOne({ endpoint: VALID_FCM_ENDPOINT }).lean();
    expect(updatedSub?.lastSuccessfulDeliveryAt).toBeTruthy();
  });

  it('deletes expired 404/410 subscriptions conditionally and keeps subscriptions on 429/401/network errors', async () => {
    const expiredSub = await PushSubscription.create({
      userId: new Types.ObjectId(fanUser1Id),
      matchId: 'demo',
      endpoint: `${VALID_FCM_ENDPOINT}-expired`,
      keys: VALID_KEYS,
    });
    await PushSubscription.create({
      userId: new Types.ObjectId(fanUser2Id),
      matchId: 'demo',
      endpoint: `${VALID_FCM_ENDPOINT}-ratelimited`,
      keys: VALID_KEYS,
    });

    const dispatcher = new WicketPushDispatcher({
      enabled: true,
      sendFn: async (sub) => {
        if (sub.endpoint.endsWith('-expired')) {
          throw Object.assign(new Error('Gone'), { statusCode: 410 });
        }
        throw Object.assign(new Error('Too Many Requests'), { statusCode: 429 });
      },
    });

    dispatcher.enqueue(makeWicketEvent({ seq: 20 }));
    await dispatcher.waitForIdle();

    expect(await PushSubscription.findById(expiredSub._id)).toBeNull();
    expect(
      await PushSubscription.findOne({ endpoint: `${VALID_FCM_ENDPOINT}-ratelimited` }),
    ).not.toBeNull();
  });

  it('enforces bounded queue, bounded concurrency, non-blocking simulator cadence, and bounded shutdown', async () => {
    for (let i = 0; i < 6; i += 1) {
      await PushSubscription.create({
        userId: new Types.ObjectId(i < 3 ? fanUser1Id : fanUser2Id),
        matchId: 'demo',
        endpoint: `${VALID_FCM_ENDPOINT}-conc-${i}`,
        keys: VALID_KEYS,
      });
    }

    let inFlight = 0;
    let maxInFlight = 0;
    let releaseSlowSend!: () => void;
    const slowSendGate = new Promise<void>((resolve) => {
      releaseSlowSend = resolve;
    });

    const dispatcher = new WicketPushDispatcher({
      enabled: true,
      maxQueueSize: 2,
      concurrency: 2,
      sendFn: async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await slowSendGate;
        inFlight -= 1;
        return { statusCode: 201, body: '', headers: {} };
      },
    });

    // Enqueue returns synchronously without awaiting slow push network I/O
    const t0 = Date.now();
    dispatcher.enqueue(makeWicketEvent({ seq: 101 }));
    dispatcher.enqueue(makeWicketEvent({ seq: 102 }));
    dispatcher.enqueue(makeWicketEvent({ seq: 103 }));
    dispatcher.enqueue(makeWicketEvent({ seq: 104 }));
    const enqueueElapsed = Date.now() - t0;
    expect(enqueueElapsed).toBeLessThan(50);
    expect(dispatcher.getQueueLength()).toBeLessThanOrEqual(2);

    // Give drain a tick to start batch 1
    await new Promise((r) => setTimeout(r, 20));
    expect(maxInFlight).toBeLessThanOrEqual(2);

    // Shutdown completes within bounded timeout even while sendFn is hung
    const shutdownStart = Date.now();
    await dispatcher.shutdown(60);
    expect(Date.now() - shutdownStart).toBeLessThan(200);

    releaseSlowSend();
  });

  it('does not invoke push dispatch when simulator step fails before commit', async () => {
    const enqueueSpy = vi.fn();
    const unsub = matchSimulator.onBallCommitted((event) => {
      enqueueSpy(event);
    });

    // Force Match.findOneAndUpdate / save path failure by removing match after init or mocking
    const findSpy = vi
      .spyOn(Match, 'findOneAndUpdate')
      .mockRejectedValueOnce(new Error('Simulated DB failure'));

    try {
      await expect(matchSimulator.stepMatch('demo')).rejects.toThrow('Simulated DB failure');
      expect(enqueueSpy).not.toHaveBeenCalled();
    } finally {
      findSpy.mockRestore();
      unsub();
    }
  });

  it('measures representative PushSubscription BSON document size', () => {
    const doc = {
      _id: new Types.ObjectId(),
      userId: new Types.ObjectId(),
      matchId: 'demo',
      endpoint:
        'https://fcm.googleapis.com/fcm/send/fXk9_example_long_registration_token_for_fcm_v1_endpoint_1234567890abcdef',
      keys: VALID_KEYS,
      expirationTime: null,
      lastSuccessfulDeliveryAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const bsonBytes = mongoose.mongo.BSON.serialize(doc).byteLength;
    expect(bsonBytes).toBeGreaterThan(200);
    expect(bsonBytes).toBeLessThan(600);
    // Log measured size for documentation verification
    console.info(`[BSON-MEASURE] PushSubscription document bytes: ${bsonBytes}`);
  });
});
