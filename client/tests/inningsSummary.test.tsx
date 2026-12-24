import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InningsSummaryPanel } from '../src/components/summary/InningsSummaryPanel';
import { AuthProvider } from '../src/context/AuthContext';
import type { MatchData } from '../src/types/api';

function makeMatch(overrides: Partial<MatchData> = {}): MatchData {
  return {
    matchId: 'demo',
    cycle: 1,
    format: 'T20',
    teams: {
      home: { name: 'Mumbai Mavericks', shortName: 'MUM', players: ['R. Sharma'] },
      away: { name: 'Bengaluru Blazers', shortName: 'BLR', players: ['M. Lomror'] },
    },
    currentInnings: 2,
    battingTeam: 'away',
    bowlingTeam: 'home',
    totalRuns: 24,
    wickets: 1,
    legalBalls: 12,
    overs: '2.0',
    runRate: 12,
    requiredRunRate: 9.5,
    striker: 'V. Kohli',
    nonStriker: 'F. du Plessis',
    currentBowler: 'J. Bumrah',
    freeHit: false,
    target: 185,
    status: 'live',
    result: null,
    lastSeq: 132,
    inningsStats: [],
    recentBalls: [],
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function renderSummary(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    createElement(
      QueryClientProvider,
      { client: qc },
      createElement(MemoryRouter, null, createElement(AuthProvider, null, ui)),
    ),
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('InningsSummaryPanel (Phase 3F)', () => {
  it('shows in-progress empty state, loads deterministic summary for completed innings, and upgrades via Gemini', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');

    let genCount = 0;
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
      if (url.includes('/innings/1/summary/generate') && init?.method === 'POST') {
        genCount += 1;
        if (genCount === 1) {
          return Promise.resolve({
            ok: false,
            status: 429,
            json: () => Promise.resolve({ error: 'Summary generation rate limit exceeded.' }),
          });
        }
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              matchId: 'demo',
              cycle: 1,
              innings: 1,
              finalSeq: 120,
              team: 'Mumbai Mavericks',
              bowlingTeam: 'Bengaluru Blazers',
              score: { runs: 184, wickets: 6, overs: '20.0', runRate: 9.2 },
              target: null,
              result: null,
              highlights: [
                { id: 'top_batter', title: 'Leading Batter', text: 'R. Sharma scored 72.', source: 'Innings 1 Batting Scorecard' },
                { id: 'top_bowler', title: 'Leading Bowler', text: 'M. Siraj took 3/28.', source: 'Innings 1 Bowling Scorecard' },
                { id: 'final_total', title: 'Innings Total', text: 'Mumbai Mavericks posted 184/6.', source: 'Innings 1 Summary' },
              ],
              summaryMode: 'gemini_grounded',
              summaryStyle: 'balanced',
              cached: false,
            }),
        });
      }
      if (url.includes('/innings/1/summary')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              matchId: 'demo',
              cycle: 1,
              innings: 1,
              finalSeq: 120,
              team: 'Mumbai Mavericks',
              bowlingTeam: 'Bengaluru Blazers',
              score: { runs: 184, wickets: 6, overs: '20.0', runRate: 9.2 },
              target: null,
              result: null,
              highlights: [
                { id: 'final_total', title: 'Innings Total', text: 'Mumbai Mavericks posted 184/6.', source: 'Innings 1 Summary' },
                { id: 'top_batter', title: 'Leading Batter', text: 'R. Sharma scored 72.', source: 'Innings 1 Batting Scorecard' },
                { id: 'top_bowler', title: 'Leading Bowler', text: 'M. Siraj took 3/28.', source: 'Innings 1 Bowling Scorecard' },
              ],
              summaryMode: 'deterministic_fallback',
              summaryStyle: 'balanced',
              cached: false,
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    vi.stubGlobal('fetch', fetchMock);
    renderSummary(createElement(InningsSummaryPanel, { match: makeMatch() }));

    expect(await screen.findByText('Deterministic Summary')).toBeInTheDocument();
    expect(screen.getByText('R. Sharma scored 72.')).toBeInTheDocument();

    // Switching to Innings 2 shows in-progress empty state
    fireEvent.click(screen.getByRole('button', { name: 'Innings 2' }));
    expect(await screen.findByText(/Innings 2 is still in progress/i)).toBeInTheDocument();

    // Switch back to Innings 1 and trigger Generate AI Summary (1st attempt -> 429 error)
    fireEvent.click(screen.getByRole('button', { name: 'Innings 1' }));
    const genBtn = await screen.findByRole('button', { name: /Generate AI Summary/i });
    fireEvent.click(genBtn);
    expect(await screen.findByText(/Generating\.\.\./i)).toBeInTheDocument();
    expect(await screen.findByText(/Summary generation rate limit exceeded/i)).toBeInTheDocument();

    // 2nd attempt -> Gemini Grounded
    fireEvent.click(screen.getByRole('button', { name: /Generate AI Summary/i }));
    expect(await screen.findByText('Gemini Grounded')).toBeInTheDocument();
  });

  it('ignores stale pending generation response after match cycle transition', async () => {
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');

    let resolvePending!: (val: unknown) => void;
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
      if (url.includes('/innings/1/summary/generate') && init?.method === 'POST') {
        return new Promise((resolve) => {
          resolvePending = resolve;
        });
      }
      if (url.includes('/innings/1/summary')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              matchId: 'demo',
              cycle: 1,
              innings: 1,
              finalSeq: 120,
              team: 'Mumbai Mavericks',
              bowlingTeam: 'Bengaluru Blazers',
              score: { runs: 184, wickets: 6, overs: '20.0', runRate: 9.2 },
              target: null,
              result: null,
              highlights: [
                { id: 'final_total', title: 'Innings Total', text: 'Cycle 1 total.', source: 'Innings 1 Summary' },
                { id: 'top_batter', title: 'Leading Batter', text: 'Cycle 1 batter.', source: 'Innings 1 Batting Scorecard' },
                { id: 'top_bowler', title: 'Leading Bowler', text: 'Cycle 1 bowler.', source: 'Innings 1 Bowling Scorecard' },
              ],
              summaryMode: 'deterministic_fallback',
              summaryStyle: 'balanced',
              cached: false,
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    vi.stubGlobal('fetch', fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          MemoryRouter,
          null,
          createElement(AuthProvider, null, createElement(InningsSummaryPanel, { match: makeMatch({ cycle: 1 }) })),
        ),
      ),
    );

    const genBtn = await screen.findByRole('button', { name: /Generate AI Summary/i });
    fireEvent.click(genBtn);
    expect(await screen.findByText(/Generating\.\.\./i)).toBeInTheDocument();

    // Transition to Cycle 2 (Innings 1 in progress)
    view.rerender(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          MemoryRouter,
          null,
          createElement(
            AuthProvider,
            null,
            createElement(InningsSummaryPanel, { match: makeMatch({ cycle: 2, currentInnings: 1, status: 'live' }) }),
          ),
        ),
      ),
    );

    resolvePending({
      ok: true,
      json: () =>
        Promise.resolve({
          matchId: 'demo',
          cycle: 1,
          innings: 1,
          finalSeq: 120,
          team: 'Mumbai Mavericks',
          bowlingTeam: 'Bengaluru Blazers',
          score: { runs: 184, wickets: 6, overs: '20.0', runRate: 9.2 },
          target: null,
          result: null,
          highlights: [
            { id: 'final_total', title: 'Innings Total', text: 'Stale Cycle 1 Gemini', source: 'S1' },
            { id: 'top_batter', title: 'Leading Batter', text: 'Stale 2', source: 'S2' },
            { id: 'top_bowler', title: 'Leading Bowler', text: 'Stale 3', source: 'S3' },
          ],
          summaryMode: 'gemini_grounded',
          summaryStyle: 'balanced',
          cached: false,
        }),
    });

    await waitFor(() => expect(screen.getByText(/Cycle #2/i)).toBeInTheDocument());
    expect(screen.queryByText('Stale Cycle 1 Gemini')).not.toBeInTheDocument();
  });

  it('shows login link instead of Generate AI Summary button for guest users', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/innings/1/summary')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              matchId: 'demo',
              cycle: 1,
              innings: 1,
              finalSeq: 120,
              team: 'Mumbai Mavericks',
              bowlingTeam: 'Bengaluru Blazers',
              score: { runs: 184, wickets: 6, overs: '20.0', runRate: 9.2 },
              target: null,
              result: null,
              highlights: [
                { id: 'final_total', title: 'Innings Total', text: '184/6.', source: 'Innings 1 Summary' },
                { id: 'top_batter', title: 'Leading Batter', text: 'R. Sharma 72.', source: 'Innings 1 Batting Scorecard' },
                { id: 'top_bowler', title: 'Leading Bowler', text: 'M. Siraj 3/28.', source: 'Innings 1 Bowling Scorecard' },
              ],
              summaryMode: 'deterministic_fallback',
              summaryStyle: 'balanced',
              cached: false,
            }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    vi.stubGlobal('fetch', fetchMock);
    renderSummary(createElement(InningsSummaryPanel, { match: makeMatch() }));

    expect(await screen.findByText('Deterministic Summary')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Login/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Generate AI Summary/i })).not.toBeInTheDocument();
  });
});
