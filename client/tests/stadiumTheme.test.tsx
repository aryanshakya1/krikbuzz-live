import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { PredictionPanel } from '../src/components/predictions/PredictionPanel';
import {
  MatchHeroCard,
  shouldAnimateLiveDelivery,
} from '../src/components/scoreboard/MatchHeroCard';
import { AuthProvider } from '../src/context/AuthContext';
import { THEME_STORAGE_KEY, THEMES } from '../src/context/ThemeContext';
import type { MatchData } from '../src/types/api';

function makeChaseMatch(overrides: Partial<MatchData> = {}): MatchData {
  return {
    matchId: 'demo',
    cycle: 1,
    format: 'T20',
    teams: {
      home: { name: 'Mumbai Mavericks', shortName: 'MUM', players: ['R. Sharma'] },
      away: { name: 'Bengaluru Blazers', shortName: 'BLR', players: ['V. Kohli'] },
    },
    currentInnings: 2,
    battingTeam: 'away',
    bowlingTeam: 'home',
    totalRuns: 120,
    wickets: 4,
    legalBalls: 90,
    overs: '15.0',
    runRate: 8.0,
    requiredRunRate: 8.2,
    striker: 'V. Kohli',
    nonStriker: 'M. Lomror',
    currentBowler: 'J. Bumrah',
    freeHit: false,
    target: 161,
    status: 'live',
    result: null,
    lastSeq: 90,
    inningsStats: [
      {
        innings: 1,
        battingTeam: 'home',
        bowlingTeam: 'away',
        runs: 160,
        wickets: 6,
        legalBalls: 120,
        batters: [],
        bowlers: [],
      },
      {
        innings: 2,
        battingTeam: 'away',
        bowlingTeam: 'home',
        runs: 120,
        wickets: 4,
        legalBalls: 90,
        batters: [],
        bowlers: [],
      },
    ],
    recentBalls: [],
    updatedAt: '2026-12-26T14:00:00.000Z',
    ...overrides,
  };
}

describe('Phase 5B.1 — Stadium Experience Theme System & UX Guards', () => {
  const originalWs = globalThis.WebSocket;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.dataset.theme = 'midnight';
    if (!document.querySelector('meta[name="theme-color"]')) {
      const meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      meta.setAttribute('content', '#090E17');
      document.head.appendChild(meta);
    }
  });

  afterEach(() => {
    cleanup();
    globalThis.WebSocket = originalWs;
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('persists selected theme across all four themes without reconnecting WebSocket', async () => {
    let wsConstructedCount = 0;
    class FakeWebSocket {
      static OPEN = 1;
      static CLOSED = 3;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor() {
        wsConstructedCount += 1;
      }
      close() {
        this.readyState = 3;
      }
      send() {}
    }
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes('/api/push/config')) {
        return new Response(JSON.stringify({ enabled: false, publicKey: null }), { status: 200 });
      }
      return new Response(JSON.stringify({ match: makeChaseMatch(), balls: [], snapshotSeq: 90, analytics: { cycle: 1, innings: [] } }), {
        status: 200,
      });
    }) as typeof fetch;

    render(<App />);

    // Open theme selector and switch across all 4 themes
    for (const target of [THEMES.ivory, THEMES.arena, THEMES.turf, THEMES.midnight]) {
      const trigger = await screen.findByRole('button', { name: /Change theme/i });
      fireEvent.click(trigger);
      const option = screen.getByRole('menuitemradio', { name: new RegExp(target.name, 'i') });
      fireEvent.click(option);

      expect(document.documentElement.dataset.theme).toBe(target.id);
      expect(document.documentElement.style.colorScheme).toBe(target.colorScheme);
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(target.id);
      expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
        target.themeColor,
      );
    }

    // Theme switching must never tear down or recreate the WebSocket connection
    expect(wsConstructedCount).toBeLessThanOrEqual(1);
  });

  it('theme-init.js applies saved theme synchronously and falls back to midnight for invalid values', () => {
    const scriptCode = fs.readFileSync(path.resolve(__dirname, '../public/theme-init.js'), 'utf8');

    const runWithSaved = (saved: string | null) => {
      const meta = { setAttribute: vi.fn() };
      const root = {
        dataset: {} as Record<string, string>,
        style: { colorScheme: '' },
        classList: { add: vi.fn(), remove: vi.fn() },
      };
      vm.runInNewContext(scriptCode, {
        window: { localStorage: { getItem: () => saved } },
        document: {
          documentElement: root,
          querySelector: () => meta,
        },
      });
      return { root, meta };
    };

    const ivory = runWithSaved('ivory');
    expect(ivory.root.dataset.theme).toBe('ivory');
    expect(ivory.root.style.colorScheme).toBe('light');
    expect(ivory.meta.setAttribute).toHaveBeenCalledWith('content', '#F5F6F8');

    const invalid = runWithSaved('unknown-theme');
    expect(invalid.root.dataset.theme).toBe('midnight');
    expect(invalid.root.style.colorScheme).toBe('dark');
  });

  it('never labels cached offline or reconnecting scores as LIVE and renders accurate chase progress meter', () => {
    const match = makeChaseMatch();

    const { rerender } = render(
      <MatchHeroCard match={match} connectionStatus="offline" isUsingCachedSnapshot />,
    );
    expect(screen.getByText('CACHED · OFFLINE')).toBeTruthy();
    expect(screen.queryByText('LIVE')).toBeNull();
    expect(screen.getByText(/BLR need 41 runs from 30 balls/i)).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: /Chase progress toward target/i })).toHaveAttribute(
      'aria-valuenow',
      '120',
    );
    expect(screen.getByText('8.00')).toBeTruthy();
    expect(screen.getByText('8.20')).toBeTruthy();

    rerender(<MatchHeroCard match={match} connectionStatus="reconnecting" />);
    expect(screen.getByText('RECONNECTING')).toBeTruthy();
    expect(screen.queryByText('LIVE')).toBeNull();

    // Tie at 0 balls remaining
    rerender(
      <MatchHeroCard
        match={makeChaseMatch({ totalRuns: 160, legalBalls: 120, overs: '20.0', requiredRunRate: null })}
        connectionStatus="live"
      />,
    );
    expect(screen.getByText(/Scores level — match tied/i)).toBeTruthy();
  });

  it('disables prediction submission while reconnecting or using cached snapshot', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AuthProvider>
            <PredictionPanel
              match={makeChaseMatch()}
              connectionStatus="reconnecting"
              isUsingCachedSnapshot={false}
            />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByText(/Predictions are paused while synchronizing live match state/i)).toBeTruthy();
  });

  it('only enables live delivery animations for strictly newer live sequence numbers', () => {
    expect(
      shouldAnimateLiveDelivery({
        previousSeq: null,
        incomingSeq: 10,
        connectionStatus: 'live',
        isUsingCachedSnapshot: false,
      }),
    ).toBe(false);
    expect(
      shouldAnimateLiveDelivery({
        previousSeq: 10,
        incomingSeq: 10,
        connectionStatus: 'live',
        isUsingCachedSnapshot: false,
      }),
    ).toBe(false);
    expect(
      shouldAnimateLiveDelivery({
        previousSeq: 10,
        incomingSeq: 11,
        connectionStatus: 'offline',
        isUsingCachedSnapshot: true,
      }),
    ).toBe(false);
    expect(
      shouldAnimateLiveDelivery({
        previousSeq: 10,
        incomingSeq: 11,
        connectionStatus: 'reconnecting',
        isUsingCachedSnapshot: false,
      }),
    ).toBe(false);
    expect(
      shouldAnimateLiveDelivery({
        previousSeq: 10,
        incomingSeq: 11,
        connectionStatus: 'live',
        isUsingCachedSnapshot: false,
      }),
    ).toBe(true);
  });
});
