import { HttpError } from '../../middleware/errorHandler.js';
import { Ball } from '../../models/Ball.js';
import type { IMatch } from '../../models/Match.js';
import { calculateRunRate, formatOvers } from '../cricketEngine.js';
import { serializeBall, type CanonicalBall } from '../matchSerializer.js';
import type { CompletedInningsFacts, SummaryHighlightCandidate } from './summary.types.js';

function plural(count: number, singular: string, pluralWord = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

interface ReconstructedBatter {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
}

interface ReconstructedBowler {
  name: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
}

function isCurrentCycleInningsCompleted(match: IMatch, innings: 1 | 2): boolean {
  if (innings === 1) {
    if (match.currentInnings === 2 || match.status === 'innings_break' || match.status === 'completed') {
      return true;
    }
    const inn1 = match.inningsStats.find((s) => s.innings === 1);
    return Boolean(inn1 && (inn1.legalBalls >= 120 || inn1.wickets >= 10));
  }

  return match.currentInnings === 2 && match.status === 'completed';
}

function reconstructFromBalls(
  match: IMatch,
  cycle: number,
  innings: 1 | 2,
  balls: CanonicalBall[],
): {
  facts: CompletedInningsFacts;
  batters: ReconstructedBatter[];
  bowlers: ReconstructedBowler[];
  overs: Array<{ over: number; runs: number; wickets: number; legalBalls: number; extras: number }>;
  powerplay: { runs: number; wickets: number; legalBalls: number; overs: string } | null;
} {
  const lastBall = balls[balls.length - 1]!;
  const firstBall = balls[0]!;

  // Determine batting/bowling teams accurately
  const currentInnState =
    cycle === match.cycle ? match.inningsStats.find((s) => s.innings === innings) : undefined;
  let battingSide: 'home' | 'away';
  if (currentInnState) {
    battingSide = currentInnState.battingTeam;
  } else {
    battingSide = match.teams.home.players.includes(firstBall.batter) ? 'home' : 'away';
  }
  const bowlingSide: 'home' | 'away' = battingSide === 'home' ? 'away' : 'home';
  const battingTeam = match.teams[battingSide].name;
  const bowlingTeam = match.teams[bowlingSide].name;

  const batterMap = new Map<string, ReconstructedBatter>();
  const bowlerMap = new Map<string, ReconstructedBowler>();
  const overMap = new Map<
    number,
    { over: number; runs: number; wickets: number; legalBalls: number; extras: number }
  >();

  let extras = 0;
  let fours = 0;
  let sixes = 0;
  let legalDotBalls = 0;
  let legalBalls = 0;
  let totalRuns = 0;
  let totalWickets = 0;

  let ppRuns = 0;
  let ppWickets = 0;
  let ppLegalBalls = 0;
  let hasPowerplay = false;

  for (const b of balls) {
    const ballTotal = b.battingRuns + b.extras;
    totalRuns += ballTotal;
    extras += b.extras;
    if (b.isLegal) {
      legalBalls += 1;
      if (b.battingRuns === 0 && b.extras === 0) {
        legalDotBalls += 1;
      }
    }
    if (b.battingRuns === 4) fours += 1;
    if (b.battingRuns === 6) sixes += 1;
    if (b.wicket.isWicket) totalWickets += 1;

    // Batter stats
    const bat = batterMap.get(b.batter) ?? { name: b.batter, runs: 0, balls: 0, fours: 0, sixes: 0 };
    bat.runs += b.battingRuns;
    if (b.extraType !== 'wide') bat.balls += 1;
    if (b.battingRuns === 4) bat.fours += 1;
    if (b.battingRuns === 6) bat.sixes += 1;
    batterMap.set(b.batter, bat);

    // Bowler stats
    const bowl = bowlerMap.get(b.bowler) ?? {
      name: b.bowler,
      legalBalls: 0,
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
    };
    bowl.runsConceded += ballTotal;
    if (b.isLegal) bowl.legalBalls += 1;
    if (b.extraType === 'wide') bowl.wides += 1;
    if (b.extraType === 'no_ball') bowl.noBalls += 1;
    if (b.wicket.isWicket && b.wicket.kind !== 'run_out') {
      bowl.wickets += 1;
    }
    bowlerMap.set(b.bowler, bowl);

    // Over stats
    const ov = overMap.get(b.over) ?? {
      over: b.over,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      extras: 0,
    };
    ov.runs += ballTotal;
    if (b.wicket.isWicket) ov.wickets += 1;
    if (b.isLegal) ov.legalBalls += 1;
    ov.extras += b.extras;
    overMap.set(b.over, ov);

    if (b.over >= 1 && b.over <= 6) {
      hasPowerplay = true;
      ppRuns += ballTotal;
      if (b.wicket.isWicket) ppWickets += 1;
      if (b.isLegal) ppLegalBalls += 1;
    }
  }

  // Prefer authoritative Match inningsStats totals for current cycle when present
  const finalRuns = currentInnState ? currentInnState.runs : lastBall.scoreSnapshot.runs;
  const finalWickets = currentInnState ? currentInnState.wickets : lastBall.scoreSnapshot.wickets;
  const finalLegalBalls = currentInnState ? currentInnState.legalBalls : lastBall.scoreSnapshot.legalBalls;
  const target = innings === 2 ? lastBall.scoreSnapshot.target : null;

  let result: string | null = null;
  if (cycle === match.cycle && innings === 2 && match.result) {
    result = match.result;
  } else if (innings === 2 && target !== null) {
    if (finalRuns >= target) {
      const wktsLeft = 10 - finalWickets;
      result = `${battingTeam} won by ${wktsLeft} ${wktsLeft === 1 ? 'wicket' : 'wickets'}`;
    } else if (finalRuns === target - 1) {
      result = 'Match tied';
    } else {
      const runsMargin = target - 1 - finalRuns;
      result = `${bowlingTeam} won by ${runsMargin} ${runsMargin === 1 ? 'run' : 'runs'}`;
    }
  }

  const batters = currentInnState
    ? currentInnState.batters.map((b) => ({
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
      }))
    : Array.from(batterMap.values());

  const bowlers = currentInnState
    ? currentInnState.bowlers.map((bw) => ({ ...bw }))
    : Array.from(bowlerMap.values());

  // Reconcile runs/wickets if ball sum differs only in degenerate seeded fixtures
  const effectiveRuns = finalRuns ?? totalRuns;
  const effectiveWickets = finalWickets ?? totalWickets;
  const effectiveLegalBalls = finalLegalBalls ?? legalBalls;
  const dotBallPercentage =
    legalBalls > 0 ? Number(((legalDotBalls / legalBalls) * 100).toFixed(1)) : 0;

  return {
    facts: {
      matchId: match.matchId,
      cycle,
      innings,
      finalSeq: lastBall.seq,
      battingTeam,
      bowlingTeam,
      runs: effectiveRuns,
      wickets: effectiveWickets,
      legalBalls: effectiveLegalBalls,
      overs: formatOvers(effectiveLegalBalls),
      runRate: calculateRunRate(effectiveRuns, effectiveLegalBalls),
      extras,
      fours,
      sixes,
      dotBallPercentage,
      target,
      result,
    },
    batters,
    bowlers,
    overs: Array.from(overMap.values()).sort((a, b) => a.over - b.over),
    powerplay: hasPowerplay
      ? {
          runs: ppRuns,
          wickets: ppWickets,
          legalBalls: ppLegalBalls,
          overs: formatOvers(ppLegalBalls),
        }
      : null,
  };
}

export async function buildCompletedInningsHighlights(
  match: IMatch,
  cycle: number,
  innings: 1 | 2,
): Promise<{
  facts: CompletedInningsFacts;
  candidates: SummaryHighlightCandidate[];
  candidateMap: Map<string, SummaryHighlightCandidate>;
}> {
  if (cycle < 1 || cycle > match.cycle) {
    throw new HttpError(
      404,
      `Historical data for Innings ${innings} in cycle ${cycle} is not available`,
    );
  }

  if (cycle === match.cycle && !isCurrentCycleInningsCompleted(match, innings)) {
    throw new HttpError(409, `Innings ${innings} in cycle ${cycle} is still in progress`);
  }

  const query: Record<string, unknown> = {
    matchId: match.matchId,
    cycle,
    innings,
    seq: { $lte: match.lastSeq },
  };

  const rawBalls = await Ball.find(query).sort({ seq: 1 }).lean();
  if (rawBalls.length === 0) {
    throw new HttpError(
      404,
      `No deliveries recorded for Innings ${innings} in cycle ${cycle}`,
    );
  }

  const canonicalBalls = rawBalls.map((b) => serializeBall(b));

  // Verify historical cycle innings is genuinely complete (not an interrupted/partial cycle)
  if (cycle < match.cycle) {
    const lastSnap = canonicalBalls[canonicalBalls.length - 1]!.scoreSnapshot;
    if (innings === 1) {
      const hasInn2 = await Ball.exists({
        matchId: match.matchId,
        cycle,
        innings: 2,
        seq: { $lte: match.lastSeq },
      });
      if (!hasInn2 && lastSnap.legalBalls < 120 && lastSnap.wickets < 10) {
        throw new HttpError(409, `Innings 1 in cycle ${cycle} is incomplete`);
      }
    } else {
      const chased = lastSnap.target !== null && lastSnap.runs >= lastSnap.target;
      if (!chased && lastSnap.legalBalls < 120 && lastSnap.wickets < 10) {
        throw new HttpError(409, `Innings 2 in cycle ${cycle} is incomplete`);
      }
    }
  }
  const { facts, batters, bowlers, overs, powerplay } = reconstructFromBalls(
    match,
    cycle,
    innings,
    canonicalBalls,
  );

  const candidates: SummaryHighlightCandidate[] = [];

  // 1. Final innings total (always present)
  candidates.push({
    id: 'final_total',
    category: 'innings',
    title: 'Innings Total',
    text: `${facts.battingTeam} finished on ${facts.runs}/${facts.wickets} in ${facts.overs} overs (RR ${facts.runRate})${facts.target !== null ? ` chasing ${facts.target}` : ''}.`,
    source: `Innings ${innings} Summary`,
    priority: 85,
  });

  // 2. Chase / Match result (when Innings 2 has result)
  if (facts.result) {
    candidates.push({
      id: 'chase_outcome',
      category: 'chase',
      title: 'Match Outcome',
      text: `${facts.result}${facts.target !== null ? ` (target ${facts.target}, ${facts.runs}/${facts.wickets} in ${facts.overs} ov)` : ''}.`,
      source: 'Match Result',
      priority: 100,
    });
  }

  // 3. Leading batting performance (handles 0 runs and tied leaders)
  const sortedBatters = [...batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const topBatter = sortedBatters[0];
  if (topBatter && topBatter.runs > 0) {
    const tiedBatters = sortedBatters.filter((b) => b.runs === topBatter.runs);
    const label = tiedBatters
      .map((b) => {
        const sr = b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(2)) : 0;
        return `${b.name} (${b.runs} off ${b.balls}b, SR ${sr})`;
      })
      .join(', ');
    candidates.push({
      id: 'top_batter',
      category: 'batting',
      title: tiedBatters.length > 1 ? 'Joint Leading Batters' : 'Leading Batter',
      text: `${label} led the ${facts.battingTeam} batting effort.`,
      source: `Innings ${innings} Batting Scorecard`,
      priority: 95,
    });
  } else {
    candidates.push({
      id: 'top_batter',
      category: 'batting',
      title: 'Batting Summary',
      text: `No batting runs were scored off the bat for ${facts.battingTeam} (${facts.extras} extras).`,
      source: `Innings ${innings} Batting Scorecard`,
      priority: 65,
    });
  }

  // 4. Leading bowling performance (handles 0 wickets and tied leaders)
  const activeBowlers = bowlers.filter(
    (bw) => bw.legalBalls > 0 || bw.wides > 0 || bw.noBalls > 0 || bw.runsConceded > 0 || bw.wickets > 0,
  );
  const wicketTakers = activeBowlers
    .filter((bw) => bw.wickets > 0)
    .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);
  if (wicketTakers.length > 0) {
    const maxWkts = wicketTakers[0]!.wickets;
    const tiedBowlers = wicketTakers.filter((bw) => bw.wickets === maxWkts);
    const label = tiedBowlers
      .map((bw) => {
        const econ = bw.legalBalls > 0 ? calculateRunRate(bw.runsConceded, bw.legalBalls) : 0;
        return `${bw.name} (${bw.wickets}/${bw.runsConceded} in ${formatOvers(bw.legalBalls)} ov, Econ ${econ})`;
      })
      .join(', ');
    candidates.push({
      id: 'top_bowler',
      category: 'bowling',
      title: tiedBowlers.length > 1 ? 'Joint Leading Bowlers' : 'Leading Bowler',
      text: `${label} spearheaded the ${facts.bowlingTeam} attack.`,
      source: `Innings ${innings} Bowling Scorecard`,
      priority: 94,
    });
  } else {
    candidates.push({
      id: 'top_bowler',
      category: 'bowling',
      title: 'Bowling Discipline',
      text: `${facts.bowlingTeam} conceded ${facts.runs} runs without taking a bowler-credited wicket (${facts.dotBallPercentage}% dot balls).`,
      source: `Innings ${innings} Bowling Scorecard`,
      priority: 72,
    });
  }

  // 5. Highest-scoring over
  if (overs.length > 0) {
    const bestOver = [...overs].sort((a, b) => b.runs - a.runs || a.over - b.over)[0]!;
    const partialSuffix = bestOver.legalBalls < 6 ? ', partial over' : '';
    candidates.push({
      id: 'highest_over',
      category: 'over',
      title: 'Highest-Scoring Over',
      text: `Over ${bestOver.over} produced ${plural(bestOver.runs, 'run')}${bestOver.wickets > 0 ? ` and ${plural(bestOver.wickets, 'wicket')}` : ''} (${plural(bestOver.legalBalls, 'legal ball')}${partialSuffix}).`,
      source: `Innings ${innings} Over ${bestOver.over}`,
      priority: 78,
    });

    // 6. Wicket-heavy over (if any wickets fell)
    const wicketOvers = overs.filter((o) => o.wickets > 0).sort((a, b) => b.wickets - a.wickets || a.runs - b.runs || a.over - b.over);
    if (wicketOvers.length > 0 && wicketOvers[0]!.over !== bestOver.over) {
      const wOv = wicketOvers[0]!;
      candidates.push({
        id: 'wicket_over',
        category: 'over',
        title: 'Key Breakthrough Over',
        text: `Over ${wOv.over} saw ${plural(wOv.wickets, 'wicket')} fall for ${plural(wOv.runs, 'run')}.`,
        source: `Innings ${innings} Over ${wOv.over}`,
        priority: 80,
      });
    }
  }

  // 7. Boundary & dot-ball breakdown
  candidates.push({
    id: 'boundary_profile',
    category: 'innings',
    title: 'Scoring Profile',
    text: `${facts.battingTeam} hit ${plural(facts.fours, 'four')} and ${plural(facts.sixes, 'six', 'sixes')}, with ${plural(facts.extras, 'extra')} and ${facts.dotBallPercentage}% legal dot balls.`,
    source: `Innings ${innings} Analytics`,
    priority: 70,
  });

  // 8. Powerplay summary
  if (powerplay) {
    candidates.push({
      id: 'powerplay',
      category: 'powerplay',
      title: 'Powerplay Phase',
      text: `In the powerplay (overs 1–6), ${facts.battingTeam} scored ${powerplay.runs}/${powerplay.wickets} in ${powerplay.overs} overs.`,
      source: `Innings ${innings} Powerplay`,
      priority: 75,
    });
  }

  const candidateMap = new Map<string, SummaryHighlightCandidate>();
  for (const c of candidates) {
    candidateMap.set(c.id, c);
  }

  return { facts, candidates, candidateMap };
}
