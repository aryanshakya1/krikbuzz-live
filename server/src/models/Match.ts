import mongoose, { Schema, type Document } from 'mongoose';

export type TeamSide = 'home' | 'away';
export type MatchStatus = 'live' | 'innings_break' | 'completed';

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
  battingTeam: TeamSide;
  bowlingTeam: TeamSide;
  runs: number;
  wickets: number;
  legalBalls: number;
  batters: BatterStat[];
  bowlers: BowlerStat[];
  nextBatterIndex: number;
  bowlerIndex: number;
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

export interface IMatch extends Document {
  matchId: string;
  cycle: number;
  format: 'T20';
  teams: {
    home: TeamInfo;
    away: TeamInfo;
  };
  currentInnings: 1 | 2;
  battingTeam: TeamSide;
  bowlingTeam: TeamSide;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  striker: string;
  nonStriker: string;
  currentBowler: string;
  freeHit: boolean;
  target: number | null;
  status: MatchStatus;
  result: string | null;
  lastSeq: number;
  inningsStats: InningsState[];
  recentBalls: RecentBallSummary[];
  createdAt: Date;
  updatedAt: Date;
}

const batterStatSchema = new Schema<BatterStat>(
  {
    name: { type: String, required: true },
    runs: { type: Number, required: true, default: 0 },
    balls: { type: Number, required: true, default: 0 },
    fours: { type: Number, required: true, default: 0 },
    sixes: { type: Number, required: true, default: 0 },
    out: { type: Boolean, required: true, default: false },
    dismissal: { type: String, default: null },
  },
  { _id: false },
);

const bowlerStatSchema = new Schema<BowlerStat>(
  {
    name: { type: String, required: true },
    legalBalls: { type: Number, required: true, default: 0 },
    runsConceded: { type: Number, required: true, default: 0 },
    wickets: { type: Number, required: true, default: 0 },
    wides: { type: Number, required: true, default: 0 },
    noBalls: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const inningsStateSchema = new Schema<InningsState>(
  {
    innings: { type: Number, enum: [1, 2], required: true },
    battingTeam: { type: String, enum: ['home', 'away'], required: true },
    bowlingTeam: { type: String, enum: ['home', 'away'], required: true },
    runs: { type: Number, required: true, default: 0 },
    wickets: { type: Number, required: true, default: 0 },
    legalBalls: { type: Number, required: true, default: 0 },
    batters: { type: [batterStatSchema], required: true, default: [] },
    bowlers: { type: [bowlerStatSchema], required: true, default: [] },
    nextBatterIndex: { type: Number, required: true, default: 2 },
    bowlerIndex: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const teamInfoSchema = new Schema<TeamInfo>(
  {
    name: { type: String, required: true },
    shortName: { type: String, required: true },
    players: { type: [String], required: true },
  },
  { _id: false },
);

const recentBallSchema = new Schema<RecentBallSummary>(
  {
    seq: { type: Number, required: true },
    label: { type: String, required: true },
    isWicket: { type: Boolean, required: true },
    isBoundary: { type: Boolean, required: true },
  },
  { _id: false },
);

const matchSchema = new Schema<IMatch>(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    cycle: { type: Number, required: true, default: 1 },
    format: { type: String, enum: ['T20'], required: true, default: 'T20' },
    teams: {
      home: { type: teamInfoSchema, required: true },
      away: { type: teamInfoSchema, required: true },
    },
    currentInnings: { type: Number, enum: [1, 2], required: true, default: 1 },
    battingTeam: { type: String, enum: ['home', 'away'], required: true, default: 'home' },
    bowlingTeam: { type: String, enum: ['home', 'away'], required: true, default: 'away' },
    totalRuns: { type: Number, required: true, default: 0 },
    wickets: { type: Number, required: true, default: 0 },
    legalBalls: { type: Number, required: true, default: 0 },
    striker: { type: String, required: true },
    nonStriker: { type: String, required: true },
    currentBowler: { type: String, required: true },
    freeHit: { type: Boolean, required: true, default: false },
    target: { type: Number, default: null },
    status: {
      type: String,
      enum: ['live', 'innings_break', 'completed'],
      required: true,
      default: 'live',
    },
    result: { type: String, default: null },
    lastSeq: { type: Number, required: true, default: 0 },
    inningsStats: { type: [inningsStateSchema], required: true, default: [] },
    recentBalls: { type: [recentBallSchema], required: true, default: [] },
  },
  { timestamps: true },
);

export const Match = mongoose.model<IMatch>('Match', matchSchema);
