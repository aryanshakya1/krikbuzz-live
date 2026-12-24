import type { CommentaryContext, CommentaryTemplate } from '../commentary.types.js';

function makeWicket(
  id: string,
  eligible: ((c: CommentaryContext) => boolean) | undefined,
  render: (c: CommentaryContext) => string,
): CommentaryTemplate {
  return { id, category: 'wicket', eligible, render };
}

const BOWLED_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `WICKET! ${c.playerOut} is bowled by ${c.bowler}! Score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Bowled! ${c.bowler} dismisses ${c.playerOut} on delivery ${c.notation}.`,
  (c) => `Out bowled! ${c.playerOut} departs off ${c.bowler} with the total at ${c.scoreStr}.`,
  (c) => `${c.bowler} breaks through—${c.playerOut} is bowled at ${c.oversStr} ov.`,
  (c) => `WICKET on ${c.notation}: ${c.playerOut} bowled by ${c.bowler}, innings ${c.scoreStr}.`,
  (c) => `${c.playerOut} is bowled! ${c.bowler} strikes in over ${c.over}.`,
  (c) => `Breakthrough for ${c.bowler}: ${c.playerOut} bowled, score ${c.scoreStr}.`,
  (c) => `Bowled! ${c.bowler} removes ${c.playerOut} at ${c.oversStr} overs.`,
  (c) => `${c.bowler} gets ${c.playerOut} bowled on ${c.notation}; ${c.scoreWickets} down.`,
  (c) => `WICKET! ${c.bowler} bowls ${c.playerOut}, leaving the side at ${c.scoreStr}.`,
  (c) => `Dismissed bowled! ${c.playerOut} falls to ${c.bowler} in over ${c.over}.`,
  (c) => `${c.playerOut} is out bowled by ${c.bowler}; total ${c.scoreStr}.`,
];

const CAUGHT_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `WICKET! ${c.playerOut} is caught off ${c.bowler}! Score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Caught! ${c.bowler} claims ${c.playerOut} on delivery ${c.notation}.`,
  (c) => `Out caught! ${c.playerOut} falls to ${c.bowler} with the score at ${c.scoreStr}.`,
  (c) => `${c.bowler} takes the wicket—${c.playerOut} is caught at ${c.oversStr} overs.`,
  (c) => `WICKET on ${c.notation}: ${c.playerOut} caught off ${c.bowler}, innings ${c.scoreStr}.`,
  (c) => `${c.playerOut} is caught! ${c.bowler} picks up the wicket in over ${c.over}.`,
  (c) => `Breakthrough for ${c.bowler}: ${c.playerOut} out caught, score ${c.scoreStr}.`,
  (c) => `Caught off ${c.bowler}! ${c.playerOut} departs at ${c.oversStr} ov.`,
  (c) => `${c.bowler} removes ${c.playerOut} caught on ${c.notation}; ${c.scoreWickets} wickets down.`,
  (c) => `WICKET! ${c.playerOut} is dismissed caught off ${c.bowler} (${c.scoreStr}).`,
  (c) => `Out caught! ${c.playerOut} is dismissed off ${c.bowler} in over ${c.over}.`,
  (c) => `${c.playerOut} departs caught off ${c.bowler}; total stands at ${c.scoreStr}.`,
];

const LBW_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `WICKET! ${c.playerOut} is out LBW to ${c.bowler}! Score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `LBW! ${c.bowler} dismisses ${c.playerOut} on delivery ${c.notation}.`,
  (c) => `Out LBW! ${c.playerOut} falls to ${c.bowler} with the total at ${c.scoreStr}.`,
  (c) => `${c.bowler} gets the LBW decision against ${c.playerOut} at ${c.oversStr} overs.`,
  (c) => `WICKET on ${c.notation}: ${c.playerOut} LBW b ${c.bowler}, innings ${c.scoreStr}.`,
  (c) => `${c.playerOut} is out LBW! ${c.bowler} strikes in over ${c.over}.`,
  (c) => `LBW! ${c.bowler} removes ${c.playerOut}, score ${c.scoreStr}.`,
  (c) => `LBW against ${c.playerOut}—${c.bowler} takes a key wicket at ${c.oversStr} ov.`,
  (c) => `${c.bowler} dismisses ${c.playerOut} LBW on ${c.notation}; ${c.scoreWickets} down.`,
  (c) => `WICKET! ${c.playerOut} is given out LBW off ${c.bowler} (${c.scoreStr}).`,
  (c) => `Out LBW to ${c.bowler}! ${c.playerOut} departs in over ${c.over}.`,
  (c) => `${c.playerOut} is dismissed LBW by ${c.bowler}; total ${c.scoreStr}.`,
];

const RUN_OUT_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `WICKET! ${c.playerOut} is run out on ${c.notation}! Score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Run out! ${c.playerOut} is dismissed; total ${c.scoreStr}.`,
  (c) => `WICKET on ${c.notation}: ${c.playerOut} run out during ${c.bowler}'s over (${c.scoreStr}).`,
  (c) => `${c.playerOut} is run out! The innings stands at ${c.scoreStr}.`,
  (c) => `Run out! ${c.playerOut} departs in over ${c.over} at ${c.oversStr} ov.`,
  (c) => `WICKET! ${c.playerOut} falls via run out on ${c.bowler}'s delivery ${c.notation}.`,
  (c) => `${c.playerOut} is dismissed run out; ${c.scoreWickets} wickets down for ${c.scoreRuns}.`,
  (c) => `Run-out dismissal! ${c.playerOut} is out, score ${c.scoreStr}.`,
  (c) => `Wicket falls via run out—${c.playerOut} out at ${c.oversStr} overs.`,
  (c) => `WICKET! ${c.playerOut} is run out, leaving the innings at ${c.scoreStr}.`,
];

const GENERIC_WICKET_LINES: ((c: CommentaryContext) => string)[] = [
  (c) => `WICKET! ${c.playerOut} is out off ${c.bowler}! Score ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Wicket falls on ${c.notation}: ${c.playerOut} departs against ${c.bowler} (${c.scoreStr}).`,
  (c) => `${c.bowler} claims a wicket! ${c.playerOut} is dismissed at ${c.oversStr} overs.`,
  (c) => `Breakthrough for ${c.bowler}—${c.playerOut} out, leaving the score at ${c.scoreStr}.`,
  (c) => `WICKET in over ${c.over}! ${c.playerOut} goes, ${c.scoreWickets} down for ${c.scoreRuns}.`,
  (c) => `${c.playerOut} is dismissed on ${c.notation} off ${c.bowler} (${c.scoreStr}).`,
  (c) => `Wicket! ${c.bowler} removes ${c.playerOut} at ${c.oversStr} ov.`,
  (c) => `Out! ${c.playerOut} departs off ${c.bowler}, innings ${c.scoreStr}.`,
  (c) => `WICKET! ${c.bowler} strikes to dismiss ${c.playerOut}; run rate ${c.runRateStr}.`,
  (c) => `${c.playerOut} falls to ${c.bowler} on delivery ${c.notation} (${c.scoreStr}).`,
  (c) => `Another wicket down: ${c.playerOut} out off ${c.bowler} in over ${c.over}.`,
  (c) => `Crucial strike by ${c.bowler}! ${c.playerOut} departs at ${c.scoreStr}.`,
  (c) => `WICKET! ${c.playerOut} is out; ${c.scoreWickets} wickets lost in ${c.oversStr} overs.`,
  (c) => `${c.bowler} gets the breakthrough—${c.playerOut} out for ${c.scoreStr}.`,
  (c) => `Dismissal on ${c.notation}: ${c.playerOut} falls in ${c.bowler}'s over.`,
  (c) => `WICKET! ${c.bowler} dismisses ${c.playerOut}; scoreboard ${c.scoreStr}.`,
];

export const WICKET_TEMPLATES: CommentaryTemplate[] = [
  ...BOWLED_LINES.map((fn, i) => makeWicket(`wicket_bowled_${i + 1}`, (c) => c.wicketKind === 'bowled', fn)),
  ...CAUGHT_LINES.map((fn, i) => makeWicket(`wicket_caught_${i + 1}`, (c) => c.wicketKind === 'caught', fn)),
  ...LBW_LINES.map((fn, i) => makeWicket(`wicket_lbw_${i + 1}`, (c) => c.wicketKind === 'lbw', fn)),
  ...RUN_OUT_LINES.map((fn, i) => makeWicket(`wicket_runout_${i + 1}`, (c) => c.wicketKind === 'run_out', fn)),
  ...GENERIC_WICKET_LINES.map((fn, i) =>
    makeWicket(
      `wicket_gen_${i + 1}`,
      (c) => !c.wicketKind || !['bowled', 'caught', 'lbw', 'run_out'].includes(c.wicketKind),
      fn,
    ),
  ),
];
