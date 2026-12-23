import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MatchAnalyticsPanel } from '../src/components/analytics/MatchAnalyticsPanel';
import { MatchHeroCard } from '../src/components/scoreboard/MatchHeroCard';
import type { BallData, InningsAnalytics, MatchData } from '../src/types/api';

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
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    requiredRunRate: null,
    striker: 'R. Sharma',
    nonStriker: 'I. Kishan',
    currentBowler: 'M. Lomror',
    freeHit: false,
    target: null,
    status: 'live',
    result: null,
    lastSeq: 0,
    inningsStats: [],
    recentBalls: [],
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeBall(overrides: Partial<BallData> = {}): BallData {
  return {
    matchId: 'demo',
    cycle: 1,
    seq: 1,
    innings: 1,
    over: 1,
    deliveryNumber: 1,
    batter: 'R. Sharma',
    bowler: 'M. Lomror',
    battingRuns: 1,
    extras: 0,
    extraType: 'none',
    isLegal: true,
    isFreeHit: false,
    wicket: { isWicket: false, kind: null, playerOut: null },
    scoreSnapshot: {
      runs: 1,
      wickets: 0,
      legalBalls: 1,
      overs: '0.1',
      runRate: 6,
      requiredRunRate: null,
      target: null,
    },
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('MatchHeroCard innings-aware recent deliveries', () => {
  it('resets recent deliveries on innings transition even if match.recentBalls has Innings 1 balls', () => {
    const matchInn2Empty = makeMatch({
      currentInnings: 2,
      battingTeam: 'away',
      bowlingTeam: 'home',
      target: 150,
      recentBalls: [{ seq: 10, label: '6', isWicket: false, isBoundary: true }],
    });
    const ballsFromInn1 = [makeBall({ seq: 10, cycle: 1, innings: 1, battingRuns: 6 })];

    render(<MatchHeroCard match={matchInn2Empty} balls={ballsFromInn1} />);

    expect(screen.getByText('Waiting for first delivery in Innings 2...')).toBeInTheDocument();
    expect(screen.queryByText('6')).not.toBeInTheDocument();
  });

  it('filters recent deliveries to current cycle and current innings only', () => {
    const matchCycle2 = makeMatch({
      cycle: 2,
      currentInnings: 1,
      totalRuns: 4,
      legalBalls: 1,
      overs: '0.1',
    });
    const balls = [
      makeBall({ seq: 10, cycle: 1, innings: 2, battingRuns: 6 }),
      makeBall({ seq: 11, cycle: 2, innings: 1, battingRuns: 4 }),
    ];

    render(<MatchHeroCard match={matchCycle2} balls={balls} />);

    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.queryByText('6')).not.toBeInTheDocument();
  });
});

describe('MatchAnalyticsPanel edge cases', () => {
  it('renders empty state when innings has no overs', () => {
    const match = makeMatch();
    render(<MatchAnalyticsPanel match={match} analytics={{ cycle: 1, innings: [] }} />);
    expect(
      screen.getByText('Match analytics will appear once the first deliveries are recorded in this match.'),
    ).toBeInTheDocument();
  });

  it('handles zero total runs without NaN or Infinity', () => {
    const match = makeMatch({ totalRuns: 0, legalBalls: 2, overs: '0.2' });
    const analytics: { cycle: number; innings: InningsAnalytics[] } = {
      cycle: 1,
      innings: [
        {
          innings: 1,
          overs: [
            { over: 1, runs: 0, cumulativeRuns: 0, wickets: 0, legalBalls: 2, extras: 0, boundaries: 0 },
          ],
          totalBoundaries: 0,
          totalFours: 0,
          totalSixes: 0,
          dotBalls: 2,
          legalBalls: 2,
          dotBallPercentage: 100,
          extras: 0,
          wickets: 0,
        },
      ],
    };

    render(<MatchAnalyticsPanel match={match} analytics={analytics} />);
    expect(screen.getByText('0.0%')).toBeInTheDocument();
    expect(screen.getByText('0 of 0 runs (0x4 · 0x6)')).toBeInTheDocument();
  });

  it('computes boundary runs from batter boundaries (not extras) and distinguishes mid-over innings end', () => {
    // 1 over completed (6 legal balls) + 2 balls in Over 2, match ended mid-over (e.g. chase won).
    // Over 2 had a no-ball + 4 (total 5 runs, 4 boundary runs) -> 4 of 5 = 80.0%.
    const match = makeMatch({
      status: 'completed',
      totalRuns: 5,
      legalBalls: 8,
      overs: '1.2',
    });
    const analytics: { cycle: number; innings: InningsAnalytics[] } = {
      cycle: 1,
      innings: [
        {
          innings: 1,
          overs: [
            { over: 1, runs: 0, cumulativeRuns: 0, wickets: 0, legalBalls: 6, extras: 0, boundaries: 0 },
            { over: 2, runs: 5, cumulativeRuns: 5, wickets: 0, legalBalls: 2, extras: 1, boundaries: 1 },
          ],
          totalBoundaries: 1,
          totalFours: 1,
          totalSixes: 0,
          dotBalls: 7,
          legalBalls: 8,
          dotBallPercentage: 87.5,
          extras: 1,
          wickets: 0,
        },
      ],
    };

    render(<MatchAnalyticsPanel match={match} analytics={analytics} />);

    expect(screen.getByText('80.0%')).toBeInTheDocument();
    expect(screen.getByText('4 of 5 runs (1x4 · 0x6)')).toBeInTheDocument();
    expect(screen.getByText('5 runs')).toBeInTheDocument();
    expect(screen.getByText('Over 2 (Innings Ended)')).toBeInTheDocument();
    expect(screen.getByText('1 / 20')).toBeInTheDocument();
    expect(screen.getByText('Innings ended at 1.2 ov')).toBeInTheDocument();
  });
});
