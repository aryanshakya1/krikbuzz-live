import type { ExtraType, ScoreSnapshot, WicketInfo } from '../models/Ball.js';
import type {
  BatterStat,
  BowlerStat,
  InningsState,
  MatchStatus,
  RecentBallSummary,
  TeamInfo,
  TeamSide,
} from '../models/Match.js';

export const MAX_LEGAL_BALLS = 120;
export const MAX_WICKETS = 10;

export type BattingRunValue = 0 | 1 | 2 | 3 | 4 | 6;
export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'run_out';

export interface DeliveryInput {
  battingRuns: BattingRunValue;
  extraType: ExtraType;
  wicket?: {
    kind: WicketKind;
  } | null;
}

export interface EngineMatchState {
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
}

export interface GeneratedBallRecord {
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
  extraType: ExtraType;
  isLegal: boolean;
  isFreeHit: boolean;
  wicket: WicketInfo;
  scoreSnapshot: ScoreSnapshot;
}

export interface DeliveryResult {
  nextState: EngineMatchState;
  ball: GeneratedBallRecord;
}

export const DEFAULT_TEAMS: { home: TeamInfo; away: TeamInfo } = {
  home: {
    name: 'Mumbai Mavericks',
    shortName: 'MUM',
    players: [
      'R. Sharma',
      'I. Kishan',
      'S. Yadav',
      'T. Varma',
      'H. Pandya',
      'T. David',
      'K. Pandya',
      'P. Chawla',
      'J. Bumrah',
      'A. Madhwal',
      'G. Coetzee',
    ],
  },
  away: {
    name: 'Bengaluru Blazers',
    shortName: 'BLR',
    players: [
      'V. Kohli',
      'F. du Plessis',
      'R. Patidar',
      'G. Maxwell',
      'C. Green',
      'D. Karthik',
      'M. Lomror',
      'K. Sharma',
      'M. Siraj',
      'Y. Dayal',
      'L. Ferguson',
    ],
  },
};

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInOver = legalBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function calculateRequiredRunRate(
  target: number | null,
  runs: number,
  legalBalls: number,
): number | null {
  if (target === null) {
    return null;
  }
  const runsNeeded = Math.max(0, target - runs);
  if (runsNeeded === 0) {
    return 0;
  }
  const ballsRemaining = MAX_LEGAL_BALLS - legalBalls;
  if (ballsRemaining <= 0) {
    return null;
  }
  return Number(((runsNeeded * 6) / ballsRemaining).toFixed(2));
}

function createInitialInnings(
  innings: 1 | 2,
  battingTeam: TeamSide,
  bowlingTeam: TeamSide,
  teams: { home: TeamInfo; away: TeamInfo },
): InningsState {
  const battingPlayers = teams[battingTeam].players;
  const bowlingPlayers = teams[bowlingTeam].players;

  const batters: BatterStat[] = battingPlayers.slice(0, 2).map((name) => ({
    name,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    out: false,
    dismissal: null,
  }));

  // Last 5 players in the XI form the bowling attack.
  const bowlers: BowlerStat[] = bowlingPlayers.slice(6, 11).map((name) => ({
    name,
    legalBalls: 0,
    runsConceded: 0,
    wickets: 0,
    wides: 0,
    noBalls: 0,
  }));

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    batters,
    bowlers,
    nextBatterIndex: 2,
    bowlerIndex: 0,
  };
}

export function createInitialMatchState(
  matchId = 'demo',
  cycle = 1,
  lastSeq = 0,
  teams: { home: TeamInfo; away: TeamInfo } = DEFAULT_TEAMS,
): EngineMatchState {
  const firstInnings = createInitialInnings(1, 'home', 'away', teams);

  return {
    matchId,
    cycle,
    format: 'T20',
    teams: structuredClone(teams),
    currentInnings: 1,
    battingTeam: 'home',
    bowlingTeam: 'away',
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    striker: firstInnings.batters[0].name,
    nonStriker: firstInnings.batters[1].name,
    currentBowler: firstInnings.bowlers[0].name,
    freeHit: false,
    target: null,
    status: 'live',
    result: null,
    lastSeq,
    inningsStats: [firstInnings],
    recentBalls: [],
  };
}

/**
 * Transitions from innings_break -> Innings 2, or from completed -> next match cycle.
 * Preserves lastSeq monotonically across both innings and match cycles.
 */
export function advanceMatchPhase(state: EngineMatchState): EngineMatchState {
  if (state.status === 'innings_break') {
    const next = structuredClone(state);
    const secondInnings = createInitialInnings(2, 'away', 'home', next.teams);
    next.currentInnings = 2;
    next.battingTeam = 'away';
    next.bowlingTeam = 'home';
    next.totalRuns = 0;
    next.wickets = 0;
    next.legalBalls = 0;
    next.striker = secondInnings.batters[0].name;
    next.nonStriker = secondInnings.batters[1].name;
    next.currentBowler = secondInnings.bowlers[0].name;
    next.freeHit = false;
    next.status = 'live';
    next.inningsStats.push(secondInnings);
    return next;
  }

  if (state.status === 'completed') {
    return createInitialMatchState(state.matchId, state.cycle + 1, state.lastSeq, state.teams);
  }

  return state;
}

function buildBallLabel(delivery: DeliveryInput, isWicket: boolean): string {
  if (isWicket) {
    return 'W';
  }
  if (delivery.extraType === 'wide') {
    return 'Wd';
  }
  if (delivery.extraType === 'no_ball') {
    return delivery.battingRuns > 0 ? `${delivery.battingRuns}Nb` : 'Nb';
  }
  return String(delivery.battingRuns);
}

/**
 * Pure, deterministic cricket scoring transition.
 * Takes the previous committed state and a delivery event, and returns the next state + ball record.
 */
export function applyDelivery(
  prevState: EngineMatchState,
  delivery: DeliveryInput,
  currentOverDeliveryCount = 0,
): DeliveryResult {
  if (prevState.status !== 'live') {
    throw new Error(`Cannot apply delivery when match status is "${prevState.status}"`);
  }

  const state = structuredClone(prevState);
  const innings = state.inningsStats[state.currentInnings - 1];
  if (!innings) {
    throw new Error(`Missing innings state for innings ${state.currentInnings}`);
  }

  const isWide = delivery.extraType === 'wide';
  const isNoBall = delivery.extraType === 'no_ball';
  const isLegal = !isWide && !isNoBall;

  // Enforce cricket dismissal rules: no bowler dismissals on wides/no-balls or free hits.
  let wicketKind = delivery.wicket?.kind ?? null;
  if (isWide && wicketKind !== null) {
    throw new Error('Wickets are not supported on wide deliveries in this engine');
  }
  if (isNoBall && wicketKind && wicketKind !== 'run_out') {
    throw new Error('Only run_out is valid on a no-ball');
  }
  if (state.freeHit && wicketKind && wicketKind !== 'run_out') {
    wicketKind = null;
  }

  const isWicket = wicketKind !== null;
  const battingRuns = isWide ? 0 : delivery.battingRuns;
  const extras = isWide || isNoBall ? 1 : 0;
  const totalBallRuns = battingRuns + extras;

  const overNumber = Math.floor(state.legalBalls / 6) + 1;
  const deliveryNumber = currentOverDeliveryCount + 1;
  const activeBatterName = state.striker;
  const activeBowlerName = state.currentBowler;

  const batterStat = innings.batters.find((b) => b.name === activeBatterName);
  const bowlerStat = innings.bowlers.find((b) => b.name === activeBowlerName);
  if (!batterStat || !bowlerStat) {
    throw new Error('Active batter or bowler missing from innings stats');
  }

  // Update batter stats (wides are not balls faced).
  if (!isWide) {
    batterStat.balls += 1;
    batterStat.runs += battingRuns;
    if (battingRuns === 4) {
      batterStat.fours += 1;
    } else if (battingRuns === 6) {
      batterStat.sixes += 1;
    }
  }

  // Update bowler stats.
  bowlerStat.runsConceded += totalBallRuns;
  if (isWide) {
    bowlerStat.wides += 1;
  } else if (isNoBall) {
    bowlerStat.noBalls += 1;
  } else {
    bowlerStat.legalBalls += 1;
  }

  // Update team totals.
  state.totalRuns += totalBallRuns;
  innings.runs = state.totalRuns;
  if (isLegal) {
    state.legalBalls += 1;
    innings.legalBalls = state.legalBalls;
  }

  // Handle wicket.
  let playerOut: string | null = null;
  if (isWicket && wicketKind) {
    state.wickets += 1;
    innings.wickets = state.wickets;
    playerOut = activeBatterName;
    batterStat.out = true;
    batterStat.dismissal = wicketKind;
    if (wicketKind !== 'run_out') {
      bowlerStat.wickets += 1;
    }
  }

  // Strike rotation on odd running runs (never on penalty extras alone).
  let nextStriker = state.striker;
  let nextNonStriker = state.nonStriker;
  if (battingRuns % 2 === 1) {
    [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
  }

  // Bring in next batter if a wicket fell and innings is not all out.
  if (isWicket && state.wickets < MAX_WICKETS) {
    const battingPlayers = state.teams[state.battingTeam].players;
    const incomingName = battingPlayers[innings.nextBatterIndex];
    if (incomingName) {
      innings.batters.push({
        name: incomingName,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        dismissal: null,
      });
      innings.nextBatterIndex += 1;
      if (nextStriker === playerOut) {
        nextStriker = incomingName;
      } else {
        nextNonStriker = incomingName;
      }
    }
  }

  // Check innings / match completion.
  const innings1End =
    state.currentInnings === 1 &&
    (state.wickets >= MAX_WICKETS || state.legalBalls >= MAX_LEGAL_BALLS);

  const chaseWon =
    state.currentInnings === 2 && state.target !== null && state.totalRuns >= state.target;

  const innings2End =
    state.currentInnings === 2 &&
    (chaseWon || state.wickets >= MAX_WICKETS || state.legalBalls >= MAX_LEGAL_BALLS);

  const overCompleted = isLegal && state.legalBalls % 6 === 0 && !innings1End && !innings2End;
  if (overCompleted) {
    [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    innings.bowlerIndex = (Math.floor(state.legalBalls / 6)) % innings.bowlers.length;
    state.currentBowler = innings.bowlers[innings.bowlerIndex].name;
  }

  state.striker = nextStriker;
  state.nonStriker = nextNonStriker;

  // Free hit: triggered by no-ball; persists through wides/no-balls until a legal ball is bowled.
  const wasFreeHit = state.freeHit;
  state.freeHit = isNoBall ? true : isLegal ? false : state.freeHit;

  if (innings1End) {
    state.target = state.totalRuns + 1;
    state.status = 'innings_break';
  } else if (innings2End) {
    state.status = 'completed';
    const chasingTeamName = state.teams[state.battingTeam].name;
    const defendingTeamName = state.teams[state.bowlingTeam].name;
    if (chaseWon) {
      const wicketsRemaining = MAX_WICKETS - state.wickets;
      state.result = `${chasingTeamName} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
    } else if (state.target !== null && state.totalRuns === state.target - 1) {
      state.result = 'Match tied';
    } else if (state.target !== null) {
      const margin = state.target - 1 - state.totalRuns;
      state.result = `${defendingTeamName} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }
  }

  const nextSeq = state.lastSeq + 1;
  state.lastSeq = nextSeq;

  const label = buildBallLabel(delivery, isWicket);
  state.recentBalls = [
    ...state.recentBalls.slice(-11),
    {
      seq: nextSeq,
      label,
      isWicket,
      isBoundary: battingRuns === 4 || battingRuns === 6,
    },
  ];

  const runRate = calculateRunRate(state.totalRuns, state.legalBalls);
  const requiredRunRate =
    state.currentInnings === 2
      ? calculateRequiredRunRate(state.target, state.totalRuns, state.legalBalls)
      : null;

  const ball: GeneratedBallRecord = {
    matchId: state.matchId,
    cycle: state.cycle,
    seq: nextSeq,
    innings: state.currentInnings,
    over: overNumber,
    deliveryNumber,
    batter: activeBatterName,
    bowler: activeBowlerName,
    battingRuns,
    extras,
    extraType: delivery.extraType,
    isLegal,
    isFreeHit: wasFreeHit,
    wicket: {
      isWicket,
      kind: wicketKind,
      playerOut,
    },
    scoreSnapshot: {
      runs: state.totalRuns,
      wickets: state.wickets,
      legalBalls: state.legalBalls,
      overs: formatOvers(state.legalBalls),
      runRate,
      requiredRunRate,
      target: state.target,
    },
  };

  return { nextState: state, ball };
}

/**
 * Generates a realistic T20 delivery using an injected PRNG (0 <= rand() < 1)
 * so simulator tests can be deterministic and reproducible.
 */
export function generateRandomDelivery(
  state: EngineMatchState,
  rng: () => number = Math.random,
): DeliveryInput {
  const roll = rng();

  if (roll < 0.03) {
    return { battingRuns: 0, extraType: 'wide', wicket: null };
  }
  if (roll < 0.05) {
    const nbRuns: BattingRunValue = rng() < 0.25 ? 4 : rng() < 0.5 ? 1 : 0;
    return { battingRuns: nbRuns, extraType: 'no_ball', wicket: null };
  }
  if (roll < 0.1 && !state.freeHit) {
    const kinds: WicketKind[] = ['caught', 'bowled', 'lbw', 'run_out'];
    const kind = kinds[Math.floor(rng() * kinds.length)] ?? 'caught';
    return { battingRuns: 0, extraType: 'none', wicket: { kind } };
  }
  if (roll < 0.38) {
    return { battingRuns: 0, extraType: 'none', wicket: null };
  }
  if (roll < 0.68) {
    return { battingRuns: 1, extraType: 'none', wicket: null };
  }
  if (roll < 0.78) {
    return { battingRuns: 2, extraType: 'none', wicket: null };
  }
  if (roll < 0.81) {
    return { battingRuns: 3, extraType: 'none', wicket: null };
  }
  if (roll < 0.93) {
    return { battingRuns: 4, extraType: 'none', wicket: null };
  }
  return { battingRuns: 6, extraType: 'none', wicket: null };
}
