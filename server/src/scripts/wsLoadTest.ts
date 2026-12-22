import http from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { WebSocket } from 'ws';
import { createApp } from '../app.js';
import { MatchSimulator } from '../simulator/matchSimulator.js';
import { WebSocketHub } from '../websocket/wsHub.js';

interface ClientTracker {
  id: number;
  ws: WebSocket;
  lastSeq: number;
  receivedSeqs: number[];
  latenciesMs: number[];
  duplicates: number;
  outOfOrder: number;
  synced: boolean;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)] ?? 0;
}

async function connectClient(
  url: string,
  id: number,
  initialLastSeq = 0,
): Promise<ClientTracker> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const tracker: ClientTracker = {
      id,
      ws,
      lastSeq: initialLastSeq,
      receivedSeqs: [],
      latenciesMs: [],
      duplicates: 0,
      outOfOrder: 0,
      synced: false,
    };

    const timeout = setTimeout(() => {
      reject(new Error(`Client ${id} timed out waiting for sync`));
    }, 10000);

    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as {
        type: string;
        seq?: number;
        committedAt?: number;
        lastSeq?: number;
      };

      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        if (tracker.receivedSeqs.includes(msg.seq)) {
          tracker.duplicates += 1;
        }
        if (msg.seq <= tracker.lastSeq) {
          tracker.outOfOrder += 1;
        } else {
          tracker.lastSeq = msg.seq;
        }
        tracker.receivedSeqs.push(msg.seq);
        // Only record commit-to-receipt latency for live broadcasts (exclude historical replay).
        if (tracker.synced && typeof msg.committedAt === 'number') {
          tracker.latenciesMs.push(Math.max(0, Date.now() - msg.committedAt));
        }
      } else if (msg.type === 'sync') {
        tracker.synced = true;
        clearTimeout(timeout);
        resolve(tracker);
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

async function runLoadTest(): Promise<void> {
  const totalClients = Number(process.env.WS_LOAD_CLIENTS ?? '50');
  const reconnectSubsetCount = Math.min(10, Math.floor(totalClients / 5));
  const liveBatch1 = 10;
  const disconnectBatch = 5;
  const postReconnectBatch = 3;

  const mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await Promise.all(
    Object.values(mongoose.connection.models).map((model) => model.syncIndexes()),
  );

  const sim = new MatchSimulator({ rng: () => 0.45 });
  await sim.ensureMatchInitialized('demo');

  const app = createApp();
  const server = http.createServer(app);
  const hub = new WebSocketHub({ simulator: sim });
  hub.attach(server);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const wsBase = `ws://127.0.0.1:${port}/ws`;

  try {
    // 1. Connect all 50 clients
    const trackers = await Promise.all(
      Array.from({ length: totalClients }, (_, idx) =>
        connectClient(`${wsBase}?matchId=demo&since=0`, idx + 1, 0),
      ),
    );

    const committedSeqs: number[] = [];

    // 2. Step liveBatch1 committed deliveries
    for (let i = 0; i < liveBatch1; i++) {
      const res = await sim.stepMatch('demo');
      if (res.ball) committedSeqs.push(res.ball.seq);
      await new Promise((r) => setTimeout(r, 25));
    }
    await new Promise((r) => setTimeout(r, 150));

    // 3. Disconnect subset of clients
    const disconnectedTrackers = trackers.slice(0, reconnectSubsetCount);
    const steadyTrackers = trackers.slice(reconnectSubsetCount);

    await Promise.all(
      disconnectedTrackers.map(
        (t) =>
          new Promise<void>((resolve) => {
            t.ws.once('close', () => resolve());
            t.ws.close(1000, 'Simulated network drop');
          }),
      ),
    );

    // 4. Commit deliveries while subset is disconnected
    for (let i = 0; i < disconnectBatch; i++) {
      const res = await sim.stepMatch('demo');
      if (res.ball) committedSeqs.push(res.ball.seq);
      await new Promise((r) => setTimeout(r, 25));
    }

    // 5. Reconnect subset from lastSeq and verify ordered replay
    const reconnectedTrackers = await Promise.all(
      disconnectedTrackers.map(async (prev) => {
        const reconnected = await connectClient(
          `${wsBase}?matchId=demo&since=${prev.lastSeq}`,
          prev.id,
          prev.lastSeq,
        );
        // Merge history
        reconnected.receivedSeqs = [...prev.receivedSeqs, ...reconnected.receivedSeqs];
        reconnected.latenciesMs = [...prev.latenciesMs, ...reconnected.latenciesMs];
        reconnected.duplicates += prev.duplicates;
        reconnected.outOfOrder += prev.outOfOrder;
        return reconnected;
      }),
    );

    // 6. Commit post-reconnect deliveries
    for (let i = 0; i < postReconnectBatch; i++) {
      const res = await sim.stepMatch('demo');
      if (res.ball) committedSeqs.push(res.ball.seq);
      await new Promise((r) => setTimeout(r, 25));
    }
    await new Promise((r) => setTimeout(r, 150));

    const allTrackers = [...reconnectedTrackers, ...steadyTrackers];
    const totalDeliveries = committedSeqs.length;
    const expectedSeqs = committedSeqs;

    let totalReceived = 0;
    let totalMissing = 0;
    let totalDuplicates = 0;
    let totalOutOfOrder = 0;
    const allLatencies: number[] = [];

    for (const t of allTrackers) {
      totalReceived += t.receivedSeqs.length;
      totalDuplicates += t.duplicates;
      totalOutOfOrder += t.outOfOrder;
      allLatencies.push(...t.latenciesMs);

      const seqSet = new Set(t.receivedSeqs);
      for (const expected of expectedSeqs) {
        if (!seqSet.has(expected)) {
          totalMissing += 1;
        }
      }
    }

    allLatencies.sort((a, b) => a - b);
    const medianLatencyMs = percentile(allLatencies, 50);
    const p95LatencyMs = percentile(allLatencies, 95);
    const p99LatencyMs = percentile(allLatencies, 99);
    const maxLatencyMs = allLatencies[allLatencies.length - 1] ?? 0;

    const report = {
      environment: 'isolated-local-ephemeral',
      totalClients,
      connectedClients: trackers.length,
      deliveriesObserved: totalDeliveries,
      expectedEventCount: totalClients * totalDeliveries,
      receivedEventCount: totalReceived,
      missingEvents: totalMissing,
      duplicateEvents: totalDuplicates,
      outOfOrderEvents: totalOutOfOrder,
      reconnectedClients: reconnectedTrackers.length,
      reconnectionRecoveryPassed:
        reconnectedTrackers.every((t) => t.receivedSeqs.length === totalDeliveries) &&
        totalMissing === 0,
      latencyMs: {
        samples: allLatencies.length,
        median: medianLatencyMs,
        p95: p95LatencyMs,
        p99: p99LatencyMs,
        max: maxLatencyMs,
      },
    };

    console.log(JSON.stringify(report, null, 2));

    for (const t of allTrackers) {
      if (t.ws.readyState === WebSocket.OPEN) {
        t.ws.close(1000, 'Load test complete');
      }
    }

    if (
      totalMissing > 0 ||
      totalDuplicates > 0 ||
      totalOutOfOrder > 0 ||
      maxLatencyMs >= 1000
    ) {
      process.exitCode = 1;
    }
  } finally {
    await hub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
    await mongoServer.stop();
  }
}

runLoadTest().catch((err) => {
  console.error('WebSocket load test failed:', err);
  process.exit(1);
});
