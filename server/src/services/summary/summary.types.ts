import type { SummaryStyle } from '../../models/InningsSummary.js';

export const SUMMARY_VERSION = 'v1';

export type HighlightCategory =
  | 'innings'
  | 'batting'
  | 'bowling'
  | 'over'
  | 'powerplay'
  | 'chase';

export type SummaryMode = 'gemini_grounded' | 'deterministic_fallback';

export interface SummaryHighlightCandidate {
  id: string;
  category: HighlightCategory;
  title: string;
  text: string;
  source: string;
  priority: number;
}

export interface SummaryHighlight {
  id: string;
  title: string;
  text: string;
  source: string;
}

export interface CompletedInningsFacts {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  finalSeq: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  extras: number;
  fours: number;
  sixes: number;
  dotBallPercentage: number;
  target: number | null;
  result: string | null;
}

export interface InningsSummaryResponse {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  finalSeq: number;
  team: string;
  bowlingTeam: string;
  score: {
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
  };
  target: number | null;
  result: string | null;
  highlights: [SummaryHighlight, SummaryHighlight, SummaryHighlight];
  summaryMode: SummaryMode;
  summaryStyle: SummaryStyle;
  cached: boolean;
}
