import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App';

describe('App', () => {
  it('renders Krikbuzz Live navbar and live demo match scoreboard', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/matches/demo/balls')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              balls: [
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
            }),
        });
      }

      if (url.includes('/api/matches/demo')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              match: {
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
                inningsStats: [],
                recentBalls: [{ seq: 1, label: '4', isWicket: false, isBoundary: true }],
                updatedAt: new Date().toISOString(),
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
    expect(screen.getByText('Ball-by-Ball Feed')).toBeInTheDocument();

    vi.unstubAllGlobals();
  });
});
