import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';

class MockWebSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;
  static instances: MockWebSocket[] = [];

  public readyState = MockWebSocket.CONNECTING;
  public url: string;
  public onopen: (() => void) | null = null;
  public onmessage: ((ev: { data: string }) => void) | null = null;
  public onerror: (() => void) | null = null;
  public onclose: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = MockWebSocket.OPEN;
      this.onopen?.();
      this.onmessage?.({
        data: JSON.stringify({
          type: 'sync',
          matchId: 'demo',
          lastSeq: 1,
          replayedCount: 0,
        }),
      });
    });
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
  }
}

describe('App', () => {
  afterEach(() => {
    MockWebSocket.instances = [];
    vi.unstubAllGlobals();
  });

  it('renders Krikbuzz Live, bootstraps snapshot, connects WebSocket, and switches tabs', async () => {
    vi.stubGlobal('WebSocket', MockWebSocket);
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/matches/demo/snapshot')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              snapshotSeq: 1,
              match: {
                matchId: 'demo',
                cycle: 1,
                format: 'T20',
                teams: {
                  home: {
                    name: 'Mumbai Mavericks',
                    shortName: 'MUM',
                    players: ['R. Sharma', 'I. Kishan', 'S. Yadav'],
                  },
                  away: {
                    name: 'Bengaluru Blazers',
                    shortName: 'BLR',
                    players: ['V. Kohli', 'M. Lomror'],
                  },
                },
                currentInnings: 1,
                battingTeam: 'home',
                bowlingTeam: 'away',
                totalRuns: 4,
                wickets: 0,
                legalBalls: 1,
                overs: '0.1',
                runRate: 24,
                requiredRunRate: null,
                striker: 'R. Sharma',
                nonStriker: 'I. Kishan',
                currentBowler: 'M. Lomror',
                freeHit: false,
                target: null,
                status: 'live',
                result: null,
                lastSeq: 1,
                inningsStats: [
                  {
                    innings: 1,
                    battingTeam: 'home',
                    bowlingTeam: 'away',
                    runs: 4,
                    wickets: 0,
                    legalBalls: 1,
                    batters: [
                      { name: 'R. Sharma', runs: 4, balls: 1, fours: 1, sixes: 0, out: false, dismissal: null },
                      { name: 'I. Kishan', runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null },
                    ],
                    bowlers: [
                      { name: 'M. Lomror', legalBalls: 1, runsConceded: 4, wickets: 0, wides: 0, noBalls: 0 },
                    ],
                  },
                ],
                recentBalls: [{ seq: 1, label: '4', isWicket: false, isBoundary: true }],
                updatedAt: new Date().toISOString(),
              },
              recentBalls: [
                {
                  matchId: 'demo',
                  cycle: 1,
                  seq: 1,
                  innings: 1,
                  over: 1,
                  deliveryNumber: 1,
                  batter: 'R. Sharma',
                  bowler: 'M. Lomror',
                  battingRuns: 4,
                  extras: 0,
                  extraType: 'none',
                  isLegal: true,
                  isFreeHit: false,
                  wicket: { isWicket: false, kind: null, playerOut: null },
                  scoreSnapshot: {
                    runs: 4,
                    wickets: 0,
                    legalBalls: 1,
                    overs: '0.1',
                    runRate: 24,
                    requiredRunRate: null,
                    target: null,
                  },
                  createdAt: new Date().toISOString(),
                },
              ],
              analytics: {
                cycle: 1,
                innings: [
                  {
                    innings: 1,
                    overs: [
                      { over: 1, runs: 4, cumulativeRuns: 4, wickets: 0, legalBalls: 1, extras: 0, boundaries: 1 },
                    ],
                    totalBoundaries: 1,
                    totalFours: 1,
                    totalSixes: 0,
                    dotBalls: 0,
                    legalBalls: 1,
                    dotBallPercentage: 0,
                    extras: 0,
                    wickets: 0,
                  },
                ],
              },
            }),
        });
      }

      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: 'ok' }),
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(screen.getByText('Krikbuzz Live')).toBeInTheDocument();
    expect(await screen.findByText('MUM 4/0')).toBeInTheDocument();
    expect(screen.getByText('(0.1 ov)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stream status: Live' })).toBeInTheDocument();
    expect(screen.getByText(/Simulated T20 Match/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Innings over progress' })).toHaveAttribute(
      'aria-valuenow',
      '1',
    );
    expect(screen.getByText('At the Crease')).toBeInTheDocument();
    expect(screen.getByText('Ball-by-Ball Live Feed')).toBeInTheDocument();
    expect(screen.getByText('Over 1 · Innings 1')).toBeInTheDocument();

    // Switch to Scorecard tab and verify real scorecard data renders
    fireEvent.click(screen.getByRole('tab', { name: /Scorecard/i }));
    expect(screen.getByText('Mumbai Mavericks Innings')).toBeInTheDocument();
    expect(screen.getByText('Yet to bat:')).toBeInTheDocument();
  });
});
