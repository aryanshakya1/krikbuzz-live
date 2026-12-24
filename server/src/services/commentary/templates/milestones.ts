import type { CommentaryContext, CommentaryTemplate } from '../commentary.types.js';

function makeMilestone(
  id: string,
  eligible: (c: CommentaryContext) => boolean,
  render: (c: CommentaryContext) => string,
): CommentaryTemplate {
  return { id, category: 'milestone', eligible, render };
}

function extraTag(c: CommentaryContext): string {
  if (c.extraType === 'wide') return ' (via wide)';
  if (c.extraType === 'no_ball') return ' (via no-ball)';
  return '';
}

const CHASE_WON_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `MATCH WON! Total reaches ${c.scoreStr} (${c.oversStr} ov)${extraTag(c)}, completing a successful chase of ${c.target}!`,
  (c) => `Chase complete! ${c.totalRunsAdded} run${c.totalRunsAdded === 1 ? '' : 's'}${extraTag(c)} off ${c.bowler} seals victory at ${c.scoreStr}!`,
  (c) => `Victory! Target of ${c.target} surpassed on ${c.notation}${extraTag(c)}—final chase score ${c.scoreStr}.`,
  (c) => `Match won on ${c.notation}${extraTag(c)}! ${c.scoreStr} in ${c.oversStr} overs completes the chase.`,
  (c) => `Target reached! The chasing side reaches ${c.scoreStr}${extraTag(c)} to win in ${c.oversStr} overs.`,
  (c) => `Match sealed on ${c.notation}${extraTag(c)}: ${c.scoreStr} chases down ${c.target} with ${c.ballsRemaining ?? 0} legal balls to spare.`,
];

const CHASE_TIED_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `MATCH TIED! The chase ends level at ${c.scoreStr} (${c.oversStr} ov) against a target of ${c.target}!`,
  (c) => `Scores are level! The innings finishes at ${c.scoreStr}, resulting in a tied match.`,
  (c) => `Match tied! ${c.scoreRuns} runs scored in ${c.oversStr} overs chasing ${c.target}.`,
];

const CHASE_SHORT_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `INNINGS COMPLETE! The chase finishes at ${c.scoreStr} (${c.oversStr} ov), ${c.runsRequired ?? 0} run${c.runsRequired === 1 ? '' : 's'} short of ${c.target}.`,
  (c) => `Match over! The bowling side defends ${c.target}, restricting the chase to ${c.scoreStr}.`,
  (c) => `Target defended! The chasing innings ends at ${c.scoreStr} in ${c.oversStr} overs.`,
  (c) => `Chase ends at ${c.scoreStr}, short of ${c.target} by ${c.runsRequired ?? 0} run${c.runsRequired === 1 ? '' : 's'}.`,
];

const INNINGS1_END_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `END OF INNINGS 1! The batting side finishes on ${c.scoreStr} (${c.oversStr} ov), setting a target of ${c.scoreRuns + 1}.`,
  (c) => `Innings 1 concludes at ${c.scoreStr} after ${c.oversStr} overs; ${c.scoreRuns + 1} required to win.`,
  (c) => `First innings wrapped up at ${c.scoreStr} (RR ${c.runRateStr}). Target for the chase is ${c.scoreRuns + 1}.`,
  (c) => `Innings break: ${c.scoreRuns} scored for ${c.scoreWickets} wickets in ${c.oversStr} overs—target ${c.scoreRuns + 1}.`,
];

const TEAM_50_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `50 UP! Team fifty reached on ${c.notation}${extraTag(c)}—score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Team 50 on the board on ${c.notation}${extraTag(c)}! Score stands at ${c.scoreStr} (RR ${c.runRateStr}).`,
  (c) => `The side passes 50 against ${c.bowler}${extraTag(c)}; total ${c.scoreStr}.`,
  (c) => `Fifty up in ${c.oversStr} overs (${c.scoreStr})${extraTag(c)} as ${c.totalRunsAdded} added on ${c.notation}.`,
];

const TEAM_100_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `100 UP! Team hundred reached on ${c.notation}${extraTag(c)}—score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Team 100 on the board${extraTag(c)}! Total is ${c.scoreStr} at ${c.runRateStr} runs per over.`,
  (c) => `Century mark for the innings${extraTag(c)}! Score moves to ${c.scoreStr} off ${c.bowler}.`,
  (c) => `100 up in ${c.oversStr} overs (${c.scoreStr})${extraTag(c)}!`,
];

const TEAM_150_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `150 UP! Team 150 reached on ${c.notation}${extraTag(c)}—score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Team 150 on the board${extraTag(c)}! Innings stands at ${c.scoreStr} (RR ${c.runRateStr}).`,
  (c) => `The innings passes 150 against ${c.bowler}${extraTag(c)}; scoreboard ${c.scoreStr}.`,
];

const TEAM_200_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `200 UP! Team 200 reached on ${c.notation}${extraTag(c)}—score ${c.scoreStr} (${c.oversStr} ov)!`,
  (c) => `Team 200 on the board${extraTag(c)}! Total reaches ${c.scoreStr} at ${c.runRateStr} an over.`,
  (c) => `200 up! Innings moves to ${c.scoreStr}${extraTag(c)} against ${c.bowler}.`,
];

const OVER_COMPLETE_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `End of over ${c.over}! ${c.batter} takes ${c.battingRuns} off ${c.bowler}; score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Over ${c.over} completed: ${c.bowler} finishes the set with the innings at ${c.scoreStr} (RR ${c.runRateStr}).`,
  (c) => `That completes over ${c.over}—${c.batter} adds ${c.totalRunsAdded} off ${c.bowler}, total ${c.scoreStr}.`,
  (c) => `Over ${c.over} is in the books at ${c.scoreStr}; run rate ${c.runRateStr}.`,
  (c) => `${c.bowler} wraps up over ${c.over} against ${c.batter}; scoreboard reads ${c.scoreStr}.`,
  (c) => `End of the over (${c.oversStr} ov): ${c.scoreRuns} for ${c.scoreWickets} wickets.`,
];

export const MILESTONE_TEMPLATES: CommentaryTemplate[] = [
  ...CHASE_WON_LINES.map((fn, i) => makeMilestone(`ms_chase_won_${i + 1}`, (c) => c.milestone === 'chase_won', fn)),
  ...CHASE_TIED_LINES.map((fn, i) => makeMilestone(`ms_chase_tied_${i + 1}`, (c) => c.milestone === 'chase_tied', fn)),
  ...CHASE_SHORT_LINES.map((fn, i) => makeMilestone(`ms_chase_short_${i + 1}`, (c) => c.milestone === 'chase_short', fn)),
  ...INNINGS1_END_LINES.map((fn, i) => makeMilestone(`ms_inn1_end_${i + 1}`, (c) => c.milestone === 'innings1_end', fn)),
  ...TEAM_50_LINES.map((fn, i) => makeMilestone(`ms_50_${i + 1}`, (c) => c.milestone === 'team_50', fn)),
  ...TEAM_100_LINES.map((fn, i) => makeMilestone(`ms_100_${i + 1}`, (c) => c.milestone === 'team_100', fn)),
  ...TEAM_150_LINES.map((fn, i) => makeMilestone(`ms_150_${i + 1}`, (c) => c.milestone === 'team_150', fn)),
  ...TEAM_200_LINES.map((fn, i) => makeMilestone(`ms_200_${i + 1}`, (c) => c.milestone === 'team_200', fn)),
  ...OVER_COMPLETE_LINES.map((fn, i) => makeMilestone(`ms_over_${i + 1}`, (c) => c.overCompleted && !c.isWicket, fn)),
];
