import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  buildOfflineSnapshot,
  loadOfflineSnapshot,
  OfflineSnapshotWriter,
} from '../pwa/offlineSnapshotStore';
import { fetchMatchSnapshotWithSignal } from '../services/api';
import {
  buildWebSocketUrl,
  computeReconnectDelayMs,
  parseWsMessage,
} from '../services/websocket';
import {
  applyBallEvent,
  applyMatchStateEvent,
  applySnapshotToState,
  INITIAL_STREAM_STATE,
  type MatchStreamState,
} from '../utils/matchEventReducer';

export type ConnectionStatus =
  | 'connecting'
  | 'synchronizing'
  | 'live'
  | 'reconnecting'
  | 'offline';

export interface UseMatchStreamResult {
  streamState: MatchStreamState;
  connectionStatus: ConnectionStatus;
  error: string | null;
  lastSyncAt: string | null;
  lastSyncedIso: string | null;
  isUsingCachedSnapshot: boolean;
  lastLatencyMs: number | null;
  replayedCount: number;
  reconnectAttempt: number;
  reconnectNow: () => void;
}

export function useMatchStream(matchId = 'demo'): UseMatchStreamResult {
  const queryClient = useQueryClient();
  const [streamState, setStreamState] = useState<MatchStreamState>(INITIAL_STREAM_STATE);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connecting',
  );
  const [error, setError] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [lastSyncedIso, setLastSyncedIso] = useState<string | null>(null);
  const [isUsingCachedSnapshot, setIsUsingCachedSnapshot] = useState<boolean>(false);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [replayedCount, setReplayedCount] = useState<number>(0);
  const [reconnectAttempt, setReconnectAttempt] = useState<number>(0);

  const lastSeqRef = useRef<number>(0);
  const hasSnapshotRef = useRef<boolean>(false);
  const hasAuthoritativeSyncRef = useRef<boolean>(false);
  const snapshotWriterRef = useRef<OfflineSnapshotWriter | null>(null);
  if (!snapshotWriterRef.current) {
    snapshotWriterRef.current = new OfflineSnapshotWriter(1500);
  }
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const attemptRef = useRef<number>(0);
  // Monotonic generation ID invalidates any async snapshot or socket callback from prior mounts/effects.
  const generationRef = useRef<number>(0);
  const connectFnRef = useRef<((gen: number) => void) | null>(null);

  const persistStreamState = useCallback(
    (
      nextState: MatchStreamState,
      syncedIso: string,
      immediate = false,
      forceReplace = false,
    ) => {
      if (!nextState.match || nextState.gapDetected) return;
      const offlineSnapshot = buildOfflineSnapshot({
        match: nextState.match,
        analytics: nextState.analytics,
        recentBalls: nextState.balls,
        snapshotSeq: nextState.lastSeq,
        syncedAt: syncedIso,
      });
      snapshotWriterRef.current?.schedule(offlineSnapshot, immediate, forceReplace);
    },
    [],
  );

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const abortPendingBootstrap = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const closeActiveSocket = useCallback(() => {
    if (wsRef.current) {
      const socket = wsRef.current;
      wsRef.current = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close(1000, 'Client cleanup');
      }
    }
  }, []);

  const scheduleReconnect = useCallback(
    (gen: number) => {
      if (gen !== generationRef.current) {
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setConnectionStatus('offline');
        return;
      }

      clearReconnectTimer();
      const delay = computeReconnectDelayMs(attemptRef.current);
      attemptRef.current += 1;
      setReconnectAttempt(attemptRef.current);
      setConnectionStatus('reconnecting');

      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        if (gen === generationRef.current && connectFnRef.current) {
          connectFnRef.current(gen);
        }
      }, delay);
    },
    [clearReconnectTimer],
  );

  const openWebSocket = useCallback(
    (gen: number) => {
      if (gen !== generationRef.current) {
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setConnectionStatus('offline');
        return;
      }

      closeActiveSocket();
      setConnectionStatus(attemptRef.current > 0 ? 'reconnecting' : 'connecting');

      const url = buildWebSocketUrl(matchId, lastSeqRef.current);
      const socket = new WebSocket(url);
      wsRef.current = socket;

      socket.onopen = () => {
        if (gen !== generationRef.current || wsRef.current !== socket) {
          socket.close(1000, 'Stale connection');
          return;
        }
        setError(null);
        setConnectionStatus('synchronizing');
      };

      socket.onmessage = (event) => {
        if (gen !== generationRef.current || wsRef.current !== socket) {
          return;
        }
        const msg = parseWsMessage(String(event.data));
        if (!msg) {
          return;
        }

        if (msg.type === 'ball') {
          if (typeof msg.committedAt === 'number') {
            const measured = Math.max(0, Date.now() - msg.committedAt);
            setLastLatencyMs(measured);
          }

          setStreamState((prev) => {
            const next = applyBallEvent(prev, msg);
            lastSeqRef.current = next.lastSeq;
            if (next.gapDetected) {
              queueMicrotask(() => {
                if (gen === generationRef.current && wsRef.current === socket) {
                  socket.close(4009, 'Client gap recovery');
                }
              });
            } else {
              hasAuthoritativeSyncRef.current = true;
              const nowIso = new Date().toISOString();
              setLastSyncedIso(nowIso);
              setLastSyncAt(new Date(nowIso).toLocaleTimeString());
              setIsUsingCachedSnapshot(false);
              persistStreamState(next, nowIso, false);
            }
            return next;
          });

          // Refresh user's prediction eligibility when an over starts or finishes, or innings ends
          if (
            msg.deliveryNumber === 1 ||
            (msg.isLegal && msg.scoreSnapshot.legalBalls % 6 === 0) ||
            msg.match?.status !== 'live'
          ) {
            void queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] });
          }
        } else if (msg.type === 'sync') {
          const wasReconnect = attemptRef.current > 0;
          attemptRef.current = 0;
          hasAuthoritativeSyncRef.current = true;
          const nowIso = new Date().toISOString();
          setReconnectAttempt(0);
          setReplayedCount(msg.replayedCount);
          setLastSyncedIso(nowIso);
          setLastSyncAt(new Date(nowIso).toLocaleTimeString());
          setIsUsingCachedSnapshot(false);
          setConnectionStatus('live');

          if (wasReconnect || msg.replayedCount > 0) {
            void queryClient.invalidateQueries({ queryKey: ['leaderboard', matchId] });
            void queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] });
          }
          if (wasReconnect) {
            void queryClient.invalidateQueries({ queryKey: ['chat-history', matchId] });
          }

          if (msg.match) {
            setStreamState((prev) => {
              const next = applyMatchStateEvent(prev, msg.match!);
              lastSeqRef.current = next.lastSeq;
              persistStreamState(next, nowIso, true);
              return next;
            });
          } else {
            lastSeqRef.current = Math.max(lastSeqRef.current, msg.lastSeq);
          }
        } else if (msg.type === 'match_state') {
          hasAuthoritativeSyncRef.current = true;
          const nowIso = new Date().toISOString();
          setLastSyncedIso(nowIso);
          setLastSyncAt(new Date(nowIso).toLocaleTimeString());
          setIsUsingCachedSnapshot(false);
          setStreamState((prev) => {
            const next = applyMatchStateEvent(prev, msg.match);
            lastSeqRef.current = next.lastSeq;
            persistStreamState(next, nowIso, true);
            return next;
          });
          void queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] });
        } else if (msg.type === 'leaderboard') {
          void queryClient.cancelQueries({ queryKey: ['leaderboard', matchId] });
          queryClient.setQueryData(['leaderboard', matchId], {
            matchId: msg.matchId,
            leaderboard: msg.leaderboard,
          });
          void queryClient.invalidateQueries({ queryKey: ['my-predictions', matchId] });
        } else if (msg.type === 'chat') {
          queryClient.setQueryData<import('../types/api').ChatMessageData[]>(
            ['chat-live', matchId],
            (prev = []) => {
              if (prev.some((m) => m.id === msg.message.id)) {
                return prev;
              }
              const next = [...prev, msg.message];
              return next.length > 100 ? next.slice(next.length - 100) : next;
            },
          );
        }
      };

      socket.onerror = () => {
        if (gen === generationRef.current && wsRef.current === socket) {
          setError('WebSocket connection interrupted');
        }
      };

      socket.onclose = () => {
        if (gen !== generationRef.current || wsRef.current !== socket) {
          return;
        }
        wsRef.current = null;
        scheduleReconnect(gen);
      };
    },
    [closeActiveSocket, matchId, queryClient, scheduleReconnect],
  );

  const bootstrapAndConnect = useCallback(
    async (gen: number) => {
      if (gen !== generationRef.current) {
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setConnectionStatus('offline');
        return;
      }

      if (!hasAuthoritativeSyncRef.current) {
        if (!hasSnapshotRef.current) {
          setConnectionStatus('connecting');
        }
        abortPendingBootstrap();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        try {
          const snapshot = await fetchMatchSnapshotWithSignal(matchId, controller.signal);
          if (gen !== generationRef.current) {
            return;
          }
          abortControllerRef.current = null;
          hasSnapshotRef.current = true;
          hasAuthoritativeSyncRef.current = true;
          const nowIso = new Date().toISOString();
          setError(null);
          setIsUsingCachedSnapshot(false);
          setLastSyncedIso(nowIso);
          setLastSyncAt(new Date(nowIso).toLocaleTimeString());
          const applied = applySnapshotToState(snapshot);
          setStreamState(applied);
          lastSeqRef.current = snapshot.snapshotSeq;
          persistStreamState(applied, nowIso, true, true);
        } catch (err) {
          if (gen !== generationRef.current) {
            return;
          }
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          setError(err instanceof Error ? err.message : 'Unable to load match snapshot');
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setConnectionStatus('offline');
          } else {
            scheduleReconnect(gen);
          }
          return;
        }
      }

      openWebSocket(gen);
    },
    [abortPendingBootstrap, matchId, openWebSocket, persistStreamState, scheduleReconnect],
  );

  connectFnRef.current = (gen: number) => {
    void bootstrapAndConnect(gen);
  };

  const reconnectNow = useCallback(() => {
    const gen = ++generationRef.current;
    clearReconnectTimer();
    abortPendingBootstrap();
    closeActiveSocket();
    attemptRef.current = 0;
    setReconnectAttempt(0);
    void bootstrapAndConnect(gen);
  }, [abortPendingBootstrap, bootstrapAndConnect, clearReconnectTimer, closeActiveSocket]);

  useEffect(() => {
    const gen = ++generationRef.current;
    hasSnapshotRef.current = false;
    hasAuthoritativeSyncRef.current = false;
    lastSeqRef.current = 0;
    attemptRef.current = 0;
    setStreamState(INITIAL_STREAM_STATE);
    setReconnectAttempt(0);
    setIsUsingCachedSnapshot(false);
    setLastSyncedIso(null);

    void loadOfflineSnapshot(matchId).then((cached) => {
      if (gen !== generationRef.current || !cached || hasAuthoritativeSyncRef.current) {
        return;
      }
      hasSnapshotRef.current = true;
      lastSeqRef.current = cached.snapshotSeq;
      setLastSyncedIso(cached.syncedAt);
      setLastSyncAt(new Date(cached.syncedAt).toLocaleTimeString());
      setIsUsingCachedSnapshot(true);
      setStreamState((prev) => {
        if (prev.match && prev.lastSeq >= cached.snapshotSeq && prev.match.cycle >= cached.cycle) {
          return prev;
        }
        return applySnapshotToState({
          match: cached.match,
          snapshotSeq: cached.snapshotSeq,
          recentBalls: cached.recentBalls,
          analytics: cached.analytics,
        });
      });
    });

    void bootstrapAndConnect(gen);

    const handleOnline = () => {
      if (gen === generationRef.current) {
        reconnectNow();
      }
    };
    const handleOffline = () => {
      if (gen === generationRef.current) {
        clearReconnectTimer();
        abortPendingBootstrap();
        closeActiveSocket();
        setConnectionStatus('offline');
        void snapshotWriterRef.current?.flush();
      }
    };
    const handleVisibilityOrPageHide = () => {
      if (document.visibilityState === 'hidden') {
        void snapshotWriterRef.current?.flush();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('pagehide', handleVisibilityOrPageHide);
    document.addEventListener('visibilitychange', handleVisibilityOrPageHide);

    return () => {
      generationRef.current += 1;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('pagehide', handleVisibilityOrPageHide);
      document.removeEventListener('visibilitychange', handleVisibilityOrPageHide);
      clearReconnectTimer();
      abortPendingBootstrap();
      closeActiveSocket();
      void snapshotWriterRef.current?.flush();
      snapshotWriterRef.current?.dispose();
    };
  }, [
    abortPendingBootstrap,
    bootstrapAndConnect,
    clearReconnectTimer,
    closeActiveSocket,
    matchId,
    reconnectNow,
  ]);

  return {
    streamState,
    connectionStatus,
    error,
    lastSyncAt,
    lastSyncedIso,
    isUsingCachedSnapshot,
    lastLatencyMs,
    replayedCount,
    reconnectAttempt,
    reconnectNow,
  };
}
