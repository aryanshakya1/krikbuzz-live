import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AskMatchPanel } from '../src/components/ai/AskMatchPanel';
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
    currentInnings: 1,
    battingTeam: 'home',
    bowlingTeam: 'away',
    totalRuns: 24,
    wickets: 1,
    legalBalls: 12,
    overs: '2.0',
    runRate: 12,
    requiredRunRate: null,
    striker: 'R. Sharma',
    nonStriker: 'I. Kishan',
    currentBowler: 'M. Lomror',
    freeHit: false,
    target: null,
    status: 'live',
    result: null,
    lastSeq: 12,
    inningsStats: [],
    recentBalls: [],
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function renderAsk(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    createElement(
      QueryClientProvider,
      { client: qc },
      createElement(MemoryRouter, null, createElement(AuthProvider, null, ui)),
    ),
  );
}

describe('AskMatchPanel (Phase 3E)', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('shows login prompt to guests and renders grounded answers, loading, and errors for authenticated users', async () => {
    renderAsk(<AskMatchPanel match={makeMatch()} />);
    expect(await screen.findByText(/Sign in to ask grounded questions/i)).toBeInTheDocument();

    cleanup();
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');

    let askCall = 0;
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
      if (url.endsWith('/api/matches/demo/ask') && init?.method === 'POST') {
        askCall += 1;
        if (askCall === 1) {
          return new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  ok: true,
                  json: () =>
                    Promise.resolve({
                      answer: 'Top scorer: R. Sharma with 18 runs.',
                      sources: ['Innings 1 Scorecard'],
                      asOfSeq: 12,
                      cycle: 1,
                      innings: 1,
                      asOfOvers: '2.0',
                      cached: false,
                      answerMode: 'gemini_grounded',
                    }),
                }),
              30,
            ),
          );
        }
        return Promise.resolve({
          ok: false,
          status: 429,
          json: () => Promise.resolve({ error: 'Ask the Match rate limit exceeded. Try again in 30s.' }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    vi.stubGlobal('fetch', fetchMock);
    renderAsk(<AskMatchPanel match={makeMatch()} />);

    const input = await screen.findByLabelText(/Ask a question about the match/i);
    const submitBtn = screen.getByRole('button', { name: /Ask question/i });

    fireEvent.change(input, { target: { value: 'Who has scored the most runs?' } });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/Thinking\.\.\./i)).toBeInTheDocument();
    expect(await screen.findByText('Top scorer: R. Sharma with 18 runs.')).toBeInTheDocument();
    expect(screen.getByText(/As of Inn 1 · 2\.0 ov \(seq #12\)/)).toBeInTheDocument();
    expect(screen.getByText('Gemini Grounded')).toBeInTheDocument();

    // Error state on 429
    const overBtn = screen.getByRole('button', { name: 'What happened in the last over?' });
    await waitFor(() => expect(overBtn).not.toBeDisabled());
    fireEvent.click(overBtn);
    expect(await screen.findByText(/Ask the Match rate limit exceeded/i)).toBeInTheDocument();
  });

  it('ignores stale pending responses when match cycle transitions mid-request', async () => {
    cleanup();
    localStorage.setItem('krikbuzz_auth_token', 'fan-jwt');

    let resolvePending!: (value: unknown) => void;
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
      if (url.endsWith('/api/matches/demo/ask') && init?.method === 'POST') {
        return new Promise((resolve) => {
          resolvePending = resolve;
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
          createElement(AuthProvider, null, createElement(AskMatchPanel, { match: makeMatch({ cycle: 1 }) })),
        ),
      ),
    );

    const input = await screen.findByLabelText(/Ask a question about the match/i);
    fireEvent.change(input, { target: { value: 'Who has scored the most runs?' } });
    fireEvent.click(screen.getByRole('button', { name: /Ask question/i }));
    expect(await screen.findByText(/Thinking\.\.\./i)).toBeInTheDocument();

    // Transition to Cycle 2 while request is still in-flight
    view.rerender(
      createElement(
        QueryClientProvider,
        { client: qc },
        createElement(
          MemoryRouter,
          null,
          createElement(AuthProvider, null, createElement(AskMatchPanel, { match: makeMatch({ cycle: 2 }) })),
        ),
      ),
    );

    // Resolve stale Cycle 1 response
    resolvePending({
      ok: true,
      json: () =>
        Promise.resolve({
          answer: 'Stale Cycle 1 Answer',
          sources: ['Match'],
          asOfSeq: 12,
          cycle: 1,
          innings: 1,
          asOfOvers: '2.0',
          cached: false,
          answerMode: 'gemini_grounded',
        }),
    });

    await waitFor(() => expect(screen.getByText(/Cycle #2/i)).toBeInTheDocument());
    expect(screen.queryByText('Stale Cycle 1 Answer')).not.toBeInTheDocument();
  });
});
