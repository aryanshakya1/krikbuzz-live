import type { CanonicalBall } from '../matchSerializer.js';
import type { CommentaryContext, MatchPhase, MilestoneKind } from './commentary.types.js';

const MAX_T20_LEGAL_BALLS = 120;

function getPhase(over: number): MatchPhase {
  if (over <= 6) return 'powerplay';
  if (over <= 15) return 'middle';
  return 'death';
}

function formatBallNotation(ball: Pick<CanonicalBall, 'over' | 'deliveryNumber'>): string {
  return `${Math.max(0, ball.over - 1)}.${ball.deliveryNumber}`;
}

function detectMilestone(
  ball: CanonicalBall,
  totalRunsAdded: number,
  overCompleted: boolean,
): MilestoneKind {
  const runs = ball.scoreSnapshot.runs;
  const wickets = ball.scoreSnapshot.wickets;
  const legalBalls = ball.scoreSnapshot.legalBalls;
  const target = ball.scoreSnapshot.target;
  const prevRuns = Math.max(0, runs - totalRunsAdded);

  if (ball.innings === 2 && target !== null) {
    if (runs >= target && prevRuns < target) {
      return 'chase_won';
    }
    if (wickets >= 10 || legalBalls >= MAX_T20_LEGAL_BALLS) {
      if (runs === target - 1) return 'chase_tied';
      if (runs < target - 1) return 'chase_short';
    }
  }

  if (ball.innings === 1 && (wickets >= 10 || legalBalls >= MAX_T20_LEGAL_BALLS)) {
    return 'innings1_end';
  }

  if (prevRuns < 200 && runs >= 200) return 'team_200';
  if (prevRuns < 150 && runs >= 150) return 'team_150';
  if (prevRuns < 100 && runs >= 100) return 'team_100';
  if (prevRuns < 50 && runs >= 50) return 'team_50';

  if (overCompleted) return 'over_complete';
  return null;
}

export function buildCommentaryContext(ball: CanonicalBall): CommentaryContext {
  const battingRuns = Math.max(0, ball.battingRuns);
  const extras = Math.max(0, ball.extras);
  const totalRunsAdded = battingRuns + extras;
  const scoreRuns = Math.max(0, ball.scoreSnapshot.runs);
  const scoreWickets = Math.max(0, ball.scoreSnapshot.wickets);
  const legalBalls = Math.max(0, ball.scoreSnapshot.legalBalls);
  const target = ball.scoreSnapshot.target;
  const overCompleted = ball.isLegal && legalBalls > 0 && legalBalls % 6 === 0;

  const runsRequired =
    ball.innings === 2 && target !== null ? Math.max(0, target - scoreRuns) : null;
  const ballsRemaining =
    ball.innings === 2 && target !== null ? Math.max(0, MAX_T20_LEGAL_BALLS - legalBalls) : null;

  return {
    matchId: ball.matchId,
    cycle: ball.cycle,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over,
    deliveryNumber: ball.deliveryNumber,
    notation: formatBallNotation(ball),
    batter: ball.batter || 'The batter',
    bowler: ball.bowler || 'The bowler',
    battingRuns,
    extras,
    extraType: ball.extraType,
    totalRunsAdded,
    isLegal: ball.isLegal,
    isFreeHit: ball.isFreeHit,
    isWicket: ball.wicket.isWicket,
    wicketKind: ball.wicket.kind,
    playerOut: ball.wicket.playerOut || ball.batter || 'The batter',
    scoreRuns,
    scoreWickets,
    scoreStr: `${scoreRuns}/${scoreWickets}`,
    legalBalls,
    oversStr: ball.scoreSnapshot.overs,
    runRateStr: Number.isFinite(ball.scoreSnapshot.runRate)
      ? ball.scoreSnapshot.runRate.toFixed(2)
      : '0.00',
    target,
    runsRequired,
    ballsRemaining,
    requiredRunRateStr:
      ball.scoreSnapshot.requiredRunRate !== null &&
      Number.isFinite(ball.scoreSnapshot.requiredRunRate)
        ? ball.scoreSnapshot.requiredRunRate.toFixed(2)
        : null,
    phase: getPhase(ball.over),
    overCompleted,
    milestone: detectMilestone(ball, totalRunsAdded, overCompleted),
  };
}
