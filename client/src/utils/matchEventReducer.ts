import type {
  BallData,
  InningsAnalytics,
  MatchData,
  MatchSnapshot,
  OverAnalytics,
} from '../types/api';

export const MAX_RENDERED_BALLS = 80;

export interface MatchStreamState {
  match: MatchData | null;
  balls: BallData[];
  analytics: {
    cycle: number;
    innings: InningsAnalytics[];
  };
  lastSeq: number;
  gapDetected: boolean;
}

export const INITIAL_STREAM_STATE: MatchStreamState = {
  match: null,
  balls: [],
  analytics: { cycle: 1, innings: [] },
  lastSeq: 0,
  gapDetected: false,
};

export function applySnapshotToState(snapshot: MatchSnapshot): MatchStreamState {
  return {
    match: snapshot.match,
    balls: snapshot.recentBalls.slice(-MAX_RENDERED_BALLS),
    analytics: snapshot.analytics,
    lastSeq: snapshot.snapshotSeq,
    gapDetected: false,
  };
}

function applyBallToAnalytics(
  prevAnalytics: { cycle: number; innings: InningsAnalytics[] },
  ball: BallData,
): { cycle: number; innings: InningsAnalytics[] } {
  const baseInnings =
    prevAnalytics.cycle !== ball.cycle ? [] : prevAnalytics.innings.map((inn) => ({
      ...inn,
      overs: inn.overs.map((o) => ({ ...o })),
    }));

  let targetInnings = baseInnings.find((inn) => inn.innings === ball.innings);
  if (!targetInnings) {
    targetInnings = {
      innings: ball.innings,
      overs: [],
      totalBoundaries: 0,
      totalFours: 0,
      totalSixes: 0,
      dotBalls: 0,
      legalBalls: 0,
      dotBallPercentage: 0,
      extras: 0,
      wickets: 0,
    };
    baseInnings.push(targetInnings);
  }

  const ballRuns = ball.battingRuns + ball.extras;
  if (ball.battingRuns === 4) targetInnings.totalFours += 1;
  if (ball.battingRuns === 6) targetInnings.totalSixes += 1;
  targetInnings.totalBoundaries = targetInnings.totalFours + targetInnings.totalSixes;
  if (ball.isLegal) {
    targetInnings.legalBalls += 1;
    if (ball.battingRuns === 0 && ball.extras === 0 && !ball.wicket.isWicket) {
      targetInnings.dotBalls += 1;
    }
  }
  targetInnings.dotBallPercentage =
    targetInnings.legalBalls > 0
      ? Number(((targetInnings.dotBalls / targetInnings.legalBalls) * 100).toFixed(1))
      : 0;
  targetInnings.extras += ball.extras;
  if (ball.wicket.isWicket) targetInnings.wickets += 1;

  let overEntry: OverAnalytics | undefined = targetInnings.overs.find((o) => o.over === ball.over);
  if (!overEntry) {
    const prevCumulative =
      targetInnings.overs.length > 0
        ? targetInnings.overs[targetInnings.overs.length - 1]!.cumulativeRuns
        : 0;
    overEntry = {
      over: ball.over,
      runs: 0,
      cumulativeRuns: prevCumulative,
      wickets: 0,
      legalBalls: 0,
      extras: 0,
      boundaries: 0,
    };
    targetInnings.overs.push(overEntry);
  }

  overEntry.runs += ballRuns;
  overEntry.cumulativeRuns = ball.scoreSnapshot.runs;
  if (ball.wicket.isWicket) overEntry.wickets += 1;
  if (ball.isLegal) overEntry.legalBalls += 1;
  overEntry.extras += ball.extras;
  if (ball.battingRuns === 4 || ball.battingRuns === 6) overEntry.boundaries += 1;

  return {
    cycle: ball.cycle,
    innings: baseInnings,
  };
}

export function applyBallEvent(state: MatchStreamState, ball: BallData): MatchStreamState {
  // Duplicate rejection
  if (ball.seq <= state.lastSeq) {
    return state;
  }

  // Strict gap detection when we already have an established sequence
  if (state.lastSeq > 0 && ball.seq > state.lastSeq + 1) {
    return {
      ...state,
      gapDetected: true,
    };
  }

  const nextAnalytics = applyBallToAnalytics(state.analytics, ball);

  // If the ball belongs to a new cycle, reset the visible cycle feed to the new cycle.
  const baseBalls =
    state.match && state.match.cycle !== ball.cycle ? [] : state.balls;
  const nextBalls = [...baseBalls, ball].slice(-MAX_RENDERED_BALLS);

  let nextMatch = state.match;
  if (ball.match) {
    nextMatch = ball.match;
  } else if (state.match) {
    nextMatch = {
      ...state.match,
      cycle: ball.cycle,
      currentInnings: ball.innings,
      totalRuns: ball.scoreSnapshot.runs,
      wickets: ball.scoreSnapshot.wickets,
      legalBalls: ball.scoreSnapshot.legalBalls,
      overs: ball.scoreSnapshot.overs,
      runRate: ball.scoreSnapshot.runRate,
      requiredRunRate: ball.scoreSnapshot.requiredRunRate,
      target: ball.scoreSnapshot.target,
      lastSeq: ball.seq,
    };
  }

  return {
    match: nextMatch,
    balls: nextBalls,
    analytics: nextAnalytics,
    lastSeq: ball.seq,
    gapDetected: false,
  };
}

export function applyMatchStateEvent(
  state: MatchStreamState,
  match: MatchData,
): MatchStreamState {
  // Never overwrite a newer committed match state with a stale sync/state payload.
  if (state.match && match.cycle < state.match.cycle) {
    return state;
  }
  if (state.match && match.cycle === state.match.cycle && match.lastSeq < state.lastSeq) {
    return state;
  }

  const isNewCycle = state.match !== null && match.cycle > state.match.cycle;
  return {
    ...state,
    match,
    balls: isNewCycle ? [] : state.balls,
    analytics: isNewCycle ? { cycle: match.cycle, innings: [] } : state.analytics,
    lastSeq: Math.max(state.lastSeq, match.lastSeq),
  };
}

export function describeBallDeterministically(ball: BallData): string {
  if (ball.wicket.isWicket) {
    const kind = ball.wicket.kind ? ball.wicket.kind.replace('_', ' ') : 'wicket';
    return `WICKET — ${ball.batter} is out (${kind}) off ${ball.bowler}.`;
  }
  if (ball.extraType === 'wide') {
    return `Wide ball — 1 extra conceded by ${ball.bowler}.`;
  }
  if (ball.extraType === 'no_ball') {
    return ball.battingRuns > 0
      ? `No-ball — 1 extra plus ${ball.battingRuns} run${ball.battingRuns === 1 ? '' : 's'} by ${ball.batter}. Free hit next.`
      : `No-ball — 1 extra conceded by ${ball.bowler}. Free hit next.`;
  }
  if (ball.battingRuns === 6) {
    return `SIX — ${ball.batter} launches ${ball.bowler} for six runs.`;
  }
  if (ball.battingRuns === 4) {
    return `FOUR — ${ball.batter} scores four runs off ${ball.bowler}.`;
  }
  if (ball.battingRuns === 0) {
    return `Dot ball — no run scored off ${ball.bowler}.`;
  }
  return `${ball.battingRuns} run${ball.battingRuns === 1 ? '' : 's'} — ${ball.batter} scores ${ball.battingRuns} off ${ball.bowler}.`;
}
