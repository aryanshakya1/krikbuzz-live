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
