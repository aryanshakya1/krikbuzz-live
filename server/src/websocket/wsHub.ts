import type http from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { env } from '../config/env.js';
import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { formatMatchResponse, serializeBall, type FormattedMatch } from '../services/matchSerializer.js';
import { chatService, type ChatBroadcastEvent } from '../services/chat/chatService.js';
import {
  matchSimulator,
  type CommittedBallEvent,
  type LeaderboardUpdateEvent,
  type MatchSimulator,
} from '../simulator/matchSimulator.js';
import { logger } from '../utils/logger.js';

const DEFAULT_HEARTBEAT_MS = 30_000;
const DEFAULT_MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB backpressure limit
const DEFAULT_MAX_LIVE_BUFFER = 500;
const MAX_INBOUND_PAYLOAD_BYTES = 16 * 1024;

interface BufferedEvent {
  seq: number;
  payload: string;
}

interface ClientSubscription {
  ws: WebSocket;
  matchId: string;
  mode: 'replaying' | 'live';
  lastSentSeq: number;
  liveBuffer: BufferedEvent[];
  isAlive: boolean;
}

export interface WebSocketMetrics {
  activeConnections: number;
  subscriptionsByMatch: Record<string, number>;
  broadcastCount: number;
  replayCount: number;
  errorCount: number;
}

export interface WebSocketHubOptions {
  simulator?: MatchSimulator;
  heartbeatIntervalMs?: number;
  maxBufferedBytes?: number;
  maxLiveBufferSize?: number;
  /**
   * Optional hook for deterministic concurrency tests to inject a committed ball
   * right after capturing the high-water mark and before reading historical rows.
   */
  onBeforeReplayQuery?: (matchId: string, highWaterSeq: number) => Promise<void>;
}

function isOriginAllowed(originHeader: string | undefined): boolean {
  if (!originHeader) {
    // Non-browser WS clients (load tests, CLI, server-to-server) omit Origin.
    return true;
  }

  const allowed = env.CLIENT_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (allowed.includes('*') || allowed.includes(originHeader)) {
    return true;
  }

  if (env.NODE_ENV !== 'production') {
    try {
      const parsed = new URL(originHeader);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

function parseSinceParam(rawSince: string | null): number | null {
  if (rawSince === null || rawSince === '') {
    return 0;
  }
  if (!/^\d+$/.test(rawSince)) {
    return null;
  }
  const parsed = Number(rawSince);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
}

export class WebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly clients = new Set<ClientSubscription>();
  private readonly subscribersByMatch = new Map<string, Set<ClientSubscription>>();
  private readonly simulator: MatchSimulator;
  private readonly heartbeatIntervalMs: number;
  private readonly maxBufferedBytes: number;
  private readonly maxLiveBufferSize: number;
  private readonly onBeforeReplayQuery?: (matchId: string, highWaterSeq: number) => Promise<void>;

  private heartbeatTimer: NodeJS.Timeout | null = null;
  private unsubscribeBall: (() => void) | null = null;
  private unsubscribePhase: (() => void) | null = null;
  private unsubscribeLeaderboard: (() => void) | null = null;
  private unsubscribeChat: (() => void) | null = null;
  private httpServer: http.Server | null = null;
  private upgradeHandler: ((req: http.IncomingMessage, socket: Duplex, head: Buffer) => void) | null =
    null;

  private broadcastCount = 0;
  private replayCount = 0;
  private errorCount = 0;

  constructor(options?: WebSocketHubOptions) {
    this.simulator = options?.simulator ?? matchSimulator;
    this.heartbeatIntervalMs = options?.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS;
    this.maxBufferedBytes = options?.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
    this.maxLiveBufferSize = options?.maxLiveBufferSize ?? DEFAULT_MAX_LIVE_BUFFER;
    this.onBeforeReplayQuery = options?.onBeforeReplayQuery;

    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_INBOUND_PAYLOAD_BYTES,
    });
  }

  public attach(server: http.Server): void {
    this.httpServer = server;
    this.unsubscribeBall = this.simulator.onBallCommitted((event) => {
      this.handleCommittedBall(event);
    });
    this.unsubscribePhase = this.simulator.onPhaseChanged((match) => {
      this.handlePhaseChanged(match);
    });
    this.unsubscribeLeaderboard = this.simulator.onLeaderboardUpdated((event) => {
      this.handleLeaderboardUpdated(event);
    });
    this.unsubscribeChat = chatService.onChatMessageCommitted((event) => {
      this.handleChatBroadcast(event);
    });

    this.upgradeHandler = (req, socket, head) => {
      this.handleUpgrade(req, socket, head);
    };
    server.on('upgrade', this.upgradeHandler);

    if (this.heartbeatIntervalMs > 0) {
      this.heartbeatTimer = setInterval(() => {
        this.runHeartbeat();
      }, this.heartbeatIntervalMs);
    }

    logger.info('WebSocket hub attached on /ws');
  }

  public getMetrics(): WebSocketMetrics {
    const subscriptionsByMatch: Record<string, number> = {};
    for (const [matchId, subs] of this.subscribersByMatch.entries()) {
      subscriptionsByMatch[matchId] = subs.size;
    }

    return {
      activeConnections: this.clients.size,
      subscriptionsByMatch,
      broadcastCount: this.broadcastCount,
      replayCount: this.replayCount,
      errorCount: this.errorCount,
    };
  }

  private handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer): void {
    let url: URL;
    try {
      url = new URL(req.url ?? '', 'http://localhost');
    } catch {
      this.errorCount += 1;
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    if (url.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    if (!isOriginAllowed(req.headers.origin)) {
      this.errorCount += 1;
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      void this.onConnection(ws, url);
    });
  }

  private async onConnection(ws: WebSocket, url: URL): Promise<void> {
    const matchId = url.searchParams.get('matchId')?.trim() ?? '';
    const since = parseSinceParam(url.searchParams.get('since'));

    if (!matchId) {
      this.errorCount += 1;
      ws.close(1008, 'Missing matchId query parameter');
      return;
    }

    if (since === null) {
      this.errorCount += 1;
      ws.close(1008, 'Invalid since query parameter');
      return;
    }

    let matchDoc;
    try {
      matchDoc = await Match.findOne({ matchId });
    } catch (error) {
      this.errorCount += 1;
      logger.error('WebSocket match lookup failed', {
        matchId,
        error: error instanceof Error ? error.message : String(error),
      });
      ws.close(1011, 'Internal server error');
      return;
    }

    if (!matchDoc) {
      this.errorCount += 1;
      ws.close(4004, `Match "${matchId}" not found`);
      return;
    }

    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }

    // Step 2: Register in replaying/buffering mode BEFORE capturing high-water sequence H.
    const client: ClientSubscription = {
      ws,
      matchId,
      mode: 'replaying',
      lastSentSeq: since,
      liveBuffer: [],
      isAlive: true,
    };

    this.registerClient(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', () => {
      // Day 2 subscriptions are server-to-client streams; ignore unexpected inbound frames safely.
    });

    ws.on('close', () => {
      this.unregisterClient(client);
    });

    ws.on('error', (err) => {
      this.errorCount += 1;
      logger.warn('WebSocket client error', { matchId, error: err.message });
      this.unregisterClient(client);
    });

    // Step 3: Capture committed high-water sequence H.
    const highWaterSeq = matchDoc.lastSeq;
    let replayedCount = 0;

    try {
      if (this.onBeforeReplayQuery) {
        await this.onBeforeReplayQuery(matchId, highWaterSeq);
      }

      // Step 4 & 5: Cursor-based ordered historical replay for since < seq <= H.
      if (highWaterSeq > since) {
        const cursor = Ball.find({
          matchId,
          seq: { $gt: since, $lte: highWaterSeq },
        })
          .sort({ seq: 1 })
          .lean()
          .cursor({ batchSize: 100 });

        for await (const ball of cursor) {
          if (ws.readyState !== WebSocket.OPEN) {
            return;
          }
          if (ws.bufferedAmount > this.maxBufferedBytes) {
            this.errorCount += 1;
            ws.close(1008, 'Slow consumer backpressure limit exceeded');
            return;
          }

          if (ball.seq > client.lastSentSeq) {
            const payload = JSON.stringify({
              type: 'ball',
              ...serializeBall(ball),
            });
            ws.send(payload);
            client.lastSentSeq = ball.seq;
            this.replayCount += 1;
            replayedCount += 1;
          }
        }
      }

      if (ws.readyState !== WebSocket.OPEN) {
        return;
      }

      // Step 7, 8 & 9: Synchronous buffer drain + optional authoritative match fetch + atomic live transition.
      const drainBuffer = (): boolean => {
        client.liveBuffer.sort((a, b) => a.seq - b.seq);
        for (const buffered of client.liveBuffer) {
          if (buffered.seq > client.lastSentSeq) {
            if (ws.bufferedAmount > this.maxBufferedBytes) {
              this.errorCount += 1;
              ws.close(1008, 'Slow consumer backpressure limit exceeded');
              return false;
            }
            ws.send(buffered.payload);
            client.lastSentSeq = buffered.seq;
            this.replayCount += 1;
            replayedCount += 1;
          }
        }
        client.liveBuffer = [];
        return true;
      };

      if (!drainBuffer()) {
        return;
      }

      let latestMatchDoc = null;
      if (replayedCount > 0) {
        latestMatchDoc = await Match.findOne({ matchId });
        if (ws.readyState !== WebSocket.OPEN) {
          return;
        }
        // Drain any events buffered while fetching latestMatchDoc before switching to live.
        if (!drainBuffer()) {
          return;
        }
      }

      client.mode = 'live';

      const syncPayload: {
        type: 'sync';
        matchId: string;
        lastSeq: number;
        replayedCount: number;
        match?: FormattedMatch;
      } = {
        type: 'sync',
        matchId,
        lastSeq: client.lastSentSeq,
        replayedCount,
      };
      if (latestMatchDoc && latestMatchDoc.lastSeq >= client.lastSentSeq) {
        syncPayload.match = formatMatchResponse(latestMatchDoc);
      }
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(syncPayload));
      }
    } catch (error) {
      this.errorCount += 1;
      logger.error('WebSocket replay failed', {
        matchId,
        since,
        error: error instanceof Error ? error.message : String(error),
      });
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, 'Replay synchronization failed');
      }
    }
  }

  private registerClient(client: ClientSubscription): void {
    this.clients.add(client);
    let subs = this.subscribersByMatch.get(client.matchId);
    if (!subs) {
      subs = new Set();
      this.subscribersByMatch.set(client.matchId, subs);
    }
    subs.add(client);
  }

  private unregisterClient(client: ClientSubscription): void {
    this.clients.delete(client);
    const subs = this.subscribersByMatch.get(client.matchId);
    if (subs) {
      subs.delete(client);
      if (subs.size === 0) {
        this.subscribersByMatch.delete(client.matchId);
      }
    }
    client.liveBuffer = [];
  }

  private handleCommittedBall(event: CommittedBallEvent): void {
    const subs = this.subscribersByMatch.get(event.matchId);
    if (!subs || subs.size === 0) {
      return;
    }

    // Serialize once per committed ball and reuse across all subscribers.
    const payload = JSON.stringify({
      type: 'ball',
      ...event,
    });

    for (const client of subs) {
      if (client.ws.readyState !== WebSocket.OPEN) {
        continue;
      }

      if (client.mode === 'replaying') {
        if (client.liveBuffer.length >= this.maxLiveBufferSize) {
          this.errorCount += 1;
          client.ws.close(1008, 'Live replay buffer overflow');
          continue;
        }
        client.liveBuffer.push({ seq: event.seq, payload });
        continue;
      }

      // Duplicate protection
      if (event.seq <= client.lastSentSeq) {
        continue;
      }

      // Strict gap detection: never silently skip a sequence.
      if (event.seq > client.lastSentSeq + 1) {
        this.errorCount += 1;
        logger.warn('Live sequence gap detected; closing client for replay recovery', {
          matchId: event.matchId,
          expectedSeq: client.lastSentSeq + 1,
          receivedSeq: event.seq,
        });
        client.ws.close(4009, 'Sequence gap detected');
        continue;
      }

      if (client.ws.bufferedAmount > this.maxBufferedBytes) {
        this.errorCount += 1;
        client.ws.close(1008, 'Slow consumer backpressure limit exceeded');
        continue;
      }

      client.ws.send(payload);
      client.lastSentSeq = event.seq;
      this.broadcastCount += 1;
    }
  }

  private handlePhaseChanged(match: FormattedMatch): void {
    const subs = this.subscribersByMatch.get(match.matchId);
    if (!subs || subs.size === 0) {
      return;
    }

    const payload = JSON.stringify({
      type: 'match_state',
      match,
    });

    for (const client of subs) {
      if (client.mode === 'live' && client.ws.readyState === WebSocket.OPEN) {
        if (client.ws.bufferedAmount <= this.maxBufferedBytes) {
          client.ws.send(payload);
        }
      }
    }
  }

  private handleLeaderboardUpdated(event: LeaderboardUpdateEvent): void {
    const subs = this.subscribersByMatch.get(event.matchId);
    if (!subs || subs.size === 0) {
      return;
    }

    const payload = JSON.stringify({
      type: 'leaderboard',
      matchId: event.matchId,
      leaderboard: event.leaderboard,
    });

    for (const client of subs) {
      if (client.mode === 'live' && client.ws.readyState === WebSocket.OPEN) {
        if (client.ws.bufferedAmount <= this.maxBufferedBytes) {
          client.ws.send(payload);
        }
      }
    }
  }

  private handleChatBroadcast(event: ChatBroadcastEvent): void {
    const subs = this.subscribersByMatch.get(event.matchId);
    if (!subs || subs.size === 0) {
      return;
    }

    const payload = JSON.stringify({
      type: 'chat',
      matchId: event.matchId,
      message: event.message,
    });

    for (const client of subs) {
      if (client.mode === 'live' && client.ws.readyState === WebSocket.OPEN) {
        if (client.ws.bufferedAmount <= this.maxBufferedBytes) {
          client.ws.send(payload);
        }
      }
    }
  }

  private runHeartbeat(): void {
    for (const client of this.clients) {
      if (!client.isAlive) {
        client.ws.terminate();
        this.unregisterClient(client);
        continue;
      }
      client.isAlive = false;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.ping();
      }
    }
  }

  public async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.unsubscribeBall) {
      this.unsubscribeBall();
      this.unsubscribeBall = null;
    }
    if (this.unsubscribePhase) {
      this.unsubscribePhase();
      this.unsubscribePhase = null;
    }
    if (this.unsubscribeLeaderboard) {
      this.unsubscribeLeaderboard();
      this.unsubscribeLeaderboard = null;
    }
    if (this.unsubscribeChat) {
      this.unsubscribeChat();
      this.unsubscribeChat = null;
    }
    if (this.httpServer && this.upgradeHandler) {
      this.httpServer.off('upgrade', this.upgradeHandler);
      this.upgradeHandler = null;
      this.httpServer = null;
    }

    for (const client of this.clients) {
      if (client.ws.readyState === WebSocket.OPEN || client.ws.readyState === WebSocket.CONNECTING) {
        client.ws.close(1001, 'Server shutting down');
      }
    }
    this.clients.clear();
    this.subscribersByMatch.clear();

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
    logger.info('WebSocket hub closed');
  }
}

export const wsHub = new WebSocketHub();
