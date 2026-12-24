import type { VerifiedFact } from './ask.types.js';
import type { AnswerStyle } from './answerValidator.js';
import type { BuiltFactBundle } from './factBuilder.js';

const DETAILED_HEADERS: Record<BuiltFactBundle['toolKind'], string> = {
  match_overview: 'Verified match overview',
  batting_stats: 'Verified batting scorecard summary',
  bowling_stats: 'Verified bowling figures summary',
  player_stats: 'Verified player statistics',
  recent_deliveries: 'Verified recent deliveries',
  over_summary: 'Verified over-by-over summary',
  chase_situation: 'Verified chase summary',
  match_result: 'Verified match status and result',
  innings_stats: 'Verified innings statistics',
  team_comparison: 'Verified innings comparison',
};

function formatFactList(selectedFacts: VerifiedFact[]): string {
  return selectedFacts
    .map((f) => `${f.label}: ${f.value}${f.unit ? ` ${f.unit}` : ''}`)
    .join(' · ');
}

export function renderGroundedAnswer(
  answerStyle: AnswerStyle,
  selectedFacts: VerifiedFact[],
  bundle: Pick<BuiltFactBundle, 'toolKind' | 'deterministicAnswer'>,
): string {
  if (answerStyle === 'concise') {
    return bundle.deterministicAnswer;
  }

  const header =
    answerStyle === 'comparison'
      ? 'Verified comparison summary'
      : DETAILED_HEADERS[bundle.toolKind];

  return `${header} — ${formatFactList(selectedFacts)}.`;
}
