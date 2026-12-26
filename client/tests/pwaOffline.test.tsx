import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from '../src/components/Navbar';
import { AuthProvider } from '../src/context/AuthContext';
import { MatchStreamProvider } from '../src/context/MatchStreamContext';
import { MatchCentrePage } from '../src/pages/MatchCentrePage';
import {
  buildOfflineSnapshot,
  loadOfflineSnapshot,
  MAX_OFFLINE_MATCH_RECORDS,
  MAX_OFFLINE_RECENT_BALLS,
  saveOfflineSnapshot,
  validateOfflineSnapshot,
} from '../src/pwa/offlineSnapshotStore';
import type { BallData, MatchData } from '../src/types/api';

function makeMatch(overrides: Partial<MatchData> = {}): MatchData {
  return {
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
    totalRuns: 48,
    wickets: 1,
    legalBalls: 24,
    overs: '4.0',
    runRate: 12,
    requiredRunRate: null,
    striker: 'R. Sharma',
    nonStriker: 'I. Kishan',
    currentBowler: 'M. Lomror',
    freeHit: false,
    target: null,
    status: 'live',
    result: null,
    lastSeq: 24,
    inningsStats: [
      {
        innings: 1,
        battingTeam: 'home',
        bowlingTeam: 'away',
        runs: 48,
        wickets: 1,
        legalBalls: 24,
        batters: [
          { name: 'R. Sharma', runs: 30, balls: 14, fours: 4, sixes: 1, out: false, dismissal: null },
        ],
        bowlers: [
          { name: 'M. Lomror', legalBalls: 12, runsConceded: 20, wickets: 1, wides: 0, noBalls: 0 },
        ],
      },
    ],
    recentBalls: [{ seq: 24, label: '4', isWicket: false, isBoundary: true }],
    updatedAt: '2026-12-26T09:00:00.000Z',
    ...overrides,
  };
}

function makeBall(seq: number, cycle = 1, matchId = 'demo'): BallData {
  return {
    matchId,
    cycle,
    seq,
    innings: 1,
    over: Math.floor((seq - 1) / 6) + 1,
    deliveryNumber: ((seq - 1) % 6) + 1,
    batter: 'R. Sharma',
    bowler: 'M. Lomror',
    battingRuns: 1,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    isFreeHit: false,
    wicket: { isWicket: false, kind: null, playerOut: null },
    scoreSnapshot: {
      runs: 24 + seq,
      wickets: 1,
      legalBalls: seq,
      overs: `${Math.floor(seq / 6)}.${seq % 6}`,
      runRate: 10,
      requiredRunRate: null,
      target: null,
    },
    createdAt: '2026-12-26T09:00:00.000Z',
  };
}

function installInMemoryIndexedDb(initial?: Record<string, unknown>) {
  const storeMap = new Map<string, unknown>(Object.entries(initial ?? {}));

  const createRequest = <T,>(executor: () => T) => {
    const req: Record<string, unknown> = {
      result: undefined,
      error: null,
      onsuccess: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onupgradeneeded: null as (() => void) | null,
      onblocked: null as (() => void) | null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        (req.onsuccess as (() => void) | null)?.();
      } catch (err) {
        req.error = err;
        (req.onerror as (() => void) | null)?.();
      }
    });
    return req;
  };

  const mockFactory = {
    open: () => {
      const db = {
        objectStoreNames: { contains: () => true },
        createObjectStore: () => ({}),
        close: () => undefined,
        transaction: () => {
          const tx: Record<string, unknown> = {
            oncomplete: null as (() => void) | null,
            onerror: null as (() => void) | null,
            onabort: null as (() => void) | null,
            objectStore: () => ({
              get: (key: string) => createRequest(() => storeMap.get(key)),
              getAll: () => createRequest(() => Array.from(storeMap.values())),
              put: (val: { matchId: string }) => {
                storeMap.set(val.matchId, val);
                return createRequest(() => val.matchId);
              },
              delete: (key: string) => {
                storeMap.delete(key);
                return createRequest(() => undefined);
              },
            }),
          };
          queueMicrotask(() => {
            queueMicrotask(() => {
              (tx.oncomplete as (() => void) | null)?.();
            });
          });
          return tx;
        },
      };
      const openReq = createRequest(() => db);
      return openReq;
    },
  };

  vi.stubGlobal('indexedDB', mockFactory);
  return storeMap;
}

function loadSwShouldHandleFetch(): (request: unknown, origin: string) => boolean {
  const swPath = path.resolve(__dirname, '../public/sw.js');
  const raw = fs
    .readFileSync(swPath, 'utf8')
    .replace('__KRIKBUZZ_CACHE_VERSION__', 'testv1')
    .replace('__KRIKBUZZ_PRECACHE_URLS__', JSON.stringify(['/', '/index.html', '/assets/app.js']));
  const context: Record<string, unknown> = {
    self: {
      location: { origin: 'https://krikbuzz.example' },
      addEventListener: () => undefined,
      skipWaiting: () => undefined,
      clients: { claim: () => Promise.resolve() },
    },
    URL,
    Set,
    Response,
    caches: {},
  };
  vm.runInNewContext(`${raw}\nthis.__shouldHandleFetch = shouldHandleFetch;`, context);
  return context.__shouldHandleFetch as (request: unknown, origin: string) => boolean;
}

function renderWithAppProviders(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AuthProvider>
          <MatchStreamProvider matchId="demo">{ui}</MatchStreamProvider>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 4D — Offline PWA Scorecard', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('provides valid PWA manifest and original PNG icons (192x192, 512x512, maskable)', () => {
    const manifestPath = path.resolve(__dirname, '../public/manifest.webmanifest');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      name: string;
      short_name: string;
      description: string;
      start_url: string;
      scope: string;
      display: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };

    expect(manifest.name).toBe('Krikbuzz Live');
    expect(manifest.short_name).toBe('Krikbuzz');
    expect(manifest.description).toBe('Every ball. Every moment. Beyond the score.');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i) => i.sizes === '192x192')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);

    for (const icon of manifest.icons) {
      const iconPath = path.resolve(__dirname, '../public', icon.src.replace(/^\//, ''));
      expect(fs.existsSync(iconPath)).toBe(true);
      const header = fs.readFileSync(iconPath).subarray(0, 8);
      // PNG magic bytes
      expect(Array.from(header)).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    }
  });

  it('service worker fetch filter excludes APIs, WebSockets, mutations, auth requests, and cross-origin URLs', () => {
    const shouldHandleFetch = loadSwShouldHandleFetch();
    const origin = 'https://krikbuzz.example';
    const makeReq = (url: string, method = 'GET', headersObj: Record<string, string> = {}) => ({
      url,
      method,
      headers: {
        get: (k: string) => headersObj[k] ?? headersObj[k.toLowerCase()] ?? null,
        has: (k: string) => k in headersObj || k.toLowerCase() in headersObj,
      },
    });

    expect(shouldHandleFetch(makeReq(`${origin}/`), origin)).toBe(true);
    expect(shouldHandleFetch(makeReq(`${origin}/assets/app.js`), origin)).toBe(true);
    expect(shouldHandleFetch(makeReq(`${origin}/api/matches`), origin)).toBe(false);
    expect(shouldHandleFetch(makeReq(`${origin}/api/auth/me`, 'GET', { Authorization: 'Bearer x' }), origin)).toBe(false);
    expect(shouldHandleFetch(makeReq(`${origin}/ws?matchId=demo&since=0`), origin)).toBe(false);
    expect(shouldHandleFetch(makeReq(`${origin}/`, 'GET', { Upgrade: 'websocket' }), origin)).toBe(false);
    expect(shouldHandleFetch(makeReq(`${origin}/api/matches/demo/predictions`, 'POST'), origin)).toBe(false);
    expect(shouldHandleFetch(makeReq(`${origin}/sw.js`), origin)).toBe(false);
    expect(shouldHandleFetch(makeReq('https://evil.example/assets/app.js'), origin)).toBe(false);
  });

  it('validates, persists, bounds, and protects IndexedDB snapshots against stale overwrites and corruption', async () => {
    const storeMap = installInMemoryIndexedDb({
      corrupt_match: { schemaVersion: 99, matchId: 'corrupt_match' },
    });

    // Corrupt/incompatible schema record returns null and cleans up
    expect(await loadOfflineSnapshot('corrupt_match')).toBeNull();
    expect(storeMap.has('corrupt_match')).toBe(false);

    // Bounded recent balls and measured serialized byte size
    const manyBalls = Array.from({ length: 30 }, (_, idx) => makeBall(idx + 1));
    const snapNew = buildOfflineSnapshot({
      match: makeMatch({ lastSeq: 30 }),
      analytics: { cycle: 1, innings: [] },
      recentBalls: manyBalls,
      snapshotSeq: 30,
      syncedAt: '2026-12-26T09:05:00.000Z',
    });
    expect(snapNew.recentBalls).toHaveLength(MAX_OFFLINE_RECENT_BALLS);
    const byteSize = new TextEncoder().encode(JSON.stringify(snapNew)).length;
    expect(byteSize).toBeGreaterThan(500);
    expect(byteSize).toBeLessThan(64 * 1024);
    expect(validateOfflineSnapshot(snapNew)).not.toBeNull();

    // Save newer snapshot (seq 30)
    expect(await saveOfflineSnapshot(snapNew)).toBe(true);
    const loaded = await loadOfflineSnapshot('demo');
    expect(loaded?.snapshotSeq).toBe(30);

    // Older snapshot (seq 20) cannot overwrite newer (seq 30)
    const snapOlder = buildOfflineSnapshot({
      match: makeMatch({ lastSeq: 20, totalRuns: 10 }),
      analytics: { cycle: 1, innings: [] },
      recentBalls: [makeBall(20)],
      snapshotSeq: 20,
    });
    expect(await saveOfflineSnapshot(snapOlder)).toBe(false);
    expect((await loadOfflineSnapshot('demo'))?.snapshotSeq).toBe(30);

    // Cycle 2 snapshot replaces Cycle 1 snapshot
    const snapCycle2 = buildOfflineSnapshot({
      match: makeMatch({ cycle: 2, lastSeq: 31 }),
      analytics: { cycle: 2, innings: [] },
      recentBalls: [makeBall(31, 2)],
      snapshotSeq: 31,
    });
    expect(await saveOfflineSnapshot(snapCycle2)).toBe(true);
    expect((await loadOfflineSnapshot('demo'))?.cycle).toBe(2);

    // Bounded record count across matches (MAX_OFFLINE_MATCH_RECORDS = 3)
    for (const id of ['m2', 'm3', 'm4']) {
      await saveOfflineSnapshot(
        buildOfflineSnapshot({
          match: makeMatch({ matchId: id, cycle: 1, lastSeq: 5 }),
          analytics: { cycle: 1, innings: [] },
          recentBalls: [makeBall(5, 1, id)],
          snapshotSeq: 5,
          syncedAt: `2026-12-26T09:10:0${id.slice(1)}.000Z`,
        }),
      );
    }
    expect(storeMap.size).toBe(MAX_OFFLINE_MATCH_RECORDS);

    // Unavailable IndexedDB fails gracefully without throwing
    vi.stubGlobal('indexedDB', undefined);
    expect(await loadOfflineSnapshot('demo')).toBeNull();
    expect(await saveOfflineSnapshot(snapNew)).toBe(false);
  });

  it('renders cached scorecard offline with amber banner, timestamp, and disabled mutation controls', async () => {
    const cachedSnap = buildOfflineSnapshot({
      match: makeMatch({ totalRuns: 77, wickets: 2, overs: '6.0', lastSeq: 36 }),
      analytics: { cycle: 1, innings: [] },
      recentBalls: [makeBall(36)],
      snapshotSeq: 36,
      syncedAt: '2026-12-26T09:15:00.000Z',
    });
    installInMemoryIndexedDb({ demo: cachedSnap });
    vi.stubGlobal('navigator', { ...navigator, onLine: false });

    renderWithAppProviders(
      <>
        <Navbar />
        <MatchCentrePage />
      </>,
    );

    expect(
      await screen.findByText("You're offline — showing the last synchronized scorecard."),
    ).toBeInTheDocument();
    expect(screen.getByText(/Last synced:/i)).toBeInTheDocument();
    expect(screen.getByText(/77\/2/)).toBeInTheDocument();
    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(screen.getByText(/Predictions are unavailable while offline/i)).toBeInTheDocument();

    // Open Scorecard tab while offline
    fireEvent.click(screen.getByRole('tab', { name: /Scorecard/i }));
    expect(await screen.findByText('Mumbai Mavericks Innings')).toBeInTheDocument();
    expect(screen.getAllByText(/R\. Sharma/).length).toBeGreaterThanOrEqual(1);

    // Open Fan Chat and Ask AI tabs while offline -> mutation controls disabled
    fireEvent.click(screen.getByRole('tab', { name: /Fan Chat/i }));
    expect(await screen.findByText(/Fan chat submission is unavailable while offline/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Ask AI/i }));
    expect(
      await screen.findByText(/Ask the Match \(including voice submission\) is unavailable while offline/i),
    ).toBeInTheDocument();
  });

  it('renders honest empty state when offline without any cached snapshot', async () => {
    installInMemoryIndexedDb({});
    vi.stubGlobal('navigator', { ...navigator, onLine: false });

    renderWithAppProviders(<MatchCentrePage />);

    expect(
      await screen.findByText(
        'No offline scorecard is available yet. Connect to the internet once to synchronize match data.',
      ),
    ).toBeInTheDocument();
  });

  it('recovers from offline to online across cycle transition without duplicates and supports install prompt lifecycle', async () => {
    const cachedSnap = buildOfflineSnapshot({
      match: makeMatch({ cycle: 1, lastSeq: 24, totalRuns: 48 }),
      analytics: { cycle: 1, innings: [] },
      recentBalls: [makeBall(24, 1)],
      snapshotSeq: 24,
      syncedAt: '2026-12-26T09:00:00.000Z',
    });
    installInMemoryIndexedDb({ demo: cachedSnap });

    let isOnline = false;
    const onLineSpy = vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => isOnline);

    const freshServerMatch = makeMatch({ cycle: 2, lastSeq: 40, totalRuns: 12, overs: '1.0' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.endsWith('/api/matches/demo/snapshot')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                match: freshServerMatch,
                snapshotSeq: 40,
                recentBalls: [makeBall(40, 2)],
                analytics: { cycle: 2, innings: [] },
              }),
          });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      }),
    );

    const wsMessages: Array<(ev: { data: string }) => void> = [];
    class MockWs {
      public static OPEN = 1;
      public static CONNECTING = 0;
      public readyState = 1;
      public onopen: (() => void) | null = null;
      public onmessage: ((ev: { data: string }) => void) | null = null;
      public onerror: (() => void) | null = null;
      public onclose: (() => void) | null = null;
      constructor() {
        queueMicrotask(() => {
          this.onopen?.();
          if (this.onmessage) wsMessages.push(this.onmessage);
          this.onmessage?.({
            data: JSON.stringify({
              type: 'sync',
              matchId: 'demo',
              lastSeq: 40,
              replayedCount: 0,
              match: freshServerMatch,
            }),
          });
        });
      }
      close() {
        this.readyState = 3;
      }
    }
    vi.stubGlobal('WebSocket', MockWs);

    renderWithAppProviders(
      <>
        <Navbar />
        <MatchCentrePage />
      </>,
    );

    // Starts offline with cached Cycle 1 (48/1)
    expect(
      await screen.findByText("You're offline — showing the last synchronized scorecard."),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/48\/1/).length).toBeGreaterThanOrEqual(1);

    // Install prompt lifecycle: unsupported by default (no Install App button), then beforeinstallprompt
    expect(screen.queryByRole('button', { name: /Install Krikbuzz Live app/i })).not.toBeInTheDocument();
    const promptFn = vi.fn().mockResolvedValue(undefined);
    const installEvent = new Event('beforeinstallprompt') as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    };
    installEvent.prompt = promptFn;
    installEvent.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
    act(() => {
      window.dispatchEvent(installEvent);
    });
    const installBtn = await screen.findByRole('button', { name: /Install Krikbuzz Live app/i });
    fireEvent.click(installBtn);
    await waitFor(() => expect(promptFn).toHaveBeenCalledTimes(1));

    // Come back online -> recovers Cycle 2 snapshot (seq 40, 12/1) & ignores duplicate seq 40
    isOnline = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    expect((await screen.findAllByText(/12\/1/)).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Stream status: Live' })).toBeInTheDocument();

    // Duplicate ball seq 40 must be ignored cleanly
    act(() => {
      wsMessages[0]?.({
        data: JSON.stringify({ ...makeBall(40, 2), type: 'ball' }),
      });
    });
    expect(screen.getAllByText(/12\/1/).length).toBeGreaterThanOrEqual(1);
    onLineSpy.mockRestore();
  });

  it('enforces explicit public-field allowlist, supports forceReplace on DB reset, and measures representative snapshot sizes', async () => {
    installInMemoryIndexedDb({});

    const pollutedMatch = {
      ...makeMatch({ cycle: 5, lastSeq: 600 }),
      jwtToken: 'should-be-stripped',
      privatePredictions: [{ id: 'p1' }],
    } as unknown as MatchData;
    const pollutedBall = {
      ...makeBall(600, 5),
      secretField: 'must-not-persist',
    } as unknown as BallData;

    const cleanSnap = buildOfflineSnapshot({
      match: pollutedMatch,
      analytics: { cycle: 5, innings: [] },
      recentBalls: [pollutedBall],
      snapshotSeq: 600,
    });
    const cleanJson = JSON.stringify(cleanSnap);
    expect(cleanJson).not.toContain('should-be-stripped');
    expect(cleanJson).not.toContain('privatePredictions');
    expect(cleanJson).not.toContain('must-not-persist');

    expect(await saveOfflineSnapshot(cleanSnap)).toBe(true);

    // Server/DB reset to Cycle 1, Seq 4: forceReplace replaces older Cycle 5, Seq 600
    const resetSnap = buildOfflineSnapshot({
      match: makeMatch({ cycle: 1, lastSeq: 4, totalRuns: 8, overs: '0.4' }),
      analytics: { cycle: 1, innings: [] },
      recentBalls: [makeBall(4, 1)],
      snapshotSeq: 4,
    });
    expect(await saveOfflineSnapshot(resetSnap)).toBe(false);
    expect(await saveOfflineSnapshot(resetSnap, { forceReplace: true })).toBe(true);
    const loadedReset = await loadOfflineSnapshot('demo');
    expect(loadedReset?.cycle).toBe(1);
    expect(loadedReset?.snapshotSeq).toBe(4);

    // Measure representative early-innings, late-innings, and completed-match snapshot byte sizes
    const encoder = new TextEncoder();
    const makeBatters = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        name: `Batter ${i + 1}`,
        runs: 22 + i,
        balls: 15 + i,
        fours: 2,
        sixes: 1,
        out: i < count - 2,
        dismissal: i < count - 2 ? 'c Fielder b Bowler' : null,
      }));
    const makeBowlers = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        name: `Bowler ${i + 1}`,
        legalBalls: 24,
        runsConceded: 30 + i,
        wickets: 1,
        wides: 1,
        noBalls: 0,
      }));

    const earlySnap = buildOfflineSnapshot({
      match: makeMatch({
        legalBalls: 6,
        overs: '1.0',
        totalRuns: 9,
        wickets: 0,
        lastSeq: 6,
        inningsStats: [
          {
            innings: 1,
            battingTeam: 'home',
            bowlingTeam: 'away',
            runs: 9,
            wickets: 0,
            legalBalls: 6,
            batters: makeBatters(2),
            bowlers: makeBowlers(1),
          },
        ],
      }),
      analytics: { cycle: 1, innings: [] },
      recentBalls: Array.from({ length: 6 }, (_, i) => makeBall(i + 1)),
      snapshotSeq: 6,
    });

    const lateSnap = buildOfflineSnapshot({
      match: makeMatch({
        legalBalls: 108,
        overs: '18.0',
        totalRuns: 158,
        wickets: 5,
        lastSeq: 112,
        inningsStats: [
          {
            innings: 1,
            battingTeam: 'home',
            bowlingTeam: 'away',
            runs: 158,
            wickets: 5,
            legalBalls: 108,
            batters: makeBatters(7),
            bowlers: makeBowlers(5),
          },
        ],
      }),
      analytics: { cycle: 1, innings: [] },
      recentBalls: Array.from({ length: 20 }, (_, i) => makeBall(93 + i)),
      snapshotSeq: 112,
    });

    const completedSnap = buildOfflineSnapshot({
      match: makeMatch({
        currentInnings: 2,
        status: 'completed',
        result: 'Bengaluru Blazers won by 4 wickets',
        target: 185,
        legalBalls: 118,
        overs: '19.4',
        totalRuns: 186,
        wickets: 6,
        lastSeq: 245,
        inningsStats: [
          {
            innings: 1,
            battingTeam: 'home',
            bowlingTeam: 'away',
            runs: 184,
            wickets: 7,
            legalBalls: 120,
            batters: makeBatters(9),
            bowlers: makeBowlers(5),
          },
          {
            innings: 2,
            battingTeam: 'away',
            bowlingTeam: 'home',
            runs: 186,
            wickets: 6,
            legalBalls: 118,
            batters: makeBatters(8),
            bowlers: makeBowlers(5),
          },
        ],
      }),
      analytics: { cycle: 1, innings: [] },
      recentBalls: Array.from({ length: 20 }, (_, i) => makeBall(226 + i)),
      snapshotSeq: 245,
    });

    const sizes = {
      earlyBytes: encoder.encode(JSON.stringify(earlySnap)).length,
      lateBytes: encoder.encode(JSON.stringify(lateSnap)).length,
      completedBytes: encoder.encode(JSON.stringify(completedSnap)).length,
    };
    console.info('PWA_SNAPSHOT_SIZES', JSON.stringify(sizes));
    expect(sizes.earlyBytes).toBeGreaterThan(1000);
    expect(sizes.lateBytes).toBeGreaterThan(sizes.earlyBytes);
    expect(sizes.completedBytes).toBeGreaterThan(sizes.lateBytes);
    expect(sizes.completedBytes).toBeLessThan(32 * 1024);
  });
});
