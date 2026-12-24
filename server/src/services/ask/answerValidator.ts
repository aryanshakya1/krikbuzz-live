import { z } from 'zod';
import type { VerifiedFact } from './ask.types.js';
import type { BuiltFactBundle } from './factBuilder.js';

export const REFUSAL_CODES = [
  'OUT_OF_SCOPE',
  'INSUFFICIENT_DATA',
  'AMBIGUOUS_QUERY',
  'UNSUPPORTED_METRIC',
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];

export const REFUSAL_MESSAGES: Record<RefusalCode, string> = {
  OUT_OF_SCOPE:
    'I can only answer factual questions about the current simulated match using verified match data.',
  INSUFFICIENT_DATA:
    'I do not have enough verified match data to answer that question yet.',
  AMBIGUOUS_QUERY:
    'Your question is ambiguous. Please specify the player, innings, or over you want to check.',
  UNSUPPORTED_METRIC:
    'I do not have verified data for weather, ball speed, shot directions, career/historical records, or future predictions. I can answer questions about the current simulated match.',
};

export function getRefusalMessage(code: RefusalCode | null | undefined): string {
  return code ? REFUSAL_MESSAGES[code] : REFUSAL_MESSAGES.INSUFFICIENT_DATA;
}

export const answerPlanSchema = z
  .object({
    supported: z.boolean(),
    answerStyle: z.enum(['concise', 'detailed', 'comparison']),
    selectedFactIds: z.array(z.string().min(1)).max(12),
    refusalCode: z.enum(REFUSAL_CODES).nullable(),
  })
  .strict();

export type AnswerPlan = z.infer<typeof answerPlanSchema>;
export type AnswerStyle = AnswerPlan['answerStyle'];

export function validateAnswerPlan(
  plan: AnswerPlan,
  bundle: Pick<BuiltFactBundle, 'factMap' | 'mandatoryFactIds'>,
): { valid: true; selectedFacts: VerifiedFact[] } | { valid: false; refusalCode: RefusalCode; reason: string } {
  if (!plan.supported) {
    return {
      valid: false,
      refusalCode: plan.refusalCode ?? 'INSUFFICIENT_DATA',
      reason: 'Unsupported by verified facts',
    };
  }

  if (plan.selectedFactIds.length === 0) {
    return {
      valid: false,
      refusalCode: 'INSUFFICIENT_DATA',
      reason: 'Answer plan selected zero verified facts',
    };
  }

  const selectedFacts: VerifiedFact[] = [];
  const seen = new Set<string>();
  for (const id of plan.selectedFactIds) {
    if (seen.has(id)) continue;
    const fact = bundle.factMap.get(id);
    if (!fact) {
      return {
        valid: false,
        refusalCode: 'INSUFFICIENT_DATA',
        reason: `Selected unknown fact id "${id}"`,
      };
    }
    seen.add(id);
    selectedFacts.push(fact);
  }

  for (const mandatoryId of bundle.mandatoryFactIds) {
    if (bundle.factMap.has(mandatoryId) && !seen.has(mandatoryId)) {
      return {
        valid: false,
        refusalCode: 'INSUFFICIENT_DATA',
        reason: `Answer plan omitted mandatory fact id "${mandatoryId}"`,
      };
    }
  }

  // Prevent orphaned entity statistics (e.g., batter_2_runs without batter_2_name)
  for (const id of seen) {
    const batterMatch = /^(batter_\d+)_(?!name$)/.exec(id);
    if (batterMatch) {
      const nameId = `${batterMatch[1]}_name`;
      if (bundle.factMap.has(nameId) && !seen.has(nameId)) {
        return {
          valid: false,
          refusalCode: 'INSUFFICIENT_DATA',
          reason: `Selected "${id}" without entity "${nameId}"`,
        };
      }
    }
    const bowlerMatch = /^(bowler_\d+)_(?!name$)/.exec(id);
    if (bowlerMatch) {
      const nameId = `${bowlerMatch[1]}_name`;
      if (bundle.factMap.has(nameId) && !seen.has(nameId)) {
        return {
          valid: false,
          refusalCode: 'INSUFFICIENT_DATA',
          reason: `Selected "${id}" without entity "${nameId}"`,
        };
      }
    }
  }

  return { valid: true, selectedFacts };
}
