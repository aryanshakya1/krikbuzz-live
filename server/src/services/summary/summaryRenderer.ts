import type { SummaryHighlight, SummaryHighlightCandidate } from './summary.types.js';

export function renderSummaryHighlights(
  selectedIds: [string, string, string],
  candidateMap: Map<string, SummaryHighlightCandidate>,
): [SummaryHighlight, SummaryHighlight, SummaryHighlight] {
  const rendered = selectedIds.map((id) => {
    const c = candidateMap.get(id)!;
    return {
      id: c.id,
      title: c.title,
      text: c.text,
      source: c.source,
    };
  });
  return [rendered[0]!, rendered[1]!, rendered[2]!];
}
