import type { CommentaryContext, CommentaryTemplate } from '../commentary.types.js';

function makeFreeHit(
  id: string,
  eligible: ((c: CommentaryContext) => boolean) | undefined,
  render: (c: CommentaryContext) => string,
): CommentaryTemplate {
  return { id, category: 'free_hit', eligible, render };
}

const FH_RUNOUT_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `WICKET ON FREE HIT! ${c.playerOut} is run out on ${c.notation}! Score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Run out on the free hit! ${c.playerOut} is dismissed on ${c.bowler}'s delivery (${c.scoreStr}).`,
  (c) => `Free-hit run out! ${c.playerOut} departs in over ${c.over}; total ${c.scoreStr}.`,
];

const FH_SIX_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `FREE HIT SIX! ${c.batter} hits a six off ${c.bowler}! Score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Maximum on the free hit! ${c.batter} dispatches ${c.bowler} for 6 (${c.scoreStr}).`,
  (c) => `${c.batter} makes the free hit count—6 runs off ${c.bowler} on ${c.notation}!`,
  (c) => `Six on the free hit! ${c.batter} hits ${c.bowler} for 6, lifting total to ${c.scoreStr}.`,
  (c) => `Free-hit six: ${c.batter} takes ${c.bowler} for 6 in over ${c.over}!`,
];

const FH_FOUR_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `FREE HIT FOUR! ${c.batter} finds the boundary off ${c.bowler}. Score ${c.scoreStr}.`,
  (c) => `Four runs on the free hit! ${c.batter} scores 4 against ${c.bowler} on ${c.notation}.`,
  (c) => `${c.batter} strikes a free-hit boundary off ${c.bowler}; total reaches ${c.scoreStr}.`,
  (c) => `Free hit converted into 4 runs by ${c.batter} off ${c.bowler} (${c.oversStr} ov).`,
  (c) => `Boundary on the free hit! ${c.batter} takes 4 off ${c.bowler} in over ${c.over}.`,
];

const FH_RUNS_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `Free hit yields ${c.battingRuns} run${c.battingRuns === 1 ? '' : 's'} for ${c.batter} off ${c.bowler} (${c.scoreStr}).`,
  (c) => `${c.batter} takes ${c.battingRuns} off ${c.bowler} on the free-hit delivery ${c.notation}.`,
  (c) => `On the free hit, ${c.batter} adds ${c.battingRuns} run${c.battingRuns === 1 ? '' : 's'}; score ${c.scoreStr}.`,
  (c) => `${c.bowler} limits the free hit to ${c.battingRuns} run${c.battingRuns === 1 ? '' : 's'} from ${c.batter}.`,
  (c) => `Free-hit delivery brings ${c.battingRuns} to ${c.batter}; total ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `${c.batter} takes ${c.battingRuns} off the free hit from ${c.bowler}.`,
];

const FH_DOT_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `Dot ball on the free hit! ${c.bowler} concedes zero to ${c.batter} (${c.scoreStr}).`,
  (c) => `${c.bowler} bowls a dot on the free hit—no run for ${c.batter} on ${c.notation}.`,
  (c) => `Free hit goes scoreless! ${c.bowler} holds the score at ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `No run on the free hit as ${c.batter} takes zero off ${c.bowler}.`,
  (c) => `${c.batter} scores 0 on the free hit from ${c.bowler}; score holds at ${c.scoreStr}.`,
  (c) => `Tidy free-hit bowling from ${c.bowler} yields a dot against ${c.batter}.`,
  (c) => `Zero runs off the free hit! ${c.bowler} concedes nothing on ${c.notation}.`,
  (c) => `${c.bowler} concedes nothing on the free hit in over ${c.over}; total ${c.scoreStr}.`,
  (c) => `Free-hit delivery ends in a dot ball for ${c.batter} against ${c.bowler}.`,
  (c) => `Score remains ${c.scoreStr} after ${c.batter} takes no run on the free hit.`,
  (c) => `${c.bowler} bowls a dot on the free hit at ${c.oversStr} overs.`,
];

export const FREE_HIT_TEMPLATES: CommentaryTemplate[] = [
  ...FH_RUNOUT_LINES.map((fn, i) => makeFreeHit(`fh_runout_${i + 1}`, (c) => c.isWicket, fn)),
  ...FH_SIX_LINES.map((fn, i) => makeFreeHit(`fh_six_${i + 1}`, (c) => !c.isWicket && c.battingRuns === 6, fn)),
  ...FH_FOUR_LINES.map((fn, i) => makeFreeHit(`fh_four_${i + 1}`, (c) => !c.isWicket && c.battingRuns === 4, fn)),
  ...FH_RUNS_LINES.map((fn, i) => makeFreeHit(`fh_runs_${i + 1}`, (c) => !c.isWicket && c.battingRuns > 0 && c.battingRuns !== 4 && c.battingRuns !== 6, fn)),
  ...FH_DOT_LINES.map((fn, i) => makeFreeHit(`fh_dot_${i + 1}`, (c) => !c.isWicket && c.battingRuns === 0, fn)),
];
