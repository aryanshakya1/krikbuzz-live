import { calculateRunRate, formatOvers } from '../cricketEngine.js';
import type { VerifiedFact } from './ask.types.js';
import type { ToolExecutionResult } from './matchDataTools.js';

function plural(count: number, singular: string, pluralWord = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

export interface BuiltFactBundle {
  toolKind: ToolExecutionResult['kind'];
  facts: VerifiedFact[];
  factMap: Map<string, VerifiedFact>;
  mandatoryFactIds: string[];
  sources: string[];
  deterministicAnswer: string;
}

export function buildFactBundle(result: ToolExecutionResult): BuiltFactBundle {
  const facts: VerifiedFact[] = [];
  const mandatoryFactIds: string[] = [];
  const sources = new Set<string>();

  const add = (fact: VerifiedFact) => {
    facts.push(fact);
    sources.add(fact.source);
  };

  let deterministicAnswer = '';

  switch (result.kind) {
    case 'match_overview': {
      const m = result.match;
      const batTeam = m.teams[m.battingTeam].name;
      const bowlTeam = m.teams[m.bowlingTeam].name;
      const overs = formatOvers(m.legalBalls);
      const rr = calculateRunRate(m.totalRuns, m.legalBalls);

      add({ id: 'batting_team', label: 'Batting Team', value: batTeam, source: 'Match' });
      add({ id: 'bowling_team', label: 'Bowling Team', value: bowlTeam, source: 'Match' });
      add({ id: 'innings', label: 'Innings', value: m.currentInnings, source: 'Match' });
      add({ id: 'score', label: 'Score', value: `${m.totalRuns}/${m.wickets}`, source: 'Match' });
      add({ id: 'overs', label: 'Overs', value: overs, unit: 'ov', source: 'Match' });
      add({ id: 'run_rate', label: 'Current Run Rate', value: rr, source: 'Match' });
      add({ id: 'wickets', label: 'Wickets Fallen', value: m.wickets, source: 'Match' });
      add({ id: 'striker', label: 'Striker', value: m.striker, source: 'Match' });
      add({ id: 'non_striker', label: 'Non-Striker', value: m.nonStriker, source: 'Match' });
      add({ id: 'current_bowler', label: 'Current Bowler', value: m.currentBowler, source: 'Match' });
      if (m.target !== null) {
        add({ id: 'target', label: 'Target', value: m.target, unit: 'runs', source: 'Match' });
      }
      if (m.result) {
        add({ id: 'match_result', label: 'Result', value: m.result, source: 'Match' });
      }
      mandatoryFactIds.push('score', 'overs', 'run_rate');

      deterministicAnswer = `${batTeam} are ${m.totalRuns}/${m.wickets} in ${overs} overs (Innings ${m.currentInnings}, CRR ${rr}) against ${bowlTeam}.${m.target !== null ? ` Target: ${m.target}.` : ''}${m.result ? ` ${m.result}` : ''}`;
      break;
    }

    case 'batting_stats': {
      if (result.batters.length === 0) {
        deterministicAnswer = `No batting statistics are recorded yet for Innings ${result.innings}.`;
        add({ id: 'innings', label: 'Innings', value: result.innings, source: 'InningsStats' });
        break;
      }

      const top = result.batters[0]!;
      const topMetric =
        result.sortBy === 'sixes'
          ? top.sixes
          : result.sortBy === 'fours'
            ? top.fours
            : result.sortBy === 'strikeRate'
              ? top.strikeRate
              : top.runs;

      const tied = result.batters.filter((b) => {
        const val =
          result.sortBy === 'sixes'
            ? b.sixes
            : result.sortBy === 'fours'
              ? b.fours
              : result.sortBy === 'strikeRate'
                ? b.strikeRate
                : b.runs;
        return val === topMetric;
      });

      result.batters.slice(0, 5).forEach((b, idx) => {
        const prefix = `batter_${idx + 1}`;
        add({ id: `${prefix}_name`, label: `Batter ${idx + 1}`, value: b.name, source: `Innings ${result.innings} Scorecard` });
        add({ id: `${prefix}_runs`, label: `${b.name} Runs`, value: b.runs, unit: 'runs', source: `Innings ${result.innings} Scorecard` });
        add({ id: `${prefix}_balls`, label: `${b.name} Balls`, value: b.balls, unit: 'balls', source: `Innings ${result.innings} Scorecard` });
        add({ id: `${prefix}_fours`, label: `${b.name} Fours`, value: b.fours, source: `Innings ${result.innings} Scorecard` });
        add({ id: `${prefix}_sixes`, label: `${b.name} Sixes`, value: b.sixes, source: `Innings ${result.innings} Scorecard` });
        add({ id: `${prefix}_sr`, label: `${b.name} Strike Rate`, value: b.strikeRate, source: `Innings ${result.innings} Scorecard` });
      });

      const tiedNames = new Set(tied.map((t) => t.name));
      if (topMetric === 0) {
        mandatoryFactIds.push('innings');
      } else {
        result.batters.slice(0, 5).forEach((b, idx) => {
          if (!tiedNames.has(b.name)) return;
          const prefix = `batter_${idx + 1}`;
          const metricSuffix =
            result.sortBy === 'sixes'
              ? '_sixes'
              : result.sortBy === 'fours'
                ? '_fours'
                : result.sortBy === 'strikeRate'
                  ? '_sr'
                  : '_runs';
          mandatoryFactIds.push(`${prefix}_name`, `${prefix}${metricSuffix}`);
        });
      }

      if (result.sortBy === 'sixes') {
        const names = tied.map((b) => `${b.name} (${b.sixes} sixes)`).join(', ');
        deterministicAnswer =
          top.sixes === 0
            ? `No sixes have been hit yet in Innings ${result.innings} (${result.teamName}).`
            : `Most sixes in Innings ${result.innings} (${result.teamName}): ${names}.`;
      } else if (result.sortBy === 'fours') {
        const names = tied.map((b) => `${b.name} (${b.fours} fours)`).join(', ');
        deterministicAnswer =
          top.fours === 0
            ? `No fours have been hit yet in Innings ${result.innings} (${result.teamName}).`
            : `Most fours in Innings ${result.innings} (${result.teamName}): ${names}.`;
      } else if (result.sortBy === 'strikeRate') {
        const names = tied.map((b) => `${b.name} (${b.runs} off ${b.balls} balls, SR ${b.strikeRate})`).join(', ');
        deterministicAnswer =
          top.balls === 0
            ? `No balls have been faced yet in Innings ${result.innings} (${result.teamName}).`
            : `Highest strike rate in Innings ${result.innings} (${result.teamName}): ${names}.`;
      } else {
        const names = tied.map((b) => `${b.name} (${b.runs} off ${b.balls} balls, SR ${b.strikeRate})`).join(', ');
        deterministicAnswer =
          top.runs === 0
            ? `No batting runs have been scored yet in Innings ${result.innings} (${result.teamName}).`
            : `Top scorer in Innings ${result.innings} (${result.teamName}): ${names}.`;
      }
      break;
    }

    case 'bowling_stats': {
      const activeBowlers = result.bowlers.filter(
        (bw) => bw.legalBalls > 0 || bw.wides > 0 || bw.noBalls > 0 || bw.runsConceded > 0 || bw.wickets > 0,
      );
      if (activeBowlers.length === 0) {
        deterministicAnswer = `No bowling figures are recorded yet for Innings ${result.innings}.`;
        add({ id: 'innings', label: 'Innings', value: result.innings, source: 'InningsStats' });
        mandatoryFactIds.push('innings');
        break;
      }

      if (result.sortBy === 'wickets' && activeBowlers.every((bw) => bw.wickets === 0)) {
        deterministicAnswer = `No bowler has taken a wicket in Innings ${result.innings} yet.`;
        add({ id: 'innings', label: 'Innings', value: result.innings, source: 'InningsStats' });
        mandatoryFactIds.push('innings');
        break;
      }

      const eligibleBowlers =
        result.sortBy === 'economy'
          ? activeBowlers.filter((bw) => bw.legalBalls > 0)
          : activeBowlers.filter((bw) => bw.wickets > 0);

      if (eligibleBowlers.length === 0) {
        deterministicAnswer = `No legal deliveries have been bowled in Innings ${result.innings} yet.`;
        add({ id: 'innings', label: 'Innings', value: result.innings, source: 'InningsStats' });
        mandatoryFactIds.push('innings');
        break;
      }

      eligibleBowlers.slice(0, 5).forEach((bw, idx) => {
        const prefix = `bowler_${idx + 1}`;
        add({ id: `${prefix}_name`, label: `Bowler ${idx + 1}`, value: bw.name, source: `Innings ${result.innings} Bowling` });
        add({ id: `${prefix}_wickets`, label: `${bw.name} Wickets`, value: bw.wickets, source: `Innings ${result.innings} Bowling` });
        add({ id: `${prefix}_runs`, label: `${bw.name} Runs Conceded`, value: bw.runsConceded, unit: 'runs', source: `Innings ${result.innings} Bowling` });
        add({ id: `${prefix}_overs`, label: `${bw.name} Overs`, value: bw.overs, unit: 'ov', source: `Innings ${result.innings} Bowling` });
        add({ id: `${prefix}_economy`, label: `${bw.name} Economy`, value: bw.economy, source: `Innings ${result.innings} Bowling` });
      });

      const top = eligibleBowlers[0]!;
      const tied = eligibleBowlers.filter((bw) =>
        result.sortBy === 'economy' ? bw.economy === top.economy : bw.wickets === top.wickets,
      );
      const tiedBowlerNames = new Set(tied.map((t) => t.name));
      eligibleBowlers.slice(0, 5).forEach((bw, idx) => {
        if (!tiedBowlerNames.has(bw.name)) return;
        const prefix = `bowler_${idx + 1}`;
        mandatoryFactIds.push(
          `${prefix}_name`,
          `${prefix}_wickets`,
          `${prefix}_runs`,
          `${prefix}_overs`,
          `${prefix}_economy`,
        );
      });
      const summary = tied
        .map((bw) => `${bw.name} (${bw.wickets}/${bw.runsConceded} in ${bw.overs} ov, Econ ${bw.economy})`)
        .join(', ');
      deterministicAnswer =
        result.sortBy === 'economy'
          ? `Best economy in Innings ${result.innings} (${result.teamName}): ${summary}.`
          : `Highest wicket taker in Innings ${result.innings} (${result.teamName}): ${summary}.`;
      break;
    }

    case 'player_stats': {
      if (!result.matchedName) {
        if (result.ambiguousMatches.length > 1) {
          deterministicAnswer = `Multiple players match "${result.query}": ${result.ambiguousMatches.join(', ')}. Please specify the exact player name.`;
        } else {
          deterministicAnswer = `No player matching "${result.query}" was found in the current match rosters.`;
        }
        add({ id: 'player_query', label: 'Player Query', value: result.query, source: 'Match Roster' });
        break;
      }

      add({ id: 'player_name', label: 'Player', value: result.matchedName, source: 'Match Scorecard' });
      mandatoryFactIds.push('player_name');
      const parts: string[] = [];

      for (const b of result.batting) {
        add({ id: `inn${b.innings}_bat_runs`, label: `Innings ${b.innings} Batting Runs`, value: b.runs, unit: 'runs', source: `Innings ${b.innings} Scorecard` });
        add({ id: `inn${b.innings}_bat_balls`, label: `Innings ${b.innings} Balls Faced`, value: b.balls, unit: 'balls', source: `Innings ${b.innings} Scorecard` });
        add({ id: `inn${b.innings}_bat_fours`, label: `Innings ${b.innings} Fours`, value: b.fours, source: `Innings ${b.innings} Scorecard` });
        add({ id: `inn${b.innings}_bat_sixes`, label: `Innings ${b.innings} Sixes`, value: b.sixes, source: `Innings ${b.innings} Scorecard` });
        add({ id: `inn${b.innings}_bat_sr`, label: `Innings ${b.innings} Strike Rate`, value: b.strikeRate, source: `Innings ${b.innings} Scorecard` });
        if (result.requestedStat === 'boundaries') {
          mandatoryFactIds.push(`inn${b.innings}_bat_fours`, `inn${b.innings}_bat_sixes`);
        } else if (result.requestedStat === 'strikeRate') {
          mandatoryFactIds.push(`inn${b.innings}_bat_sr`);
        } else if (result.requestedStat === 'runs') {
          mandatoryFactIds.push(`inn${b.innings}_bat_runs`);
        }
        parts.push(`Batting (Inn ${b.innings}): ${b.runs} (${b.balls}b, ${b.fours}x4, ${b.sixes}x6, SR ${b.strikeRate})`);
      }

      for (const bw of result.bowling) {
        add({ id: `inn${bw.innings}_bowl_wkts`, label: `Innings ${bw.innings} Wickets`, value: bw.wickets, source: `Innings ${bw.innings} Bowling` });
        add({ id: `inn${bw.innings}_bowl_runs`, label: `Innings ${bw.innings} Runs Conceded`, value: bw.runsConceded, unit: 'runs', source: `Innings ${bw.innings} Bowling` });
        add({ id: `inn${bw.innings}_bowl_overs`, label: `Innings ${bw.innings} Overs`, value: bw.overs, unit: 'ov', source: `Innings ${bw.innings} Bowling` });
        add({ id: `inn${bw.innings}_bowl_econ`, label: `Innings ${bw.innings} Economy`, value: bw.economy, source: `Innings ${bw.innings} Bowling` });
        if (result.requestedStat === 'economy') {
          mandatoryFactIds.push(`inn${bw.innings}_bowl_econ`);
        } else if (result.requestedStat === 'wickets') {
          mandatoryFactIds.push(`inn${bw.innings}_bowl_wkts`);
        }
        parts.push(`Bowling (Inn ${bw.innings}): ${bw.wickets}/${bw.runsConceded} in ${bw.overs} ov (Econ ${bw.economy})`);
      }

      deterministicAnswer =
        parts.length > 0
          ? `${result.matchedName} — ${parts.join(' | ')}.`
          : `${result.matchedName} is in the match squad and has not batted or bowled yet.`;
      break;
    }

    case 'recent_deliveries': {
      if (result.balls.length === 0) {
        deterministicAnswer = 'No deliveries have been bowled yet in the current match cycle.';
        add({ id: 'recent_count', label: 'Deliveries', value: 0, source: 'Ball History' });
        break;
      }

      result.balls.forEach((b, idx) => {
        const total = b.battingRuns + b.extras;
        add({
          id: `ball_${idx + 1}`,
          label: `Ov ${Math.max(0, b.over - 1)}.${b.deliveryNumber}`,
          value: `${b.bowler} to ${b.batter}: ${plural(total, 'run')}${b.wicket.isWicket ? ' (WICKET)' : ''}`,
          source: `Ball #${b.seq}`,
        });
      });

      const last = result.balls[result.balls.length - 1]!;
      const totalRuns = result.balls.reduce((s, b) => s + b.battingRuns + b.extras, 0);
      const totalWkts = result.balls.filter((b) => b.wicket.isWicket).length;
      add({ id: 'recent_runs', label: 'Runs in Recent Deliveries', value: totalRuns, unit: 'runs', source: 'Ball History' });
      add({ id: 'recent_wickets', label: 'Wickets in Recent Deliveries', value: totalWkts, source: 'Ball History' });
      mandatoryFactIds.push('recent_runs', 'recent_wickets');
      deterministicAnswer = `Last ${result.balls.length} deliveries: ${plural(totalRuns, 'run')} and ${plural(totalWkts, 'wicket')}. Latest ball (${Math.max(0, last.over - 1)}.${last.deliveryNumber}): ${last.commentary ?? `${last.bowler} to ${last.batter}`}`;
      break;
    }

    case 'over_summary': {
      if (result.overs.length === 0) {
        deterministicAnswer = result.noCompletedOvers
          ? `No over has been completed yet in Innings ${result.innings}.`
          : result.requestedOver !== null
            ? `Over ${result.requestedOver} has not been bowled yet in Innings ${result.innings}.`
            : `No overs have been bowled yet in Innings ${result.innings}.`;
        add({ id: 'innings', label: 'Innings', value: result.innings, source: 'Ball History' });
        mandatoryFactIds.push('innings');
        break;
      }

      const totalRuns = result.overs.reduce((s, o) => s + o.runs, 0);
      const totalWickets = result.overs.reduce((s, o) => s + o.wickets, 0);
      add({ id: 'over_count', label: 'Overs Summarized', value: result.overs.length, source: 'Ball History' });
      add({ id: 'overs_total_runs', label: 'Total Runs', value: totalRuns, unit: 'runs', source: 'Ball History' });
      add({ id: 'overs_total_wickets', label: 'Total Wickets', value: totalWickets, source: 'Ball History' });
      mandatoryFactIds.push('overs_total_runs', 'overs_total_wickets');

      result.overs.forEach((o) => {
        add({
          id: `over_${o.over}_runs`,
          label: `Over ${o.over}`,
          value: `${o.runs} runs, ${o.wickets} wkt (${o.legalBalls} legal balls)`,
          source: `Innings ${result.innings} Over ${o.over}`,
        });
      });

      if (result.noCompletedOvers && result.overs.length === 1) {
        const ov = result.overs[0]!;
        const label = result.isPartialEnd ? 'ended mid-over' : 'in progress';
        deterministicAnswer = `No over has been completed yet in Innings ${result.innings}. Current Over ${ov.over} (${label}): ${plural(ov.runs, 'run')} and ${plural(ov.wickets, 'wicket')} (${plural(ov.extras, 'extra')}, ${plural(ov.legalBalls, 'legal ball')}).`;
      } else if (result.overs.length === 1) {
        const ov = result.overs[0]!;
        const statusNote = result.isPartialEnd
          ? ' (ended mid-over)'
          : result.isCurrentInProgress
            ? ' (in progress)'
            : '';
        deterministicAnswer = `Innings ${result.innings}, Over ${ov.over}${statusNote}: ${plural(ov.runs, 'run')} and ${plural(ov.wickets, 'wicket')} (${plural(ov.extras, 'extra')}, ${plural(ov.legalBalls, 'legal ball')}).`;
      } else {
        const range = `${result.overs[0]!.over}–${result.overs[result.overs.length - 1]!.over}`;
        const statusNote = result.isPartialEnd
          ? ' (final over ended mid-over)'
          : result.isCurrentInProgress
            ? ' (latest over in progress)'
            : '';
        deterministicAnswer = `Innings ${result.innings}, Overs ${range}${statusNote}: ${plural(totalRuns, 'run')} scored and ${plural(totalWickets, 'wicket')} lost across ${plural(result.overs.length, 'over')}.`;
      }
      break;
    }

    case 'chase_situation': {
      const m = result.match;
      if (m.currentInnings !== 2 || m.target === null) {
        add({ id: 'innings', label: 'Innings', value: m.currentInnings, source: 'Match' });
        add({ id: 'score', label: 'Score', value: `${m.totalRuns}/${m.wickets}`, source: 'Match' });
        mandatoryFactIds.push('innings', 'score');
        deterministicAnswer = `The match is currently in Innings 1 (${m.teams[m.battingTeam].name} ${m.totalRuns}/${m.wickets} in ${formatOvers(m.legalBalls)} overs). No chase target has been set yet.`;
        break;
      }

      add({ id: 'target', label: 'Target', value: m.target, unit: 'runs', source: 'Match' });
      add({ id: 'score', label: 'Current Score', value: `${m.totalRuns}/${m.wickets}`, source: 'Match' });
      add({ id: 'runs_required', label: 'Runs Required', value: result.runsRequired ?? 0, unit: 'runs', source: 'Match' });
      add({ id: 'balls_remaining', label: 'Legal Balls Remaining', value: result.ballsRemaining ?? 0, unit: 'balls', source: 'Match' });
      mandatoryFactIds.push('target', 'score', 'runs_required', 'balls_remaining');
      if (result.requiredRunRate !== null) {
        add({ id: 'required_run_rate', label: 'Required Run Rate', value: result.requiredRunRate, source: 'Match' });
      }

      if (m.status === 'completed' && m.result) {
        add({ id: 'match_result', label: 'Result', value: m.result, source: 'Match' });
        mandatoryFactIds.push('match_result');
        deterministicAnswer = m.result;
      } else {
        deterministicAnswer = `${m.teams[m.battingTeam].name} (${m.totalRuns}/${m.wickets}) need ${result.runsRequired ?? 0} runs from ${result.ballsRemaining ?? 0} legal balls to chase ${m.target}${result.requiredRunRate !== null ? ` (RRR ${result.requiredRunRate})` : ''}.`;
      }
      break;
    }

    case 'match_result': {
      const m = result.match;
      add({ id: 'status', label: 'Match Status', value: m.status, source: 'Match' });
      add({ id: 'score', label: 'Current Score', value: `${m.totalRuns}/${m.wickets}`, source: 'Match' });
      add({ id: 'overs', label: 'Overs', value: formatOvers(m.legalBalls), unit: 'ov', source: 'Match' });
      if (m.result) {
        add({ id: 'match_result', label: 'Result', value: m.result, source: 'Match' });
        mandatoryFactIds.push('match_result');
        deterministicAnswer = m.result;
      } else {
        mandatoryFactIds.push('status', 'score', 'overs');
        deterministicAnswer = `The match is still in progress (${m.status.replace('_', ' ')}). ${m.teams[m.battingTeam].name} are ${m.totalRuns}/${m.wickets} in ${formatOvers(m.legalBalls)} overs (Innings ${m.currentInnings}). No final result is available yet.`;
      }
      break;
    }

    case 'innings_stats': {
      add({ id: 'innings', label: 'Innings', value: result.innings, source: 'InningsStats' });
      add({ id: 'team', label: 'Batting Team', value: result.teamName, source: 'InningsStats' });
      add({ id: 'score', label: 'Score', value: `${result.runs}/${result.wickets}`, source: 'InningsStats' });
      add({ id: 'overs', label: 'Overs', value: result.overs, unit: 'ov', source: 'InningsStats' });
      add({ id: 'run_rate', label: 'Run Rate', value: result.runRate, source: 'InningsStats' });
      add({ id: 'fours', label: 'Fours', value: result.fours, source: 'InningsStats' });
      add({ id: 'sixes', label: 'Sixes', value: result.sixes, source: 'InningsStats' });
      add({ id: 'extras', label: 'Extras', value: result.extras, source: 'InningsStats' });
      mandatoryFactIds.push('innings', 'team', 'score', 'overs');
      deterministicAnswer = `Innings ${result.innings} (${result.teamName}): ${result.runs}/${result.wickets} in ${result.overs} overs (RR ${result.runRate}), including ${result.fours} fours, ${result.sixes} sixes, and ${result.extras} extras.`;
      break;
    }

    case 'team_comparison': {
      result.inningsList.forEach((inn) => {
        const id = `inn${inn.innings}_summary`;
        add({
          id,
          label: `Innings ${inn.innings} (${inn.teamName})`,
          value: `${inn.runs}/${inn.wickets} in ${inn.overs} ov (RR ${inn.runRate})`,
          source: `Innings ${inn.innings} Scorecard`,
        });
        mandatoryFactIds.push(id);
      });
      if (result.inningsList.length < 2) {
        deterministicAnswer =
          result.inningsList.length === 1
            ? `Only Innings 1 has started so far: ${result.inningsList[0]!.teamName} ${result.inningsList[0]!.runs}/${result.inningsList[0]!.wickets} in ${result.inningsList[0]!.overs} overs.`
            : 'No innings statistics are available yet.';
      } else {
        const [inn1, inn2] = result.inningsList;
        deterministicAnswer = `Innings 1: ${inn1!.teamName} ${inn1!.runs}/${inn1!.wickets} (${inn1!.overs} ov, RR ${inn1!.runRate}) vs Innings 2: ${inn2!.teamName} ${inn2!.runs}/${inn2!.wickets} (${inn2!.overs} ov, RR ${inn2!.runRate}).`;
      }
      break;
    }
  }

  const factMap = new Map<string, VerifiedFact>();
  for (const f of facts) {
    factMap.set(f.id, f);
  }

  return {
    toolKind: result.kind,
    facts,
    factMap,
    mandatoryFactIds,
    sources: Array.from(sources),
    deterministicAnswer,
  };
}
