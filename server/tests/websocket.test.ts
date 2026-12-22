import http from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.js';
import { Match } from '../src/models/Match.js';
import { getMatchSnapshot } from '../src/services/match.service.js';
import { MatchSimulator } from '../src/simulator/matchSimulator.js';
import { WebSocketHub, type WebSocketHubOptions } from '../src/websocket/wsHub.js';

interface WsTestClient {
  ws: WebSocket;
  messages: Array<Record<string, unknown>>;
  waitForMessage: (predicate: (msg: Record<string, unknown>) => boolean, timeoutMs?: number) => Promise<Record<string, unknown>>;
  waitForClose: (timeoutMs?: number) => Promise<{ code: number; reason: string }>;
}

function connectWsClient(url: string, options?: { autoPong?: boolean }): WsTestClient {
  const ws = new WebSocket(url, { autoPong: options?.autoPong ?? true });
  const messages: Array<Record<string, unknown>> = [];
  let closeResult: { code: number; reason: string } | null = null;
  const closeWaiters: Array<(result: { code: number; reason: string }) => void> = [];
  const waiters: Array<{
    predicate: (msg: Record<string, unknown>) => boolean;
    resolve: (msg: Record<string, unknown>) => void;
    reject: (err: Error) => void;
  }> = [];

  ws.once('close', (code, reason) => {
    closeResult = { code, reason: reason.toString() };
    while (closeWaiters.length > 0) {
      const resolve = closeWaiters.shift();
      resolve?.(closeResult);
    }
  });

  ws.on('message', (raw) => {
    const parsed = JSON.parse(String(raw)) as Record<string, unknown>;
    messages.push(parsed);
    for (let i = waiters.length - 1; i >= 0; i--) {
      const waiter = waiters[i]!;
      if (waiter.predicate(parsed)) {
        waiters.splice(i, 1);
        waiter.resolve(parsed);
      }
    }
  });

  const waitForMessage = (
    predicate: (msg: Record<string, unknown>) => boolean,
    timeoutMs = 5000,
  ) => {
    const existing = messages.find(predicate);
    if (existing) {
      return Promise.resolve(existing);
    }
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Timed out waiting for WebSocket message'));
      }, timeoutMs);
      waiters.push({
        predicate,
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });
  };

  const waitForClose = (timeoutMs = 5000) => {
    if (closeResult !== null) {
      return Promise.resolve(closeResult);
    }
    return new Promise<{ code: number; reason: string }>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = closeWaiters.indexOf(onClose);
        if (idx !== -1) closeWaiters.splice(idx, 1);
        reject(new Error('Timed out waiting for WS close'));
      }, timeoutMs);
      const onClose = (result: { code: number; reason: string }) => {
        clearTimeout(timer);
        resolve(result);
      };
      closeWaiters.push(onClose);
    });
  };

  return { ws, messages, waitForMessage, waitForClose };
}

describe('Native WebSocket Hub & Replay (M3)', () => {
  let replSet: MongoMemoryReplSet | null = null;
  let server: http.Server | null = null;
  let hub: WebSocketHub | null = null;
  let sim: MatchSimulator;
  let baseUrl = '';
  let httpBaseUrl = '';
  const openClients: WebSocket[] = [];

  async function startTestServer(hubOptions?: WebSocketHubOptions) {
    sim = new MatchSimulator({ rng: () => 0.5 });
    await sim.ensureMatchInitialized('demo');

    const app = createApp();
    server = http.createServer(app);
    hub = new WebSocketHub({ simulator: sim, ...hubOptions });
    hub.attach(server);

    await new Promise<void>((resolve) => {
      server!.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `ws://127.0.0.1:${addr.port}`;
    httpBaseUrl = `http://127.0.0.1:${addr.port}`;
  }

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

  afterEach(async () => {
    for (const ws of openClients) {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }
    openClients.length = 0;

    if (hub) {
      await hub.close();
      hub = null;
    }
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) {
      await replSet.stop();
      replSet = null;
    }
  });

  it('connects to /ws, rejects invalid matchId and invalid since', async () => {
    await startTestServer();

    const valid = connectWsClient(`${baseUrl}/ws?matchId=demo&since=0`);
    openClients.push(valid.ws);
    const syncMsg = await valid.waitForMessage((m) => m.type === 'sync');
    expect(syncMsg.matchId).toBe('demo');
    expect(syncMsg.lastSeq).toBe(0);

    const unknown = connectWsClient(`${baseUrl}/ws?matchId=unknown&since=0`);
    openClients.push(unknown.ws);
    const unknownClose = await unknown.waitForClose();
    expect(unknownClose.code).toBe(4004);

    const badSince = connectWsClient(`${baseUrl}/ws?matchId=demo&since=-1`);
    openClients.push(badSince.ws);
    const badSinceClose = await badSince.waitForClose();
    expect(badSinceClose.code).toBe(1008);

    const alphaSince = connectWsClient(`${baseUrl}/ws?matchId=demo&since=abc`);
    openClients.push(alphaSince.ws);
    const alphaClose = await alphaSince.waitForClose();
    expect(alphaClose.code).toBe(1008);
  });

  it('broadcasts canonical balls to multiple subscribers only after commit, never on rollback', async () => {
    await startTestServer();

    const c1 = connectWsClient(`${baseUrl}/ws?matchId=demo&since=0`);
    const c2 = connectWsClient(`${baseUrl}/ws?matchId=demo&since=0`);
    openClients.push(c1.ws, c2.ws);

    await Promise.all([
      c1.waitForMessage((m) => m.type === 'sync'),
      c2.waitForMessage((m) => m.type === 'sync'),
    ]);

    // Rollback transaction must NOT broadcast
    const spy = vi.spyOn(Match, 'findOneAndUpdate').mockRejectedValueOnce(new Error('DB fail'));
    await expect(sim.stepMatch('demo', { battingRuns: 6, extraType: 'none' })).rejects.toThrow(
      'DB fail',
    );
    spy.mockRestore();

    // Committed ball MUST broadcast to both subscribers
    await sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' });

    const [b1, b2] = await Promise.all([
      c1.waitForMessage((m) => m.type === 'ball' && m.seq === 1),
      c2.waitForMessage((m) => m.type === 'ball' && m.seq === 1),
    ]);

    expect(b1.battingRuns).toBe(4);
    expect(b1.matchId).toBe('demo');
    expect(b1.scoreSnapshot).toMatchObject({ runs: 4, wickets: 0, overs: '0.1' });
    expect(b2.seq).toBe(1);
    expect(c1.messages.filter((m) => m.type === 'ball')).toHaveLength(1);
  });

  it('replays missed balls in order on reconnect and across match cycles', async () => {
    await startTestServer();

    // Bowl 2 balls, then disconnect and bowl 2 more
    await sim.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
    await sim.stepMatch('demo', { battingRuns: 2, extraType: 'none' });

    const c1 = connectWsClient(`${baseUrl}/ws?matchId=demo&since=0`);
    openClients.push(c1.ws);
    await c1.waitForMessage((m) => m.type === 'sync' && m.lastSeq === 2);

    const ballSeqs1 = c1.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(ballSeqs1).toEqual([1, 2]);
    c1.ws.close();
    await c1.waitForClose();

    // Bowl 2 more balls while disconnected
    await sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' });
    await sim.stepMatch('demo', { battingRuns: 6, extraType: 'none' });

    // Reconnect from lastSeq=2
    const c2 = connectWsClient(`${baseUrl}/ws?matchId=demo&since=2`);
    openClients.push(c2.ws);
    await c2.waitForMessage((m) => m.type === 'sync' && m.lastSeq === 4);

    const replayedSeqs = c2.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(replayedSeqs).toEqual([3, 4]);

    // Verify snapshot endpoint matches committed state
    const snapRes = await request(httpBaseUrl).get('/api/matches/demo/snapshot');
    expect(snapRes.status).toBe(200);
    expect(snapRes.body.snapshotSeq).toBe(4);
    expect(snapRes.body.match.totalRuns).toBe(13);
    expect(snapRes.body.analytics.cycle).toBe(1);
  });

  it('delivers balls committed during replay-to-live transition exactly once with zero gaps', async () => {
    let injected = false;
    await startTestServer({
      onBeforeReplayQuery: async () => {
        if (!injected) {
          injected = true;
          // Commit seq=3 AFTER high-water H=2 was captured and BEFORE history query runs!
          await sim.stepMatch('demo', { battingRuns: 6, extraType: 'none' });
        }
      },
    });

    await sim.stepMatch('demo', { battingRuns: 1, extraType: 'none' }); // seq 1
    await sim.stepMatch('demo', { battingRuns: 2, extraType: 'none' }); // seq 2

    const client = connectWsClient(`${baseUrl}/ws?matchId=demo&since=0`);
    openClients.push(client.ws);

    const syncMsg = await client.waitForMessage((m) => m.type === 'sync');
    expect(syncMsg.lastSeq).toBe(3);

    // Also bowl seq=4 in live mode
    await sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' });
    await client.waitForMessage((m) => m.type === 'ball' && m.seq === 4);

    const receivedSeqs = client.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(receivedSeqs).toEqual([1, 2, 3, 4]);
  });

  it('enforces live buffer overflow backpressure during replay', async () => {
    let releasePause: (() => void) | null = null;
    let notifyEnteredReplay: (() => void) | null = null;
    const enteredReplay = new Promise<void>((resolve) => {
      notifyEnteredReplay = resolve;
    });

    await startTestServer({
      maxLiveBufferSize: 2,
      onBeforeReplayQuery: async () => {
        notifyEnteredReplay?.();
        await new Promise<void>((resolve) => {
          releasePause = resolve;
        });
      },
    });

    const slowClient = connectWsClient(`${baseUrl}/ws?matchId=demo&since=0`);
    openClients.push(slowClient.ws);

    // Wait deterministically until client is registered in 'replaying' mode
    await enteredReplay;

    await sim.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
    await sim.stepMatch('demo', { battingRuns: 1, extraType: 'none' });
    await sim.stepMatch('demo', { battingRuns: 1, extraType: 'none' });

    const overflowClose = await slowClient.waitForClose();
    expect(overflowClose.code).toBe(1008);
    if (releasePause) (releasePause as () => void)();
  });

  it('cleans up dead clients on missed heartbeat', async () => {
    await startTestServer({
      heartbeatIntervalMs: 60,
    });

    const silentClient = connectWsClient(`${baseUrl}/ws?matchId=demo&since=0`, { autoPong: false });
    openClients.push(silentClient.ws);
    await silentClient.waitForMessage((m) => m.type === 'sync');

    const deadClose = await silentClient.waitForClose(2000);
    expect(deadClose.code).toBe(1006);
    expect(hub!.getMetrics().activeConnections).toBe(0);
  });

  it('sends close code 1001 to active clients on graceful server shutdown', async () => {
    await startTestServer();

    const activeClient = connectWsClient(`${baseUrl}/ws?matchId=demo&since=0`);
    openClients.push(activeClient.ws);
    await activeClient.waitForMessage((m) => m.type === 'sync');
    expect(hub!.getMetrics().activeConnections).toBe(1);

    const closePromise = activeClient.waitForClose();
    await hub!.close();
    const shutdownClose = await closePromise;
    expect(shutdownClose.code).toBe(1001);
    expect(shutdownClose.reason).toBe('Server shutting down');
    expect(hub!.getMetrics().activeConnections).toBe(0);
  });

  it('maintains snapshot consistency under concurrent writes, supports bounded history, and replays across innings/cycles', async () => {
    await startTestServer();

    // Bowl 10 wickets in Innings 1 (seq 1..10)
    for (let i = 0; i < 10; i++) {
      await sim.stepMatch('demo', {
        battingRuns: 0,
        extraType: 'none',
        wicket: { kind: 'bowled' },
      });
    }
    await sim.stepMatch('demo'); // innings_break -> innings 2

    // Bowl 10 wickets in Innings 2 (seq 11..20)
    for (let i = 0; i < 10; i++) {
      await sim.stepMatch('demo', {
        battingRuns: 0,
        extraType: 'none',
        wicket: { kind: 'bowled' },
      });
    }
    await sim.stepMatch('demo'); // completed -> cycle 2
    await sim.stepMatch('demo', { battingRuns: 4, extraType: 'none' }); // seq 21 in cycle 2

    // Reconnect from seq=8 across innings 1 -> innings 2 -> cycle 2
    const c = connectWsClient(`${baseUrl}/ws?matchId=demo&since=8`);
    openClients.push(c.ws);
    const syncMsg = await c.waitForMessage((m) => m.type === 'sync');
    expect(syncMsg.lastSeq).toBe(21);

    const seqs = c.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(seqs).toEqual(Array.from({ length: 13 }, (_, i) => i + 9)); // 9..21

    // Concurrent snapshot + stepMatch writes must remain internally consistent
    const [snap] = await Promise.all([
      getMatchSnapshot('demo'),
      sim.stepMatch('demo', { battingRuns: 2, extraType: 'none' }),
      sim.stepMatch('demo', { battingRuns: 1, extraType: 'none' }),
    ]);
    expect(snap.snapshotSeq).toBe(snap.match.lastSeq);
    const lastRecent = snap.recentBalls[snap.recentBalls.length - 1];
    expect(lastRecent?.seq).toBe(snap.snapshotSeq);

    // Bounded history endpoint respects beforeSeq, limit, and cycle filter
    const histRes = await request(httpBaseUrl).get(
      '/api/matches/demo/balls/history?beforeSeq=15&limit=4&cycle=1',
    );
    expect(histRes.status).toBe(200);
    expect(histRes.body.hasMore).toBe(true);
    expect(histRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([11, 12, 13, 14]);
  });
});
