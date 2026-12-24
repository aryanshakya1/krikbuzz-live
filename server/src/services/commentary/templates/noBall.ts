import type { CommentaryContext, CommentaryTemplate } from '../commentary.types.js';

function makeNoBall(
  id: string,
  eligible: ((c: CommentaryContext) => boolean) | undefined,
  render: (c: CommentaryContext) => string,
): CommentaryTemplate {
  return { id, category: 'no_ball', eligible, render };
}

const WITH_RUNS_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `NO BALL! ${c.bowler} oversteps and ${c.batter} adds ${c.battingRuns} batting run${c.battingRuns === 1 ? '' : 's'} (${c.totalRunsAdded} total). Free hit next!`,
  (c) => `No ball plus ${c.battingRuns}! ${c.batter} scores off ${c.bowler}'s illegal delivery (${c.scoreStr}).`,
  (c) => `${c.bowler} bowls a no-ball on ${c.notation}; ${c.batter} takes ${c.battingRuns} off the bat plus ${c.extras} extra.`,
  (c) => `Costly no-ball by ${c.bowler}! ${c.totalRunsAdded} runs added (${c.battingRuns} batting + ${c.extras} extra), free hit coming up.`,
  (c) => `No ball! ${c.batter} cashes in for ${c.battingRuns} off ${c.bowler}; score ${c.scoreStr}, legal count stays ${c.oversStr}.`,
  (c) => `${c.batter} scores ${c.battingRuns} off a no-ball from ${c.bowler}—${c.totalRunsAdded} runs added, free hit next!`,
  (c) => `No ball called against ${c.bowler} on ${c.notation}; ${c.batter} pockets ${c.battingRuns} and earns a free hit.`,
  (c) => `Double blow for ${c.bowler}: no-ball plus ${c.battingRuns} by ${c.batter}, taking total to ${c.scoreStr}.`,
  (c) => `${c.bowler} concedes ${c.totalRunsAdded} on a no-ball (${c.battingRuns} off ${c.batter}); ball to be rebowled.`,
  (c) => `No ball! ${c.batter} takes ${c.battingRuns} batting run${c.battingRuns === 1 ? '' : 's'} off ${c.bowler} with a free hit next.`,
  (c) => `Illegal delivery (no-ball) by ${c.bowler} yields ${c.totalRunsAdded} runs (${c.scoreStr}); ${c.oversStr} overs unchanged.`,
  (c) => `${c.batter} profits from ${c.bowler}'s no-ball with ${c.battingRuns} batting runs; free hit follows.`,
  (c) => `No ball on ${c.notation}: ${c.totalRunsAdded} runs added to ${c.scoreStr}, next ball is a free hit.`,
];

const NO_BAT_RUNS_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `NO BALL! ${c.bowler} oversteps to ${c.batter}. ${c.extras} extra added (${c.scoreStr}); free hit next!`,
  (c) => `No ball called against ${c.bowler} on ${c.notation}; ${c.totalRunsAdded} extra run, legal balls still ${c.oversStr}.`,
  (c) => `${c.bowler} delivers a no-ball to ${c.batter}; ${c.extras} penalty run added and free hit coming up.`,
  (c) => `Free hit earned! ${c.bowler} bowls a no-ball, moving the score to ${c.scoreStr}.`,
  (c) => `No ball in over ${c.over} by ${c.bowler}—${c.extras} extra conceded, delivery to be rebowled.`,
  (c) => `${c.bowler} oversteps on ${c.notation}; ${c.batter} faces a free hit next (${c.scoreStr}).`,
  (c) => `Illegal delivery (no-ball) from ${c.bowler}; ${c.totalRunsAdded} added without a legal ball.`,
  (c) => `No ball! ${c.bowler} gifts ${c.extras} extra run to ${c.batter} and a free hit follows.`,
  (c) => `${c.bowler} concedes a no-ball extra in over ${c.over}; scoreboard moves to ${c.scoreStr}.`,
  (c) => `No ball signaled against ${c.bowler}; ${c.oversStr} overs unchanged, free hit on the next delivery.`,
  (c) => `One extra via no-ball from ${c.bowler} to ${c.batter}—total ${c.scoreStr}, free hit coming.`,
  (c) => `${c.bowler} steps over the line on ${c.notation}; ${c.extras} extra added (${c.scoreStr}).`,
  (c) => `No ball! ${c.bowler} must reload delivery ${c.notation}, with ${c.batter} getting a free hit.`,
  (c) => `Penalty extra via no-ball from ${c.bowler}; score ${c.scoreStr} (${c.oversStr} ov).`,
];

export const NO_BALL_TEMPLATES: CommentaryTemplate[] = [
  ...WITH_RUNS_LINES.map((fn, i) => makeNoBall(`noball_runs_${i + 1}`, (c) => c.battingRuns > 0, fn)),
  ...NO_BAT_RUNS_LINES.map((fn, i) => makeNoBall(`noball_zero_${i + 1}`, (c) => c.battingRuns === 0, fn)),
];
