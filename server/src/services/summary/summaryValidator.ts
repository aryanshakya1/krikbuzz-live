import { z } from 'zod';
import type { SummaryHighlightCandidate } from './summary.types.js';

export const summaryPlanSchema = z
  .object({
    selectedHighlightIds: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
    summaryStyle: z.enum(['balanced', 'batting_focused', 'bowling_focused']),
  })
  .strict();

export type SummaryPlan = z.infer<typeof summaryPlanSchema>;

export function validateSummaryPlan(
  plan: SummaryPlan,
  candidateMap: Map<string, SummaryHighlightCandidate>,
):
  | { valid: true; selectedIds: [string, string, string] }
  | { valid: false; reason: string } {
  const [id1, id2, id3] = plan.selectedHighlightIds;
  const unique = new Set([id1, id2, id3]);
  if (unique.size !== 3) {
    return { valid: false, reason: 'Duplicate highlight IDs selected' };
  }

  for (const id of [id1, id2, id3]) {
    if (!candidateMap.has(id)) {
      return { valid: false, reason: `Unknown highlight ID "${id}"` };
    }
  }

  return { valid: true, selectedIds: [id1, id2, id3] };
}
