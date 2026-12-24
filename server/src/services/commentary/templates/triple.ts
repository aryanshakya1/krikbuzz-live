import type { CommentaryTemplate } from '../commentary.types.js';

const LINES: readonly ((c: { batter: string; bowler: string; scoreStr: string; oversStr: string; runRateStr: string; over: number; notation: string }) => string)[] = [
  (c) => `Three runs! ${c.batter} takes three off ${c.bowler}, moving the score to ${c.scoreStr}.`,
  (c) => `3 runs scored—${c.batter} picks up three off ${c.bowler} (${c.scoreStr}).`,
  (c) => `${c.batter} collects three runs on ${c.notation} from ${c.bowler} (${c.scoreStr}).`,
  (c) => `3 runs added! ${c.batter} scores three off ${c.bowler} in over ${c.over}.`,
  (c) => `A rare three for ${c.batter} off ${c.bowler} at ${c.oversStr} overs.`,
  (c) => `${c.bowler} concedes 3 runs to ${c.batter}; total moves to ${c.scoreStr} (${c.oversStr} ov).`,
  (c) => `Three runs taken by ${c.batter} against ${c.bowler}, lifting run rate to ${c.runRateStr}.`,
  (c) => `Three runs for ${c.batter} on delivery ${c.notation} off ${c.bowler}.`,
  (c) => `${c.batter} scores 3 runs off ${c.bowler}; scoreboard now ${c.scoreStr}.`,
  (c) => `3 runs on the board as ${c.batter} adds three off ${c.bowler}.`,
  (c) => `Three runs by ${c.batter} against ${c.bowler} in over ${c.over}.`,
  (c) => `${c.batter} adds 3 to the total (${c.scoreStr}) off ${c.bowler} at ${c.oversStr} overs.`,
  (c) => `Three runs scored on ${c.notation}: ${c.batter} rotates strike off ${c.bowler}.`,
  (c) => `${c.batter} earns 3 runs off ${c.bowler} in over ${c.over} (${c.scoreStr}).`,
  (c) => `${c.bowler} gives up three runs to ${c.batter}; run rate ${c.runRateStr}.`,
  (c) => `Three valuable runs for ${c.batter} off ${c.bowler}, pushing the score to ${c.scoreStr}.`,
  (c) => `Three runs recorded—${c.batter} takes 3 off ${c.bowler} on ${c.notation}.`,
  (c) => `Delivery ${c.notation} yields 3 runs for ${c.batter} against ${c.bowler}.`,
  (c) => `${c.batter} picks up three off ${c.bowler}; innings ${c.scoreStr}.`,
  (c) => `Three runs added to ${c.scoreStr} after ${c.batter} faces ${c.bowler}.`,
  (c) => `${c.batter} collects 3 runs off ${c.bowler} (${c.oversStr} ov).`,
  (c) => `${c.batter} bags 3 runs from ${c.bowler}, nudging the run rate to ${c.runRateStr}.`,
];

export const TRIPLE_TEMPLATES: CommentaryTemplate[] = LINES.map((render, idx) => ({
  id: `triple_${idx + 1}`,
  category: 'triple',
  render,
}));
