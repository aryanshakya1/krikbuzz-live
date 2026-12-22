import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  Clock,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Trophy,
  Zap,
} from 'lucide-react';
import { fetchMatch, fetchMatchBalls } from '../services/api';
import type { BallData, MatchData } from '../types/api';
import { formatCricketBallNotation } from '../utils/cricketNotation';

function formatBallBadge(ball: BallData): { text: string; style: string } {
  if (ball.wicket.isWicket) {
    return {
      text: 'W',
      style: 'bg-[#F43F5E]/20 text-[#F43F5E] border-[#F43F5E]/40',
    };
  }
  if (ball.extraType === 'wide') {
    return {
      text: 'Wd',
      style: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    };
  }
  if (ball.extraType === 'no_ball') {
    return {
      text: ball.battingRuns > 0 ? `${ball.battingRuns}Nb` : 'Nb',
      style: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    };
  }
  if (ball.battingRuns === 4 || ball.battingRuns === 6) {
    return {
      text: String(ball.battingRuns),
      style: 'bg-[#10B981]/20 text-[#10B981] border-[#10B981]/40',
    };
  }
  return {
    text: String(ball.battingRuns),
    style: 'bg-[#172033] text-[#F8FAFC] border-[#1F2937]',
  };
}

function getTeamDisplay(match: MatchData, side: 'home' | 'away') {
  return match.teams[side];
}

export function MatchCentrePage() {
  // Temporary 2.5s polling via TanStack Query; Day 2 replaces this with native WebSockets (/ws).
  const matchQuery = useQuery({
    queryKey: ['match', 'demo'],
    queryFn: () => fetchMatch('demo'),
    refetchInterval: 2500,
  });

  const match = matchQuery.data?.match;
  const sinceSeq = match ? Math.max(0, match.lastSeq - 24) : 0;

  const ballsQuery = useQuery({
    queryKey: ['match-balls', 'demo', sinceSeq],
    queryFn: () => fetchMatchBalls('demo', sinceSeq),
    enabled: Boolean(match),
    refetchInterval: 2500,
  });

  const balls = [...(ballsQuery.data?.balls ?? [])].reverse();

  if (matchQuery.isLoading) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-6 animate-pulse space-y-4">
          <div className="h-4 w-40 bg-[#172033] rounded" />
          <div className="h-10 w-64 bg-[#172033] rounded" />
          <div className="h-4 w-full bg-[#172033] rounded" />
        </div>
      </div>
    );
  }

  if (matchQuery.isError || !match) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
        <div
          role="alert"
          className="rounded-xl border border-[#F43F5E]/30 bg-[#111827] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h1 className="text-base font-semibold text-[#F8FAFC]">
                Unable to load live match data
              </h1>
              <p className="text-sm text-[#94A3B8] mt-1">
                {matchQuery.error instanceof Error
                  ? matchQuery.error.message
                  : 'Check that the backend server and MongoDB are running.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void matchQuery.refetch()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[#172033] hover:bg-[#1F2937] text-[#F8FAFC] border border-[#1F2937] cursor-pointer shrink-0"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const batting = getTeamDisplay(match, match.battingTeam);
  const bowling = getTeamDisplay(match, match.bowlingTeam);
  const activeInnings = match.inningsStats[match.currentInnings - 1];
  const strikerStat = activeInnings?.batters.find((b) => b.name === match.striker);
  const nonStrikerStat = activeInnings?.batters.find((b) => b.name === match.nonStriker);
  const bowlerStat = activeInnings?.bowlers.find((b) => b.name === match.currentBowler);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Live Scoreboard */}
      <section
        aria-labelledby="scoreboard-heading"
        className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1F2937]">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#F43F5E]/15 text-[#F43F5E] border border-[#F43F5E]/30">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F43F5E] animate-pulse" />
              {match.status === 'live'
                ? 'LIVE'
                : match.status === 'innings_break'
                  ? 'INNINGS BREAK'
                  : 'COMPLETED'}
            </span>
            <span className="text-xs text-[#94A3B8] font-medium">
              T20 · Match #{match.cycle} · Innings {match.currentInnings} of 2
            </span>
            {match.freeHit && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-xs font-semibold">
                <Zap className="h-3 w-3" aria-hidden="true" />
                FREE HIT
              </span>
            )}
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8]">
            <Clock className="h-3.5 w-3.5 text-[#3B82F6]" aria-hidden="true" />
            <span>Polling every 2.5s (WS on Day 2)</span>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2 space-y-4">
            <div>
              <p id="scoreboard-heading" className="text-sm text-[#94A3B8] font-medium">
                {batting.name} ({batting.shortName}) vs {bowling.name} ({bowling.shortName})
              </p>
              <div className="mt-2 flex flex-wrap items-baseline gap-3">
                <span className="text-4xl sm:text-5xl font-bold tracking-tight text-[#F8FAFC] tabular-nums font-['Space_Grotesk']">
                  {batting.shortName} {match.totalRuns}/{match.wickets}
                </span>
                <span className="text-lg sm:text-xl text-[#94A3B8] font-medium tabular-nums">
                  ({match.overs} ov)
                </span>
              </div>
            </div>

            {match.result && (
              <div className="rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 px-4 py-2.5 flex items-center gap-2 text-sm text-[#10B981] font-medium">
                <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{match.result}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-4 text-sm">
              <div className="rounded-lg bg-[#172033] border border-[#1F2937] px-3.5 py-2">
                <span className="text-xs text-[#94A3B8] block">Current Run Rate</span>
                <span className="font-semibold tabular-nums text-[#F8FAFC]">
                  {match.runRate.toFixed(2)}
                </span>
              </div>

              {match.target !== null && (
                <>
                  <div className="rounded-lg bg-[#172033] border border-[#1F2937] px-3.5 py-2">
                    <span className="text-xs text-[#94A3B8] block">Target</span>
                    <span className="font-semibold tabular-nums text-[#F8FAFC]">
                      {match.target}
                    </span>
                  </div>
                  <div className="rounded-lg bg-[#172033] border border-[#1F2937] px-3.5 py-2">
                    <span className="text-xs text-[#94A3B8] block">Required Run Rate</span>
                    <span className="font-semibold tabular-nums text-[#3B82F6]">
                      {match.requiredRunRate !== null ? match.requiredRunRate.toFixed(2) : '—'}
                    </span>
                  </div>
                </>
              )}

              <div className="rounded-lg bg-[#172033] border border-[#1F2937] px-3.5 py-2">
                <span className="text-xs text-[#94A3B8] block">Committed Seq</span>
                <span className="font-semibold tabular-nums text-[#10B981]">#{match.lastSeq}</span>
              </div>
            </div>
          </div>

          {/* Batters & Bowler */}
          <div className="rounded-lg border border-[#1F2937] bg-[#172033] p-4 space-y-3 text-sm">
            <div className="flex items-center justify-between text-xs uppercase tracking-wider text-[#94A3B8] font-semibold">
              <span>On Crease</span>
              <TrendingUp className="h-3.5 w-3.5 text-[#10B981]" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#F8FAFC] truncate">{match.striker} *</span>
                <span className="tabular-nums text-[#94A3B8]">
                  {strikerStat ? `${strikerStat.runs} (${strikerStat.balls})` : '0 (0)'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#94A3B8] truncate">{match.nonStriker}</span>
                <span className="tabular-nums text-[#94A3B8]">
                  {nonStrikerStat ? `${nonStrikerStat.runs} (${nonStrikerStat.balls})` : '0 (0)'}
                </span>
              </div>
            </div>
            <div className="pt-2 border-t border-[#1F2937] flex items-center justify-between gap-2">
              <span className="text-[#94A3B8] truncate">Bowler: {match.currentBowler}</span>
              <span className="tabular-nums text-xs text-[#F8FAFC]">
                {bowlerStat
                  ? `${bowlerStat.wickets}/${bowlerStat.runsConceded} (${Math.floor(bowlerStat.legalBalls / 6)}.${bowlerStat.legalBalls % 6})`
                  : '0/0 (0.0)'}
              </span>
            </div>
          </div>
        </div>

        {/* Recent Balls Strip */}
        <div className="mt-5 pt-4 border-t border-[#1F2937] flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-[#94A3B8] mr-1">Recent:</span>
          {match.recentBalls.length === 0 ? (
            <span className="text-xs text-[#64748B]">Waiting for first delivery...</span>
          ) : (
            match.recentBalls.map((b) => (
              <span
                key={b.seq}
                className={`inline-flex items-center justify-center min-w-8 h-8 px-2 rounded-md text-xs font-semibold border tabular-nums ${
                  b.isWicket
                    ? 'bg-[#F43F5E]/20 text-[#F43F5E] border-[#F43F5E]/40'
                    : b.isBoundary
                      ? 'bg-[#10B981]/20 text-[#10B981] border-[#10B981]/40'
                      : 'bg-[#172033] text-[#F8FAFC] border-[#1F2937]'
                }`}
              >
                {b.label}
              </span>
            ))
          )}
        </div>
      </section>

      {/* Ball-by-ball feed */}
      <section
        aria-labelledby="ball-feed-heading"
        className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6"
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#1F2937]">
          <h2 id="ball-feed-heading" className="text-base font-semibold text-[#F8FAFC]">
            Ball-by-Ball Feed
          </h2>
          <span className="text-xs text-[#94A3B8] tabular-nums">
            Showing latest {balls.length} deliveries
          </span>
        </div>

        {ballsQuery.isLoading ? (
          <div className="py-8 text-center text-sm text-[#94A3B8]">Loading deliveries...</div>
        ) : balls.length === 0 ? (
          <div className="py-8 text-center text-sm text-[#94A3B8] flex flex-col items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-[#64748B]" aria-hidden="true" />
            <span>No deliveries recorded yet. Simulator runs every ~2.5 seconds.</span>
          </div>
        ) : (
          <ul className="divide-y divide-[#1F2937]">
            {balls.map((ball) => {
              const badge = formatBallBadge(ball);
              return (
                <li
                  key={ball.seq}
                  className="py-3.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`inline-flex items-center justify-center min-w-9 h-9 px-2 rounded-lg text-xs font-bold border tabular-nums shrink-0 ${badge.style}`}
                    >
                      {badge.text}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[#F8FAFC] font-medium truncate">
                        Ov {formatCricketBallNotation(ball)} · {ball.bowler} to {ball.batter}
                      </p>
                      <p className="text-xs text-[#94A3B8] truncate">
                        {ball.wicket.isWicket
                          ? `OUT (${ball.wicket.kind ?? 'wicket'})`
                          : ball.extraType === 'wide'
                            ? 'Wide ball (+1 extra)'
                            : ball.extraType === 'no_ball'
                              ? `No-ball (+1 extra${ball.battingRuns > 0 ? `, ${ball.battingRuns} runs` : ''})`
                              : `${ball.battingRuns} run${ball.battingRuns === 1 ? '' : 's'}`}
                        {ball.isFreeHit ? ' · Free Hit' : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs font-semibold tabular-nums text-[#F8FAFC] block">
                      {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets}
                    </span>
                    <span className="text-[11px] text-[#64748B] tabular-nums">
                      seq #{ball.seq}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
