import type { MatchStatus } from '../../models/Match.js';

export const MAX_ASK_QUESTION_LENGTH = 500;
export const ASK_ANSWER_SCHEMA_VERSION = 'v1';

export type AskToolName =
  | 'getMatchOverview'
  | 'getBattingStats'
  | 'getBowlingStats'
  | 'getPlayerStats'
  | 'getRecentDeliveries'
  | 'getOverSummary'
  | 'getChaseSituation'
  | 'getMatchResult'
  | 'getInningsStats'
  | 'getTeamComparison';

export type AskAnswerMode = 'gemini_grounded' | 'deterministic_fallback' | 'safe_refusal' | 'cached';

export interface VerifiedFact {
  id: string;
  label: string;
  value: string | number;
  unit?: string;
  source: string;
}

export interface AskSnapshotBoundary {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  lastSeq: number;
  overs: string;
  score: string;
  status: MatchStatus;
}

export interface AskResponse {
  answer: string;
  sources: string[];
  asOfSeq: number;
  cycle: number;
  innings: 1 | 2;
  asOfOvers: string;
  cached: boolean;
  answerMode: AskAnswerMode;
}

export interface ResolvedToolCall {
  tool: AskToolName;
  args: Record<string, unknown>;
}
