import type { CanonicalBall } from '../matchSerializer.js';
import {
  COMMENTARY_TEMPLATE_VERSION,
  type CommentaryCategory,
  type CommentaryContext,
} from './commentary.types.js';
import { buildCommentaryContext } from './commentaryContext.js';
import { TEMPLATES_BY_CATEGORY } from './templates/index.js';

/**
 * Deterministic 32-bit FNV-1a hash for stable template selection across live & replay paths.
 */
function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function selectCommentaryCategory(ctx: CommentaryContext): CommentaryCategory {
  if (
    ctx.milestone === 'chase_won' ||
    ctx.milestone === 'chase_tied' ||
    ctx.milestone === 'chase_short' ||
    ctx.milestone === 'innings1_end'
  ) {
    return 'milestone';
  }
  if (ctx.isFreeHit && ctx.isWicket) return 'free_hit';
  if (
    ctx.milestone === 'team_50' ||
    ctx.milestone === 'team_100' ||
    ctx.milestone === 'team_150' ||
    ctx.milestone === 'team_200'
  ) {
    return 'milestone';
  }
  if (ctx.extraType === 'wide') return 'wide';
  if (ctx.extraType === 'no_ball') return 'no_ball';
  if (ctx.isWicket) return 'wicket';
  if (ctx.isFreeHit) return 'free_hit';
  if (ctx.overCompleted && ctx.seq % 3 === 0) {
    return 'milestone';
  }
  if (ctx.battingRuns === 6) return 'six';
  if (ctx.battingRuns === 4) return 'four';
  if (ctx.battingRuns === 3) return 'triple';
  if (ctx.battingRuns === 2) return 'double';
  if (ctx.battingRuns === 1) return 'single';
  return 'dot';
}

function buildFactualFallback(ctx: CommentaryContext): string {
  if (ctx.isWicket) {
    return `Wicket! ${ctx.playerOut} dismissed off ${ctx.bowler}. Score ${ctx.scoreStr} (${ctx.oversStr} ov).`;
  }
  if (ctx.extraType === 'wide') {
    return `Wide ball from ${ctx.bowler} to ${ctx.batter}; ${ctx.totalRunsAdded} extra added (${ctx.scoreStr}).`;
  }
  if (ctx.extraType === 'no_ball') {
    return `No ball from ${ctx.bowler}; ${ctx.totalRunsAdded} run${ctx.totalRunsAdded === 1 ? '' : 's'} added (${ctx.scoreStr}).`;
  }
  return `${ctx.bowler} to ${ctx.batter}, ${ctx.battingRuns} run${ctx.battingRuns === 1 ? '' : 's'}. Score ${ctx.scoreStr} (${ctx.oversStr} ov).`;
}

function formatChaseSuffix(ctx: CommentaryContext): string {
  if (
    ctx.innings !== 2 ||
    ctx.target === null ||
    ctx.runsRequired === null ||
    ctx.ballsRemaining === null ||
    ctx.milestone === 'chase_won' ||
    ctx.milestone === 'chase_tied' ||
    ctx.milestone === 'chase_short'
  ) {
    return '';
  }
  if (ctx.runsRequired === 0) {
    return '';
  }
  const reqPart = `${ctx.runsRequired} needed from ${ctx.ballsRemaining} ball${ctx.ballsRemaining === 1 ? '' : 's'}`;
  const rrrPart = ctx.requiredRunRateStr ? ` (RRR ${ctx.requiredRunRateStr})` : '';
  return ` ${reqPart}${rrrPart}.`;
}

export function generateBallCommentary(ball: CanonicalBall): string {
  const ctx = buildCommentaryContext(ball);
  const category = selectCommentaryCategory(ctx);
  const pool = TEMPLATES_BY_CATEGORY[category];
  const eligible = pool.filter((tpl) => (tpl.eligible ? tpl.eligible(ctx) : true));

  let baseText: string;
  if (eligible.length === 0) {
    baseText = buildFactualFallback(ctx);
  } else {
    const seed = `${COMMENTARY_TEMPLATE_VERSION}:${ctx.matchId}:${ctx.cycle}:${ctx.innings}:${ctx.seq}:${category}`;
    const idx = fnv1a32(seed) % eligible.length;
    const chosen = eligible[idx]!;
    const rendered = chosen.render(ctx).trim();
    baseText = rendered.length > 0 ? rendered : buildFactualFallback(ctx);
  }

  const endOfOverSuffix =
    ctx.isWicket &&
    ctx.overCompleted &&
    ctx.milestone !== 'chase_won' &&
    ctx.milestone !== 'chase_tied' &&
    ctx.milestone !== 'chase_short' &&
    ctx.milestone !== 'innings1_end'
      ? ` End of over ${ctx.over}.`
      : '';

  // Append verified chase context on boundary/wicket/milestone deliveries in innings 2
  if (
    ctx.innings === 2 &&
    (ctx.isWicket || ctx.battingRuns >= 4 || ctx.overCompleted)
  ) {
    return `${baseText}${endOfOverSuffix}${formatChaseSuffix(ctx)}`;
  }
  return `${baseText}${endOfOverSuffix}`;
}

export function generateBallCommentarySafe(ball: CanonicalBall): string {
  try {
    return generateBallCommentary(ball);
  } catch {
    const bowler = ball?.bowler || 'Bowler';
    const batter = ball?.batter || 'Batter';
    const runs = ball?.battingRuns ?? 0;
    const scoreRuns = ball?.scoreSnapshot?.runs ?? 0;
    const scoreWickets = ball?.scoreSnapshot?.wickets ?? 0;
    return `${bowler} to ${batter}, ${runs} run${runs === 1 ? '' : 's'} (${scoreRuns}/${scoreWickets}).`;
  }
}
