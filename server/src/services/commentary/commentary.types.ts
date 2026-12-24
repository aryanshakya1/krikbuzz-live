export const COMMENTARY_TEMPLATE_VERSION = 'v1';

export type CommentaryCategory =
  | 'dot'
  | 'single'
  | 'double'
  | 'triple'
  | 'four'
  | 'six'
  | 'wicket'
  | 'wide'
  | 'no_ball'
  | 'free_hit'
  | 'milestone';

export type MatchPhase = 'powerplay' | 'middle' | 'death';

export type MilestoneKind =
  | 'team_50'
  | 'team_100'
  | 'team_150'
  | 'team_200'
  | 'innings1_end'
  | 'chase_won'
  | 'chase_tied'
  | 'chase_short'
  | 'over_complete'
  | null;

export interface CommentaryContext {
  matchId: string;
  cycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  deliveryNumber: number;
  notation: string;
  batter: string;
  bowler: string;
  battingRuns: number;
  extras: number;
  extraType: 'none' | 'wide' | 'no_ball';
  totalRunsAdded: number;
  isLegal: boolean;
  isFreeHit: boolean;
  isWicket: boolean;
  wicketKind: string | null;
  playerOut: string | null;
  scoreRuns: number;
  scoreWickets: number;
  scoreStr: string;
  legalBalls: number;
  oversStr: string;
  runRateStr: string;
  target: number | null;
  runsRequired: number | null;
  ballsRemaining: number | null;
  requiredRunRateStr: string | null;
  phase: MatchPhase;
  overCompleted: boolean;
  milestone: MilestoneKind;
}

export interface CommentaryTemplate {
  id: string;
  category: CommentaryCategory;
  eligible?: (ctx: CommentaryContext) => boolean;
  render: (ctx: CommentaryContext) => string;
}
