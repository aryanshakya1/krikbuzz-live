import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, createElement, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMatchStream } from '../src/hooks/useMatchStream';
import {
  buildWebSocketUrl,
  computeReconnectDelayMs,
  parseWsMessage,
} from '../src/services/websocket';
import {
  applyBallEvent,
  applyMatchStateEvent,
  applySnapshotToState,
  INITIAL_STREAM_STATE,
} from '../src/utils/matchEventReducer';
import type { BallData, MatchData, MatchSnapshot } from '../src/types/api';

function makeBall(seq: number, runs = 1, cycle = 1): BallData {
  return {
    matchId: 'demo',
    cycle,
    seq,
    innings: 1,
    over: 1,
    deliveryNumber: seq,
    batter: 'R. Sharma',
    bowler: 'M. Lomror',
    battingRuns: runs,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    isFreeHit: false,
    wicket: { isWicket: false, kind: null, playerOut: null },
    scoreSnapshot: {
      runs: seq * runs,
      wickets: 0,
      legalBalls: seq,
      overs: `0.${seq}`,
      runRate: 6,
      requiredRunRate: null,
      target: null,
    },
    createdAt: new Date().toISOString(),
  };
}

function makeSnapshot(seq: number): MatchSnapshot {
  const match: MatchData = {
    matchId: 'demo',
    cycle: 1,
    format: 'T20',
    teams: {
      home: { name: 'Mumbai Mavericks', shortName: 'MUM', players: ['R. Sharma', 'I. Kishan'] },
      away: { name: 'Bengaluru Blazers', shortName: 'BLR', players: ['V. Kohli', 'M. Lomror'] },
    },
    currentInnings: 1,
    battingTeam: 'home',
    bowlingTeam: 'away',
    totalRuns: seq,
    wickets: 0,
    legalBalls: seq,
    overs: `0.${seq}`,
    runRate: 6,
    requiredRunRate: null,
    striker: 'R. Sharma',
    nonStriker: 'I. Kishan',
    currentBowler: 'M. Lomror',
    freeHit: false,
    target: null,
    status: 'live',
    result: null,
    lastSeq: seq,
    inningsStats: [],
    recentBalls: [],
    updatedAt: new Date().toISOString(),
  };
  return {
    match,
    snapshotSeq: seq,
    recentBalls: seq > 0 ? [makeBall(seq, 1)] : [],
    analytics: { cycle: 1, innings: [] },
  };
}

class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;
  static created: FakeSocket[] = [];

  public readyState = FakeSocket.CONNECTING;
  public url: string;
  public onopen: (() => void) | null = null;
  public onmessage: ((ev: { data: string }) => void) | null = null;
  public onerror: (() => void) | null = null;
  public onclose: (() => void) | null = null;
  public closeCalled = false;

  constructor(url: string) {
    this.url = url;
    FakeSocket.created.push(this);
  }

  emitOpen() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  emitMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  emitClose() {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }

  close() {
    this.closeCalled = true;
    this.readyState = FakeSocket.CLOSED;
  }
}

describe('WebSocket client utilities, reducer, and useMatchStream', () => {
  afterEach(() => {
    FakeSocket.created = [];
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('parses WS messages, builds URLs, and computes jittered exponential backoff', () => {
    expect(parseWsMessage('{"type":"ball","seq":5}')).toMatchObject({ type: 'ball', seq: 5 });
    expect(parseWsMessage('{"type":"sync","lastSeq":5}')).toMatchObject({ type: 'sync', lastSeq: 5 });
    expect(parseWsMessage('invalid-json')).toBeNull();
    expect(parseWsMessage('{"type":"unknown"}')).toBeNull();

    const url = buildWebSocketUrl('demo', 42);
    expect(url).toContain('/ws?matchId=demo&since=42');

    const d0 = computeReconnectDelayMs(0, 500, 10000, 0);
    const d2 = computeReconnectDelayMs(2, 500, 10000, 0);
    expect(d0).toBe(500);
    expect(d2).toBe(2000);
  });

  it('rejects duplicate balls, detects sequence gaps, and resets feed on new cycle', () => {
    let state = applySnapshotToState(makeSnapshot(1));
    expect(state.lastSeq).toBe(1);

    // Duplicate seq=1 is ignored
    state = applyBallEvent(state, makeBall(1, 4));
    expect(state.lastSeq).toBe(1);
    expect(state.balls).toHaveLength(1);

    // Ordered seq=2 is applied
    state = applyBallEvent(state, makeBall(2, 4));
    expect(state.lastSeq).toBe(2);
    expect(state.match?.totalRuns).toBe(8);
    expect(state.gapDetected).toBe(false);

    // Gap seq=4 triggers gapDetected without advancing lastSeq
    const gapped = applyBallEvent(state, makeBall(4, 1));
    expect(gapped.gapDetected).toBe(true);
    expect(gapped.lastSeq).toBe(2);

    // New cycle resets feed
    const cycle2 = applyBallEvent(state, makeBall(3, 6, 2));
    expect(cycle2.match?.cycle).toBe(2);
    expect(cycle2.balls).toHaveLength(1);
    expect(INITIAL_STREAM_STATE.lastSeq).toBe(0);
  });

  it('bootstraps snapshot, streams live balls, reconnects with since=lastSeq, and cleans up on unmount', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(makeSnapshot(1)),
      }),
    );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children);

    const { result, unmount } = renderHook(() => useMatchStream('demo'), { wrapper });

    // Flush snapshot fetch microtasks
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(FakeSocket.created).toHaveLength(1);
    expect(FakeSocket.created[0]!.url).toContain('since=1');

    act(() => {
      FakeSocket.created[0]!.emitOpen();
      FakeSocket.created[0]!.emitMessage({ type: 'sync', matchId: 'demo', lastSeq: 1, replayedCount: 0 });
    });
    expect(result.current.connectionStatus).toBe('live');

    // Receive live ball seq=2
    act(() => {
      FakeSocket.created[0]!.emitMessage({ type: 'ball', ...makeBall(2, 4) });
    });
    expect(result.current.streamState.lastSeq).toBe(2);
    expect(result.current.streamState.match?.totalRuns).toBe(8);

    // Simulate disconnect -> reconnecting -> timer fires -> reconnects with since=2
    act(() => {
      FakeSocket.created[0]!.emitClose();
    });
    expect(result.current.connectionStatus).toBe('reconnecting');

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(FakeSocket.created).toHaveLength(2);
    expect(FakeSocket.created[1]!.url).toContain('since=2');

    // Replay missed seq=3 and sync
    act(() => {
      FakeSocket.created[1]!.emitOpen();
      FakeSocket.created[1]!.emitMessage({ type: 'ball', ...makeBall(3, 6) });
      FakeSocket.created[1]!.emitMessage({ type: 'sync', matchId: 'demo', lastSeq: 3, replayedCount: 1 });
    });
    expect(result.current.connectionStatus).toBe('live');
    expect(result.current.streamState.lastSeq).toBe(3);

    // Unmount closes active socket cleanly
    unmount();
    expect(FakeSocket.created[1]!.closeCalled).toBe(true);
  });

  it('ignores stale match_state/sync payloads with older lastSeq and avoids duplicate WS in StrictMode', async () => {
    // 1. Stale match_state guard
    let state = applySnapshotToState(makeSnapshot(5));
    const staleMatch = makeSnapshot(3).match;
    state = applyMatchStateEvent(state, staleMatch);
    expect(state.lastSeq).toBe(5);
    expect(state.match?.lastSeq).toBe(5);

    // 2. React StrictMode double-mount with slow async fetch: only 1 active socket should remain open
    vi.stubGlobal('WebSocket', FakeSocket);
    let resolveFirstFetch: ((val: unknown) => void) | null = null;
    let callCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise((resolve) => {
            resolveFirstFetch = resolve;
          });
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(makeSnapshot(2)),
        });
      }),
    );

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(StrictMode, null, children),
      );

    const { unmount } = renderHook(() => useMatchStream('demo'), { wrapper });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Resolve the aborted/stale first-mount fetch after second mount is already active
    await act(async () => {
      resolveFirstFetch?.({
        ok: true,
        json: () => Promise.resolve(makeSnapshot(1)),
      });
      await Promise.resolve();
    });

    // Only the second mount's WebSocket should have been created!
    expect(FakeSocket.created).toHaveLength(1);
    expect(FakeSocket.created[0]!.url).toContain('since=2');

    unmount();
  });
});
