import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LeaderboardPanel } from '../src/components/leaderboard/LeaderboardPanel';
import { PredictionPanel } from '../src/components/predictions/PredictionPanel';
import { AuthProvider } from '../src/context/AuthContext';
import type { MatchData } from '../src/types/api';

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
    totalRuns: 8,
    wickets: 0,
    legalBalls: 2,
    overs: '0.2',
    runRate: 24,
    requiredRunRate: null,
    striker: 'R. Sharma',
    nonStriker: 'I. Kishan',
    currentBowler: 'M. Lomror',
    freeHit: false,
    target: null,
    status: 'live',
    result: null,
    lastSeq: 2,
    inningsStats: [],
    recentBalls: [],
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function renderWithProviders(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(MemoryRouter, null, createElement(AuthProvider, null, ui)),
    ),
  );
}

describe('PredictionPanel and LeaderboardPanel', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('allows authenticated fan to select a bucket, submit prediction, and view submitted state', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'test-jwt');
    let submitted = false;

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/auth/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              user: { id: 'u1', name: 'Aarav', email: 'aarav@example.com', role: 'fan' },
            }),
        });
      }
      if (url.endsWith('/api/matches/demo/predictions') && init?.method === 'POST') {
        submitted = true;
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              prediction: {
                id: 'p1',
                matchId: 'demo',
                cycle: 1,
                innings: 1,
                over: 2,
                bucket: '6-10',
                status: 'pending',
                actualRuns: null,
                actualBucket: null,
                points: 0,
                settledAt: null,
                createdAt: new Date().toISOString(),
              },
            }),
        });
      }
      if (url.endsWith('/api/matches/demo/predictions/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              cycle: 1,
              eligibleOver: 2,
              currentOver: 1,
              currentOverStarted: true,
              predictions: submitted
                ? [
                    {
                      id: 'p1',
                      matchId: 'demo',
                      cycle: 1,
                      innings: 1,
                      over: 2,
                      bucket: '6-10',
                      status: 'pending',
                      actualRuns: null,
                      actualBucket: null,
                      points: 0,
                      settledAt: null,
                      createdAt: new Date().toISOString(),
                    },
                  ]
                : [],
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<PredictionPanel match={makeMatch()} />);

    expect(await screen.findByText('Target: Innings 1 · Over 2')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /6–10/i }));
    fireEvent.click(screen.getByRole('button', { name: /Lock Prediction for Over 2/i }));

    expect(await screen.findByText(/Submitted for Inn 1 · Over 2/i)).toBeInTheDocument();
  });

  it('displays server error on rejected prediction and renders leaderboard with current fan highlighted', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'test-jwt');

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/auth/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              user: { id: 'u2', name: 'Diya', email: 'diya@example.com', role: 'fan' },
            }),
        });
      }
      if (url.endsWith('/api/matches/demo/predictions') && init?.method === 'POST') {
        return Promise.resolve({
          ok: false,
          status: 409,
          json: () => Promise.resolve({ error: 'Over 2 is already locked or completed' }),
        });
      }
      if (url.endsWith('/api/matches/demo/predictions/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              cycle: 1,
              eligibleOver: 2,
              currentOver: 1,
              currentOverStarted: true,
              predictions: [],
            }),
        });
      }
      if (url.endsWith('/api/matches/demo/leaderboard')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              matchId: 'demo',
              leaderboard: [
                {
                  rank: 1,
                  userId: 'u2',
                  name: 'Diya',
                  totalPoints: 20,
                  correctPredictions: 2,
                  adjacentPredictions: 0,
                  settledPredictions: 2,
                },
              ],
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(
      <>
        <PredictionPanel match={makeMatch()} />
        <LeaderboardPanel matchId="demo" />
      </>,
    );

    expect(await screen.findByText('Diya (You)')).toBeInTheDocument();
    expect(screen.getByText('20 pts')).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('radio', { name: /11\+/i }));
    fireEvent.click(screen.getByRole('button', { name: /Lock Prediction for Over 2/i }));

    expect(await screen.findByText('Over 2 is already locked or completed')).toBeInTheDocument();
  });

  it('resets selected bucket when eligible over changes', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'test-jwt');
    let currentEligibleOver = 2;

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/api/auth/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              user: { id: 'u1', name: 'Aarav', email: 'aarav@example.com', role: 'fan' },
            }),
        });
      }
      if (url.endsWith('/api/matches/demo/predictions/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              cycle: 1,
              eligibleOver: currentEligibleOver,
              currentOver: currentEligibleOver - 1,
              currentOverStarted: true,
              predictions: [],
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          MemoryRouter,
          null,
          createElement(AuthProvider, null, createElement(PredictionPanel, { match: makeMatch() })),
        ),
      ),
    );

    expect(await screen.findByText('Target: Innings 1 · Over 2')).toBeInTheDocument();
    const radio = screen.getByRole('radio', { name: /6–10/i });
    fireEvent.click(radio);
    expect(radio).toHaveAttribute('aria-checked', 'true');

    // Simulate over advancing to Over 3
    currentEligibleOver = 3;
    await queryClient.invalidateQueries({ queryKey: ['my-predictions', 'demo'] });
    rerender(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          MemoryRouter,
          null,
          createElement(
            AuthProvider,
            null,
            createElement(PredictionPanel, { match: makeMatch({ legalBalls: 8, overs: '1.2' }) }),
          ),
        ),
      ),
    );

    expect(await screen.findByText('Target: Innings 1 · Over 3')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /6–10/i })).toHaveAttribute('aria-checked', 'false');
  });

  it('displays and submits upcoming Innings 2 Over 1 during innings_break and Cycle 2 Over 1 during completed', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'test-jwt');
    let phase: 'innings_break' | 'completed' = 'innings_break';
    const submittedPayloads: Array<{ innings: number; over: number; bucket: string }> = [];

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/api/auth/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              user: { id: 'u1', name: 'Aarav', email: 'aarav@example.com', role: 'fan' },
            }),
        });
      }
      if (url.endsWith('/api/matches/demo/predictions') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { innings: number; over: number; bucket: string };
        submittedPayloads.push(body);
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              prediction: {
                id: 'p-next',
                matchId: 'demo',
                cycle: phase === 'completed' ? 2 : 1,
                innings: body.innings,
                over: body.over,
                bucket: body.bucket,
                status: 'pending',
                actualRuns: null,
                actualBucket: null,
                points: 0,
                settledAt: null,
                createdAt: new Date().toISOString(),
              },
            }),
        });
      }
      if (url.endsWith('/api/matches/demo/predictions/me')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              cycle: 1,
              eligibleCycle: phase === 'completed' ? 2 : 1,
              eligibleInnings: phase === 'completed' ? 1 : 2,
              eligibleOver: 1,
              currentOver: 20,
              currentOverStarted: true,
              predictions: [],
            }),
        });
      }
      return Promise.reject(new Error(`Unhandled URL: ${url}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          MemoryRouter,
          null,
          createElement(
            AuthProvider,
            null,
            createElement(PredictionPanel, { match: makeMatch({ status: 'innings_break', currentInnings: 1 }) }),
          ),
        ),
      ),
    );

    expect(await screen.findByText('Upcoming Innings 2 · Over 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /6–10/i }));
    fireEvent.click(screen.getByRole('button', { name: /Lock Prediction for Over 1/i }));
    await vi.waitFor(() => {
      expect(submittedPayloads).toEqual([{ innings: 2, over: 1, bucket: '6-10' }]);
    });

    phase = 'completed';
    await queryClient.invalidateQueries({ queryKey: ['my-predictions', 'demo'] });
    rerender(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          MemoryRouter,
          null,
          createElement(
            AuthProvider,
            null,
            createElement(PredictionPanel, { match: makeMatch({ status: 'completed', currentInnings: 2 }) }),
          ),
        ),
      ),
    );

    expect(await screen.findByText('Upcoming Cycle 2 · Innings 1 · Over 1')).toBeInTheDocument();
  });
});
