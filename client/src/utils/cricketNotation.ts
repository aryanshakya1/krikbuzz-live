import type { BallData } from '../types/api';

/**
 * Formats a persisted Ball record into conventional cricket over notation (e.g., "5.2", "4.6").
 * Internal `ball.over` is 1-based (1..20), while conventional cricket notation prefixes
 * completed overs (`ball.over - 1`) followed by the ball-in-over (1..6 for legal deliveries,
 * or current legalBalls % 6 for wides/no-balls).
 */
export function formatCricketBallNotation(
  ball: Pick<BallData, 'over' | 'isLegal' | 'scoreSnapshot'>,
): string {
  const completedOversPrefix = Math.max(0, ball.over - 1);
  if (ball.isLegal) {
    const ballInOver = ((Math.max(1, ball.scoreSnapshot.legalBalls) - 1) % 6) + 1;
    return `${completedOversPrefix}.${ballInOver}`;
  }
  const legalInOver = ball.scoreSnapshot.legalBalls % 6;
  return `${completedOversPrefix}.${legalInOver}`;
}

const DISMISSAL_LABELS: Record<string, string> = {
  run_out: 'Run out',
  lbw: 'LBW',
  bowled: 'Bowled',
  caught: 'Caught',
  stumped: 'Stumped',
  hit_wicket: 'Hit wicket',
  'not out': 'Not out',
};

/**
 * Converts backend dismissal enum strings (e.g. "run_out", "lbw") into human-readable
 * cricket broadcast labels without modifying backend values.
 */
export function formatDismissalLabel(dismissal: string | null | undefined, out = true): string {
  if (!out) return 'Not out';
  if (!dismissal) return 'Out';
  const normalized = dismissal.trim().toLowerCase();
  if (DISMISSAL_LABELS[normalized]) {
    return DISMISSAL_LABELS[normalized];
  }
  const spaced = dismissal.trim().replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Returns consistent semantic Tailwind classes for a delivery badge across all four themes:
 * - Wicket: rose/danger
 * - Extra (Wd/Nb): amber/warning
 * - Six: secondary/gold accent
 * - Four: primary boundary accent
 * - Dot (0): neutral muted
 * - 1/2/3 runs: standard surface
 */
export function getDeliveryBadgeClasses(params: {
  isWicket: boolean;
  isExtra: boolean;
  battingRuns: number;
}): string {
  if (params.isWicket) {
    return 'bg-kb-danger-soft text-kb-danger border-kb-danger/45 font-bold';
  }
  if (params.isExtra) {
    return 'bg-kb-warning-soft text-kb-warning border-kb-warning/40 font-semibold';
  }
  if (params.battingRuns === 6) {
    return 'bg-kb-secondary-soft text-kb-secondary border-kb-secondary/45 font-extrabold';
  }
  if (params.battingRuns === 4) {
    return 'bg-kb-primary-soft text-kb-primary border-kb-primary/45 font-bold';
  }
  if (params.battingRuns === 0) {
    return 'bg-kb-elevated text-kb-muted border-kb-border font-medium';
  }
  return 'bg-kb-surface text-kb-text border-kb-strong font-semibold';
}
