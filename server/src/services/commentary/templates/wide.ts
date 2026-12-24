import type { CommentaryTemplate } from '../commentary.types.js';

const LINES: readonly ((c: { batter: string; bowler: string; extras: number; totalRunsAdded: number; scoreStr: string; oversStr: string; over: number; notation: string }) => string)[] = [
  (c) => `Wide ball from ${c.bowler} to ${c.batter}. ${c.totalRunsAdded} extra run added; ball to be rebowled (${c.scoreStr}).`,
  (c) => `WIDE! ${c.bowler} strays off target—${c.extras} extra added, legal ball count stays at ${c.oversStr} ov.`,
  (c) => `Wide called against ${c.bowler} on ${c.notation}; score moves to ${c.scoreStr}.`,
  (c) => `${c.bowler} bowls a wide to ${c.batter}; ${c.totalRunsAdded} run added without a legal delivery.`,
  (c) => `Extra run via wide! ${c.bowler} must reload delivery ${c.notation} (${c.scoreStr}).`,
  (c) => `Wide ball in over ${c.over}: ${c.bowler} concedes ${c.extras} extra, score ${c.scoreStr}.`,
  (c) => `${c.bowler} misses the mark—wide signaled; ${c.oversStr} overs remain unchanged.`,
  (c) => `Wide delivery from ${c.bowler} gifts ${c.totalRunsAdded} run to the batting side (${c.scoreStr}).`,
  (c) => `Unlawful delivery (wide) by ${c.bowler} to ${c.batter}; total ${c.scoreStr}.`,
  (c) => `Wide! ${c.bowler} concedes an extra on ${c.notation} and will bowl that again.`,
  (c) => `${c.bowler} loses radar—wide called, adding ${c.extras} to ${c.scoreStr}.`,
  (c) => `Another extra: wide by ${c.bowler} to ${c.batter} at ${c.oversStr} overs.`,
  (c) => `Wide signaled in over ${c.over}; ${c.bowler} adds ${c.totalRunsAdded} to the score (${c.scoreStr}).`,
  (c) => `${c.bowler} sends down a wide; no legal ball counted, score ${c.scoreStr}.`,
  (c) => `Wide ball! ${c.bowler} gives away ${c.extras} extra run to ${c.batter}.`,
  (c) => `Delivery ${c.notation} is called wide against ${c.bowler}; innings ${c.scoreStr}.`,
  (c) => `${c.bowler} bowls wide of the guideline; ${c.totalRunsAdded} added, ball rebowled.`,
  (c) => `Wide from ${c.bowler}—free extra takes the score to ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `${c.bowler} errs with a wide to ${c.batter}; legal count remains ${c.oversStr}.`,
  (c) => `Wide called! ${c.bowler} concedes ${c.extras} extra in over ${c.over}.`,
  (c) => `An extra run via wide from ${c.bowler}; total reaches ${c.scoreStr}.`,
  (c) => `Wide delivery on ${c.notation} by ${c.bowler}—score ${c.scoreStr}, delivery to be repeated.`,
  (c) => `${c.bowler} sprays one wide to ${c.batter}, adding ${c.totalRunsAdded} to the tally.`,
  (c) => `Wide! ${c.bowler} has to rebowl; scoreboard moves to ${c.scoreStr}.`,
  (c) => `Extra conceded: wide by ${c.bowler} at ${c.oversStr} overs (${c.scoreStr}).`,
  (c) => `${c.bowler} is called for a wide against ${c.batter}; ${c.extras} extra added.`,
  (c) => `Wide ball in over ${c.over}—${c.bowler} adds ${c.totalRunsAdded} without advancing the over.`,
];

export const WIDE_TEMPLATES: CommentaryTemplate[] = LINES.map((render, idx) => ({
  id: `wide_${idx + 1}`,
  category: 'wide',
  render,
}));
