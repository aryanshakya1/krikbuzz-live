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
}
