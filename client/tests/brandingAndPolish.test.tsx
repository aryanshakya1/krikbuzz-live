import fs from 'node:fs';
import path from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { BrandLogo } from '../src/components/branding/BrandLogo';
import { TeamLogo } from '../src/components/branding/TeamLogo';
import { PredictionPanel } from '../src/components/predictions/PredictionPanel';
import { MatchHeroCard } from '../src/components/scoreboard/MatchHeroCard';
import { AuthProvider } from '../src/context/AuthContext';
import type { MatchData } from '../src/types/api';
import {
  formatDismissalLabel,
  getDeliveryBadgeClasses,
} from '../src/utils/cricketNotation';

function makeMatch(overrides: Partial<MatchData> = {}): MatchData {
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
    totalRuns: 132,
    wickets: 3,
    legalBalls: 96,
    overs: '16.0',
    runRate: 8.25,
    requiredRunRate: 7.25,
    striker: 'V. Kohli',
    nonStriker: 'M. Lomror',
    currentBowler: 'J. Bumrah',
    freeHit: false,
    target: 161,
    status: 'live',
    result: null,
    lastSeq: 96,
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
        runs: 132,
        wickets: 3,
        legalBalls: 96,
        batters: [],
        bowlers: [],
      },
    ],
    recentBalls: [],
    updatedAt: '2026-12-26T15:00:00.000Z',
    ...overrides,
  };
}

describe('Phase 5B.2 — Krikbuzz Branding, Crests & Polish', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps combined SVG branding assets well under 20 KB', () => {
    const publicDir = path.resolve(__dirname, '../public');
    const files = ['favicon.svg', 'teams/mum.svg', 'teams/blr.svg'];
    let totalBytes = 0;
    for (const rel of files) {
      const full = path.join(publicDir, rel);
      expect(fs.existsSync(full)).toBe(true);
      totalBytes += fs.statSync(full).size;
    }
    expect(totalBytes).toBeLessThan(20 * 1024);
  });

  it('renders BrandLogo decoratively across sizes', () => {
    const { container } = render(
      <div>
        <BrandLogo size="sm" />
        <BrandLogo size="md" />
        <BrandLogo size="lg" />
      </div>,
    );
    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(3);
    for (const svg of svgs) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('renders MUM and BLR team crests and falls back to monogram for unknown teams or load errors', () => {
    const { container, rerender } = render(<TeamLogo shortName="MUM" size="lg" isActive />);
    const img = container.querySelector('img');
    expect(img).toBeTruthy();
    expect(img?.getAttribute('src')).toBe('/teams/mum.svg');
    expect(img?.getAttribute('aria-hidden')).toBe('true');

    // Simulate failed asset load -> falls back to monogram badge
    fireEvent.error(img!);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('MUM')).toBeTruthy();

    rerender(<TeamLogo shortName="CHN" size="md" />);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('CHN')).toBeTruthy();
  });

  it('formats backend dismissal enums into human-readable broadcast labels', () => {
    expect(formatDismissalLabel('run_out', true)).toBe('Run out');
    expect(formatDismissalLabel('lbw', true)).toBe('LBW');
    expect(formatDismissalLabel('bowled', true)).toBe('Bowled');
    expect(formatDismissalLabel('caught', true)).toBe('Caught');
    expect(formatDismissalLabel('stumped', true)).toBe('Stumped');
    expect(formatDismissalLabel('hit_wicket', true)).toBe('Hit wicket');
    expect(formatDismissalLabel(null, false)).toBe('Not out');
  });

  it('returns distinct semantic delivery styles for dot, single, four, six, wicket, and extra', () => {
    const dot = getDeliveryBadgeClasses({ isWicket: false, isExtra: false, battingRuns: 0 });
    const single = getDeliveryBadgeClasses({ isWicket: false, isExtra: false, battingRuns: 1 });
    const four = getDeliveryBadgeClasses({ isWicket: false, isExtra: false, battingRuns: 4 });
    const six = getDeliveryBadgeClasses({ isWicket: false, isExtra: false, battingRuns: 6 });
    const wicket = getDeliveryBadgeClasses({ isWicket: true, isExtra: false, battingRuns: 0 });
    const extra = getDeliveryBadgeClasses({ isWicket: false, isExtra: true, battingRuns: 0 });

    expect(new Set([dot, single, four, six, wicket, extra]).size).toBe(6);
    expect(six).toContain('kb-secondary');
    expect(four).toContain('kb-primary');
    expect(wicket).toContain('kb-danger');
    expect(extra).toContain('kb-warning');
  });

  it('shows read-only bucket preview and scoring rules to guests without allowing submission', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AuthProvider>
            <PredictionPanel match={makeMatch()} connectionStatus="live" />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('Preview Run Ranges')).toBeTruthy();
    expect(screen.getByText('0–5')).toBeTruthy();
    expect(screen.getByText('6–10')).toBeTruthy();
    expect(screen.getByText('11+')).toBeTruthy();
    expect(screen.getByText(/\+10 exact/i)).toBeTruthy();
    expect(screen.getByText(/\+3 adjacent/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Login to Predict/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Lock Prediction/i })).toBeNull();
  });

  it('renders compact scoreboard with adjacent team crests and natural remaining-balls labels', () => {
    const { container, rerender } = render(
      <MatchHeroCard match={makeMatch()} connectionStatus="live" />,
    );
    const imgs = container.querySelectorAll('img');
    expect(imgs).toHaveLength(2);
    expect(screen.getByText('8.25')).toBeTruthy();
    expect(screen.getByText('7.25')).toBeTruthy();
    expect(screen.getByText('24')).toBeTruthy();
    expect(screen.getByText('balls left')).toBeTruthy();
    expect(screen.getByText('161')).toBeTruthy();

    rerender(
      <MatchHeroCard
        match={makeMatch({ legalBalls: 119, overs: '19.5' })}
        connectionStatus="live"
      />,
    );
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('ball left')).toBeTruthy();

    rerender(
      <MatchHeroCard
        match={makeMatch({ legalBalls: 120, overs: '20.0', requiredRunRate: null })}
        connectionStatus="live"
      />,
    );
    expect(screen.getByText('0')).toBeTruthy();
    expect(screen.getByText('balls left')).toBeTruthy();
  });
});
