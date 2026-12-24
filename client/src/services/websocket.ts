import type { WsServerMessage } from '../types/api';

const ENV_WS_URL = (import.meta.env.VITE_WS_URL ?? '').trim().replace(/\/$/, '');

export function buildWebSocketUrl(matchId: string, sinceSeq: number): string {
  const safeSince = Number.isSafeInteger(sinceSeq) && sinceSeq >= 0 ? sinceSeq : 0;
  const query = `matchId=${encodeURIComponent(matchId)}&since=${safeSince}`;

  if (ENV_WS_URL) {
    if (ENV_WS_URL.endsWith('/ws')) {
      return `${ENV_WS_URL}?${query}`;
    }
    return `${ENV_WS_URL}/ws?${query}`;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?${query}`;
}

export function parseWsMessage(raw: string): WsServerMessage | null {
  try {
    const data = JSON.parse(raw) as Partial<WsServerMessage>;
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') {
      return null;
    }
    if (data.type === 'ball' && typeof data.seq === 'number') {
      return data as WsServerMessage;
    }
    if (data.type === 'sync' && typeof data.lastSeq === 'number') {
      return data as WsServerMessage;
    }
    if (data.type === 'match_state' && data.match) {
      return data as WsServerMessage;
    }
    if (data.type === 'leaderboard' && Array.isArray(data.leaderboard)) {
      return data as WsServerMessage;
    }
    if (data.type === 'chat' && data.message && typeof data.message.id === 'string') {
      return data as WsServerMessage;
    }
    return null;
  } catch {
    return null;
  }
}

export function computeReconnectDelayMs(
  attempt: number,
  baseMs = 600,
  maxMs = 15000,
  jitterFactor = Math.random(),
): number {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt)));
  const jitter = exp * 0.25 * jitterFactor;
  return Math.round(exp + jitter);
}
