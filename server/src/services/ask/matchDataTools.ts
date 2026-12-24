import { z } from 'zod';
import { HttpError } from '../../middleware/errorHandler.js';
import { Ball } from '../../models/Ball.js';
import type { IMatch } from '../../models/Match.js';
import {
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
} from '../cricketEngine.js';
import { serializeBall, type CanonicalBall } from '../matchSerializer.js';
import type { AskToolName } from './ask.types.js';

export const TOOL_ARG_SCHEMAS: Record<AskToolName, z.ZodType<Record<string, unknown>>> = {
  getMatchOverview: z.object({}).strict(),
  getBattingStats: z
    .object({
      innings: z.union([z.literal(1), z.literal(2)]).optional(),
      sortBy: z.enum(['runs', 'sixes', 'fours', 'strikeRate']).optional(),
      limit: z.number().int().min(1).max(11).optional(),
    })
    .strict(),
  getBowlingStats: z
    .object({
      innings: z.union([z.literal(1), z.literal(2)]).optional(),
      sortBy: z.enum(['wickets', 'economy']).optional(),
      limit: z.number().int().min(1).max(11).optional(),
    })
    .strict(),
  getPlayerStats: z
    .object({
      playerName: z.string().trim().min(1).max(60),
      innings: z.union([z.literal(1), z.literal(2)]).optional(),
      requestedStat: z
        .enum(['runs', 'boundaries', 'strikeRate', 'economy', 'wickets'])
        .optional(),
    })
    .strict(),
  getRecentDeliveries: z
    .object({
      limit: z.number().int().min(1).max(20).optional(),
    })
    .strict(),
  getOverSummary: z
    .object({
      innings: z.union([z.literal(1), z.literal(2)]).optional(),
      over: z.number().int().min(1).max(20).optional(),
      lastNOvers: z.number().int().min(1).max(20).optional(),
      overMode: z.enum(['specific', 'last_completed', 'current', 'last_n']).optional(),
    })
    .strict(),
  getChaseSituation: z.object({}).strict(),
  getMatchResult: z.object({}).strict(),
  getInningsStats: z
    .object({
      innings: z.union([z.literal(1), z.literal(2)]).optional(),
    })
    .strict(),
  getTeamComparison: z.object({}).strict(),
};

export type ToolExecutionResult =
  | { kind: 'match_overview'; match: IMatch }
  | {
      kind: 'batting_stats';
      innings: 1 | 2;
      teamName: string;
      sortBy: 'runs' | 'sixes' | 'fours' | 'strikeRate';
      batters: Array<{
        name: string;
        runs: number;
        balls: number;
        fours: number;
        sixes: number;
        strikeRate: number;
        out: boolean;
        dismissal: string | null;
      }>;
    }
  | {
      kind: 'bowling_stats';
      innings: 1 | 2;
      teamName: string;
      sortBy: 'wickets' | 'economy';
      bowlers: Array<{
        name: string;
        overs: string;
        legalBalls: number;
        runsConceded: number;
        wickets: number;
        economy: number;
        wides: number;
        noBalls: number;
      }>;
    }
  | {
      kind: 'player_stats';
      query: string;
      matchedName: string | null;
      ambiguousMatches: string[];
      requestedStat?: 'runs' | 'boundaries' | 'strikeRate' | 'economy' | 'wickets';
      batting: Array<{
        innings: 1 | 2;
        runs: number;
        balls: number;
        fours: number;
        sixes: number;
        strikeRate: number;
        out: boolean;
        dismissal: string | null;
      }>;
      bowling: Array<{
        innings: 1 | 2;
        overs: string;
        runsConceded: number;
        wickets: number;
        economy: number;
        wides: number;
        noBalls: number;
      }>;
    }
  | {
      kind: 'recent_deliveries';
      balls: CanonicalBall[];
    }
  | {
      kind: 'over_summary';
      innings: 1 | 2;
      overMode: 'specific' | 'last_completed' | 'current' | 'last_n';
      overs: Array<{
        over: number;
        runs: number;
        wickets: number;
        legalBalls: number;
        extras: number;
      }>;
      requestedOver: number | null;
      lastNOvers: number | null;
      noCompletedOvers: boolean;
      isCurrentInProgress: boolean;
      isPartialEnd: boolean;
    }
  | {
      kind: 'chase_situation';
      match: IMatch;
      runsRequired: number | null;
      ballsRemaining: number | null;
      requiredRunRate: number | null;
    }
  | {
      kind: 'match_result';
      match: IMatch;
    }
  | {
      kind: 'innings_stats';
      innings: 1 | 2;
      teamName: string;
      runs: number;
      wickets: number;
      legalBalls: number;
      overs: string;
      runRate: number;
      fours: number;
      sixes: number;
      extras: number;
    }
  | {
      kind: 'team_comparison';
      inningsList: Array<{
        innings: 1 | 2;
        teamName: string;
        runs: number;
        wickets: number;
        overs: string;
        runRate: number;
      }>;
    };

export function validateToolCall(
  tool: string,
  args: unknown,
): { tool: AskToolName; args: Record<string, unknown> } {
  if (!(tool in TOOL_ARG_SCHEMAS)) {
    throw new HttpError(400, `Unsupported retrieval tool "${tool}"`);
  }
  const typedTool = tool as AskToolName;
  const schema = TOOL_ARG_SCHEMAS[typedTool];
  const parsed = schema.safeParse(args ?? {});
  if (!parsed.success) {
    throw new HttpError(400, `Invalid arguments for tool "${tool}"`);
  }
  return { tool: typedTool, args: parsed.data };
}

function getTeamName(match: IMatch, side: 'home' | 'away'): string {
  return match.teams[side].name;
}

async function fetchSnapshotBalls(
  match: IMatch,
  filter: Record<string, unknown>,
  limit = 150,
): Promise<CanonicalBall[]> {
  const rawDocs = await Ball.find({
    matchId: match.matchId,
    cycle: match.cycle,
    seq: { $lte: match.lastSeq },
    ...filter,
  })
    .sort({ seq: -1 })
    .limit(limit)
    .lean();

  return rawDocs.reverse().map((doc) => serializeBall(doc));
}

export async function executeWhitelistedTool(
  match: IMatch,
  tool: AskToolName,
  rawArgs: Record<string, unknown>,
): Promise<ToolExecutionResult> {
  const { args } = validateToolCall(tool, rawArgs);

  switch (tool) {
    case 'getMatchOverview':
      return { kind: 'match_overview', match };

    case 'getBattingStats': {
      const innings = (args.innings as 1 | 2 | undefined) ?? match.currentInnings;
      const sortBy = (args.sortBy as 'runs' | 'sixes' | 'fours' | 'strikeRate' | undefined) ?? 'runs';
      const limit = (args.limit as number | undefined) ?? 11;
      const innState = match.inningsStats.find((s) => s.innings === innings);
      const teamSide = innState
        ? innState.battingTeam
        : innings === match.currentInnings
          ? match.battingTeam
          : match.bowlingTeam;
      const teamName = getTeamName(match, teamSide);

      const batters = (innState?.batters ?? [])
        .map((b) => ({
          name: b.name,
          runs: b.runs,
          balls: b.balls,
          fours: b.fours,
          sixes: b.sixes,
          strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(2)) : 0,
          out: b.out,
          dismissal: b.dismissal,
        }))
        .sort((a, b) => {
          if (sortBy === 'sixes') return b.sixes - a.sixes || b.runs - a.runs;
          if (sortBy === 'fours') return b.fours - a.fours || b.runs - a.runs;
          if (sortBy === 'strikeRate') return b.strikeRate - a.strikeRate || b.runs - a.runs;
          return b.runs - a.runs || a.balls - b.balls;
        })
        .slice(0, limit);

      return { kind: 'batting_stats', innings, teamName, sortBy, batters };
    }

    case 'getBowlingStats': {
      const innings = (args.innings as 1 | 2 | undefined) ?? match.currentInnings;
      const sortBy = (args.sortBy as 'wickets' | 'economy' | undefined) ?? 'wickets';
      const limit = (args.limit as number | undefined) ?? 11;
      const innState = match.inningsStats.find((s) => s.innings === innings);
      const teamSide = innState
        ? innState.bowlingTeam
        : innings === match.currentInnings
          ? match.bowlingTeam
          : match.battingTeam;
      const teamName = getTeamName(match, teamSide);

      const bowlers = (innState?.bowlers ?? [])
        .map((bw) => ({
          name: bw.name,
          overs: formatOvers(bw.legalBalls),
          legalBalls: bw.legalBalls,
          runsConceded: bw.runsConceded,
          wickets: bw.wickets,
          economy: bw.legalBalls > 0 ? calculateRunRate(bw.runsConceded, bw.legalBalls) : 0,
          wides: bw.wides,
          noBalls: bw.noBalls,
        }))
        .sort((a, b) => {
          if (sortBy === 'economy') {
            return a.economy - b.economy || b.wickets - a.wickets;
          }
          return b.wickets - a.wickets || a.runsConceded - b.runsConceded;
        })
        .slice(0, limit);

      return { kind: 'bowling_stats', innings, teamName, sortBy, bowlers };
    }

    case 'getPlayerStats': {
      const query = String(args.playerName).trim();
      const requestedStat = args.requestedStat as
        | 'runs'
        | 'boundaries'
        | 'strikeRate'
        | 'economy'
        | 'wickets'
        | undefined;
      const lower = query.toLowerCase();
      const allPlayers = [...match.teams.home.players, ...match.teams.away.players];
      const exactMatches = allPlayers.filter((p) => p.toLowerCase() === lower);
      const partialMatches =
        exactMatches.length > 0
          ? exactMatches
          : allPlayers.filter((p) => p.toLowerCase().includes(lower));

      if (partialMatches.length !== 1) {
        return {
          kind: 'player_stats',
          query,
          matchedName: null,
          ambiguousMatches: partialMatches,
          batting: [],
          bowling: [],
        };
      }

      const matchedName = partialMatches[0]!;
      const targetInnings = args.innings as 1 | 2 | undefined;
      const inningsList = match.inningsStats.filter((s) =>
        targetInnings ? s.innings === targetInnings : true,
      );

      const batting = inningsList
        .map((inn) => {
          const stat = inn.batters.find((b) => b.name === matchedName);
          if (!stat) return null;
          return {
            innings: inn.innings,
            runs: stat.runs,
            balls: stat.balls,
            fours: stat.fours,
            sixes: stat.sixes,
            strikeRate: stat.balls > 0 ? Number(((stat.runs / stat.balls) * 100).toFixed(2)) : 0,
            out: stat.out,
            dismissal: stat.dismissal,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const bowling = inningsList
        .map((inn) => {
          const stat = inn.bowlers.find((bw) => bw.name === matchedName);
          if (!stat) return null;
          return {
            innings: inn.innings,
            overs: formatOvers(stat.legalBalls),
            runsConceded: stat.runsConceded,
            wickets: stat.wickets,
            economy: stat.legalBalls > 0 ? calculateRunRate(stat.runsConceded, stat.legalBalls) : 0,
            wides: stat.wides,
            noBalls: stat.noBalls,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      return {
        kind: 'player_stats',
        query,
        matchedName,
        ambiguousMatches: [],
        requestedStat,
        batting,
        bowling,
      };
    }

    case 'getRecentDeliveries': {
      const limit = (args.limit as number | undefined) ?? 6;
      const balls = await fetchSnapshotBalls(match, {}, limit);
      return { kind: 'recent_deliveries', balls };
    }

    case 'getOverSummary': {
      const innings = (args.innings as 1 | 2 | undefined) ?? match.currentInnings;
      const requestedOver = (args.over as number | undefined) ?? null;
      const lastNOvers = (args.lastNOvers as number | undefined) ?? null;
      const overMode =
        (args.overMode as 'specific' | 'last_completed' | 'current' | 'last_n' | undefined) ??
        (requestedOver !== null ? 'specific' : lastNOvers === 1 ? 'last_completed' : 'last_n');

      const innState = match.inningsStats.find((s) => s.innings === innings);
      const innLegalBalls = innState
        ? innState.legalBalls
        : innings === match.currentInnings
          ? match.legalBalls
          : 0;
      const innWickets = innState
        ? innState.wickets
        : innings === match.currentInnings
          ? match.wickets
          : 0;
      const inningsEnded =
        innings < match.currentInnings ||
        innLegalBalls >= 120 ||
        innWickets >= 10 ||
        (innings === 2 && match.status === 'completed');
      const completedOversCount = Math.floor(innLegalBalls / 6);

      const filter: Record<string, unknown> = { innings };
      if (overMode === 'specific' && requestedOver !== null) {
        filter.over = requestedOver;
      }

      const balls = await fetchSnapshotBalls(match, filter, 250);
      const byOver = new Map<
        number,
        { over: number; runs: number; wickets: number; legalBalls: number; extras: number }
      >();

      for (const b of balls) {
        const entry = byOver.get(b.over) ?? {
          over: b.over,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          extras: 0,
        };
        entry.runs += b.battingRuns + b.extras;
        if (b.wicket.isWicket) entry.wickets += 1;
        if (b.isLegal) entry.legalBalls += 1;
        entry.extras += b.extras;
        byOver.set(b.over, entry);
      }

      const allOvers = Array.from(byOver.values()).sort((a, b) => a.over - b.over);

      if (overMode === 'last_completed') {
        if (completedOversCount === 0) {
          const inProgress = allOvers.find((o) => o.over === 1) ?? null;
          return {
            kind: 'over_summary',
            innings,
            overMode,
            overs: inProgress ? [inProgress] : [],
            requestedOver: null,
            lastNOvers: 1,
            noCompletedOvers: true,
            isCurrentInProgress: inProgress !== null && !inningsEnded,
            isPartialEnd: inProgress !== null && inningsEnded,
          };
        }
        const completedOver = allOvers.find((o) => o.over === completedOversCount) ?? null;
        return {
          kind: 'over_summary',
          innings,
          overMode,
          overs: completedOver ? [completedOver] : [],
          requestedOver: completedOversCount,
          lastNOvers: 1,
          noCompletedOvers: false,
          isCurrentInProgress: false,
          isPartialEnd: false,
        };
      }

      if (overMode === 'current') {
        const currentOverNum =
          inningsEnded && innLegalBalls % 6 === 0
            ? Math.max(1, completedOversCount)
            : Math.min(20, completedOversCount + 1);
        const currentOver = allOvers.find((o) => o.over === currentOverNum) ?? null;
        const partialEnd = inningsEnded && innLegalBalls % 6 !== 0;
        const inProgress = currentOver !== null && !inningsEnded;
        return {
          kind: 'over_summary',
          innings,
          overMode,
          overs: currentOver ? [currentOver] : [],
          requestedOver: currentOverNum,
          lastNOvers: 1,
          noCompletedOvers: false,
          isCurrentInProgress: inProgress,
          isPartialEnd: partialEnd,
        };
      }

      let overs = allOvers;
      if (lastNOvers !== null && overs.length > lastNOvers) {
        overs = overs.slice(overs.length - lastNOvers);
      }

      const lastShown = overs[overs.length - 1];
      const partialEnd =
        Boolean(lastShown) && inningsEnded && lastShown!.legalBalls > 0 && lastShown!.legalBalls < 6;
      const inProgress =
        Boolean(lastShown) && !inningsEnded && lastShown!.over === completedOversCount + 1;

      return {
        kind: 'over_summary',
        innings,
        overMode,
        overs,
        requestedOver,
        lastNOvers,
        noCompletedOvers: false,
        isCurrentInProgress: inProgress,
        isPartialEnd: partialEnd,
      };
    }

    case 'getChaseSituation': {
      const isChase = match.currentInnings === 2 && match.target !== null;
      const runsRequired = isChase ? Math.max(0, match.target! - match.totalRuns) : null;
      const ballsRemaining = isChase ? Math.max(0, 120 - match.legalBalls) : null;
      const requiredRunRate = isChase
        ? calculateRequiredRunRate(match.target, match.totalRuns, match.legalBalls)
        : null;
      return { kind: 'chase_situation', match, runsRequired, ballsRemaining, requiredRunRate };
    }

    case 'getMatchResult':
      return { kind: 'match_result', match };

    case 'getInningsStats': {
      const innings = (args.innings as 1 | 2 | undefined) ?? match.currentInnings;
      const innState = match.inningsStats.find((s) => s.innings === innings);
      const runs = innState ? innState.runs : innings === match.currentInnings ? match.totalRuns : 0;
      const wickets = innState ? innState.wickets : innings === match.currentInnings ? match.wickets : 0;
      const legalBalls = innState
        ? innState.legalBalls
        : innings === match.currentInnings
          ? match.legalBalls
          : 0;
      const teamSide = innState
        ? innState.battingTeam
        : innings === match.currentInnings
          ? match.battingTeam
          : match.bowlingTeam;
      const teamName = getTeamName(match, teamSide);
      const fours = (innState?.batters ?? []).reduce((s, b) => s + b.fours, 0);
      const sixes = (innState?.batters ?? []).reduce((s, b) => s + b.sixes, 0);
      const batterRuns = (innState?.batters ?? []).reduce((s, b) => s + b.runs, 0);
      const extras = Math.max(0, runs - batterRuns);

      return {
        kind: 'innings_stats',
        innings,
        teamName,
        runs,
        wickets,
        legalBalls,
        overs: formatOvers(legalBalls),
        runRate: calculateRunRate(runs, legalBalls),
        fours,
        sixes,
        extras,
      };
    }

    case 'getTeamComparison': {
      const inningsList = match.inningsStats.map((inn) => ({
        innings: inn.innings,
        teamName: getTeamName(match, inn.battingTeam),
        runs: inn.runs,
        wickets: inn.wickets,
        overs: formatOvers(inn.legalBalls),
        runRate: calculateRunRate(inn.runs, inn.legalBalls),
      }));
      return { kind: 'team_comparison', inningsList };
    }
  }
}
