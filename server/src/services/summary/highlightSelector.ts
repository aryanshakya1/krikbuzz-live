import type { SummaryHighlightCandidate } from './summary.types.js';

/**
 * Deterministically selects 3 distinct highlights, preferring a balanced mix across
 * batting, bowling, and innings/chase/over highlights when available.
 */
export function selectDeterministicHighlights(
  candidates: SummaryHighlightCandidate[],
): [string, string, string] {
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority);
  const picked: SummaryHighlightCandidate[] = [];
  const usedIds = new Set<string>();
  const usedCategories = new Set<string>();

  // Pass 1: pick highest-priority candidate from distinct categories (preferring chase/innings, batting, bowling)
  for (const c of sorted) {
    if (picked.length >= 3) break;
    if (!usedCategories.has(c.category)) {
      picked.push(c);
      usedIds.add(c.id);
      usedCategories.add(c.category);
    }
  }

  // Pass 2: fill remaining slots with highest-priority unused candidates
  for (const c of sorted) {
    if (picked.length >= 3) break;
    if (!usedIds.has(c.id)) {
      picked.push(c);
      usedIds.add(c.id);
    }
  }

  if (picked.length < 3) {
    throw new Error(`Expected at least 3 highlight candidates, found ${picked.length}`);
  }

  return [picked[0]!.id, picked[1]!.id, picked[2]!.id];
}
