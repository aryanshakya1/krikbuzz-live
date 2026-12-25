export type UserRole = 'fan' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface TeamInfo {
  name: string;
  shortName: string;
  players: string[];
}

export interface RecentBallSummary {
  seq: number;
  label: string;
  isWicket: boolean;
  isBoundary: boolean;
}

export interface BatterStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  dismissal: string | null;
}

export interface BowlerStat {
  name: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
}

export interface InningsState {
  innings: 1 | 2;
  battingTeam: 'home' | 'away';
  bowlingTeam: 'home' | 'away';
  runs: number;
  wickets: number;
  legalBalls: number;
  batters: BatterStat[];
  bowlers: BowlerStat[];
}

export interface MatchData {
  matchId: string;
  cycle: number;
  format: 'T20';
  teams: {
    home: TeamInfo;
    away: TeamInfo;
  };
  currentInnings: 1 | 2;
  battingTeam: 'home' | 'away';
  bowlingTeam: 'home' | 'away';
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  requiredRunRate: number | null;
  striker: string;
  nonStriker: string;
  currentBowler: string;
  freeHit: boolean;
  target: number | null;
  status: 'live' | 'innings_break' | 'completed';
  result: string | null;
  lastSeq: number;
  inningsStats: InningsState[];
  recentBalls: RecentBallSummary[];
  updatedAt: string;
}

export interface BallData {
  _id?: string;
  matchId: string;
  cycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  deliveryNumber: number;
  batter: string;
  bowler: string;
  battingRuns: number;
  extras: number;
  extraType: 'none' | 'wide' | 'no_ball';
  isLegal: boolean;
  isFreeHit: boolean;
  wicket: {
    isWicket: boolean;
    kind: string | null;
    playerOut: string | null;
  };
  scoreSnapshot: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
    requiredRunRate: number | null;
    target: number | null;
  };
  createdAt: string;
  commentary?: string;
  committedAt?: number;
  match?: MatchData;
}

export interface OverAnalytics {
  over: number;
  runs: number;
  cumulativeRuns: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  boundaries: number;
}

export interface InningsAnalytics {
  innings: 1 | 2;
  overs: OverAnalytics[];
  totalBoundaries: number;
  totalFours: number;
  totalSixes: number;
  dotBalls: number;
  legalBalls: number;
  dotBallPercentage: number;
  extras: number;
  wickets: number;
}

export interface MatchSnapshot {
  match: MatchData;
  snapshotSeq: number;
  recentBalls: BallData[];
  analytics: {
    cycle: number;
    innings: InningsAnalytics[];
  };
}

export type PredictionBucket = '0-5' | '6-10' | '11+';
export type PredictionStatus = 'pending' | 'settled' | 'void';

export interface PredictionData {
  id: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  status: PredictionStatus;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number;
  settledAt: string | null;
  createdAt: string;
}

export interface MyPredictionsResponse {
  cycle: number;
  eligibleCycle?: number | null;
  eligibleInnings?: (1 | 2) | null;
  eligibleOver: number | null;
  currentOver: number;
  currentOverStarted: boolean;
  predictions: PredictionData[];
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  correctPredictions: number;
  adjacentPredictions: number;
  settledPredictions: number;
}

export interface ChatMessageData {
  id: string;
  matchId: string;
  userId: string;
  displayName: string;
  text: string;
  createdAt: string;
}

export interface ChatHistoryResponse {
  matchId: string;
  messages: ChatMessageData[];
  nextCursor: string | null;
  hasMore: boolean;
}

export type AskAnswerMode =
  | 'gemini_grounded'
  | 'deterministic_fallback'
  | 'safe_refusal'
  | 'cached';

export interface SummaryHighlightData {
  id: string;
  title: string;
  text: string;
  source: string;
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
  highlights: [SummaryHighlightData, SummaryHighlightData, SummaryHighlightData];
  summaryMode: 'gemini_grounded' | 'deterministic_fallback';
  summaryStyle: 'balanced' | 'batting_focused' | 'bowling_focused';
  cached: boolean;
}

export interface AskMatchResponse {
  answer: string;
  sources: string[];
  asOfSeq: number;
  cycle: number;
  innings: 1 | 2;
  asOfOvers: string;
  cached: boolean;
  answerMode: AskAnswerMode;
}

export type WsServerMessage =
  | ({ type: 'ball' } & BallData)
  | {
      type: 'sync';
      matchId: string;
      lastSeq: number;
      replayedCount: number;
      match?: MatchData;
    }
  | {
      type: 'match_state';
      match: MatchData;
    }
  | {
      type: 'leaderboard';
      matchId: string;
      leaderboard: LeaderboardEntry[];
    }
  | {
      type: 'chat';
      matchId: string;
      message: ChatMessageData;
    };
