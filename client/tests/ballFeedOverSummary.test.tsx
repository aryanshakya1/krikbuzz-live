import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BallFeedPanel } from '../src/components/commentary/BallFeedPanel';
import type { BallData, InningsAnalytics } from '../src/types/api';

function makeBall(seq: number, over: number, runs = 1): BallData {
  return {
    matchId: 'demo',
    cycle: 1,
    seq,
    innings: 1,
    over,
    deliveryNumber: ((seq - 1) % 6) + 1,
    batter: 'R. Sharma',
    bowler: 'M. Lomror',
    battingRuns: runs,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    isFreeHit: false,
    wicket: { isWicket: false, kind: null, playerOut: null },
    scoreSnapshot: {
      runs: seq,
      wickets: 0,
      legalBalls: seq,
      overs: `${over - 1}.${((seq - 1) % 6) + 1}`,
      runRate: 6,
      requiredRunRate: null,
      target: null,
    },
    createdAt: new Date().toISOString(),
  };
}

describe('BallFeedPanel over summary accuracy', () => {
  afterEach(() => {
    cleanup();
  });

  it('uses authoritative analytics for over summary when 18-ball window cuts through an over', () => {
    // 20 balls total -> visible window (18) shows seq 3..20, cutting Over 1 to only 4 balls (seq 3..6)
    const balls = Array.from({ length: 20 }, (_, i) => makeBall(i + 1, Math.floor(i / 6) + 1, 1));
    const analytics: { cycle: number; innings: InningsAnalytics[] } = {
      cycle: 1,
      innings: [
        {
          innings: 1,
          overs: [
            { over: 1, runs: 14, cumulativeRuns: 14, wickets: 1, legalBalls: 6, extras: 0, boundaries: 2 },
            { over: 2, runs: 6, cumulativeRuns: 20, wickets: 0, legalBalls: 6, extras: 0, boundaries: 0 },
            { over: 3, runs: 6, cumulativeRuns: 26, wickets: 0, legalBalls: 6, extras: 0, boundaries: 0 },
            { over: 4, runs: 2, cumulativeRuns: 28, wickets: 0, legalBalls: 2, extras: 0, boundaries: 0 },
          ],
          totalBoundaries: 2,
          totalFours: 2,
          totalSixes: 0,
          dotBalls: 0,
          legalBalls: 20,
          dotBallPercentage: 0,
          extras: 0,
          wickets: 1,
        },
      ],
    };

    render(<BallFeedPanel matchId="demo" balls={balls} analytics={analytics} />);

    // Over 1 only has 4 visible deliveries in the 18-ball window, yet must show full 14 runs · 1 wkt · End of Over
    expect(screen.getByText(/14 runs · 1 wkt · End of Over/)).toBeInTheDocument();
  });

  it('renders backend commentary text when present and displays transparent template attribution', () => {
    const ballWithCommentary: BallData = {
      ...makeBall(1, 1, 4),
      commentary: 'FOUR! R. Sharma hits a boundary off M. Lomror. Score 4/0 (0.1 ov).',
    };
    render(
      <BallFeedPanel
        matchId="demo"
        balls={[ballWithCommentary]}
        analytics={{ cycle: 1, innings: [] }}
      />,
    );
    expect(
      screen.getByText('FOUR! R. Sharma hits a boundary off M. Lomror. Score 4/0 (0.1 ov).'),
    ).toBeInTheDocument();
    expect(screen.getByText(/AI-authored templates populated with verified match data/i)).toBeInTheDocument();
  });
});
