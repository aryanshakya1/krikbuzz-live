import { Trophy, Zap } from 'lucide-react';
import type { BallData, MatchData, RecentBallSummary } from '../../types/api';

function toRecentSummary(ball: BallData): RecentBallSummary {
  let label = String(ball.battingRuns);
  if (ball.wicket.isWicket) {
    label = 'W';
  } else if (ball.extraType === 'wide') {
    label = 'Wd';
  } else if (ball.extraType === 'no_ball') {
    label = ball.battingRuns > 0 ? `${ball.battingRuns}Nb` : 'Nb';
  }
  return {
    seq: ball.seq,
    label,
    isWicket: ball.wicket.isWicket,
    isBoundary: ball.battingRuns === 4 || ball.battingRuns === 6,
  };
}

function TeamBadge({ shortName, isBatting }: { shortName: string; isBatting: boolean }) {
  return (
    <span
      className={`inline-flex items-center justify-center h-8 w-8 sm:h-10 sm:w-10 rounded-lg font-bold text-[11px] sm:text-xs tracking-wider border shrink-0 font-['Space_Grotesk'] ${
        isBatting
          ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/40'
          : 'bg-[#172033] text-[#94A3B8] border-[#1F2937]'
      }`}
    >
      {shortName}
    </span>
  );
}

export function MatchHeroCard({
  match,
  balls,
}: {
  match: MatchData;
  balls?: BallData[];
}) {
  const batting = match.teams[match.battingTeam];
  const bowling = match.teams[match.bowlingTeam];
  const firstInnings = match.inningsStats.find((inn) => inn.innings === 1);
  const activeInnings = match.inningsStats[match.currentInnings - 1];
  const strikerStat = activeInnings?.batters.find((b) => b.name === match.striker);
  const nonStrikerStat = activeInnings?.batters.find((b) => b.name === match.nonStriker);
  const bowlerStat = activeInnings?.bowlers.find((b) => b.name === match.currentBowler);

  const runsNeeded = match.target !== null ? Math.max(0, match.target - match.totalRuns) : null;
  const ballsRemaining = Math.max(0, 120 - match.legalBalls);
  const inningsProgressPct = Math.min(100, Math.round((match.legalBalls / 120) * 100));

  // Derive recent deliveries strictly for the current cycle and current innings.
  const inningsRecentBalls: RecentBallSummary[] = balls
    ? balls
        .filter((b) => b.cycle === match.cycle && b.innings === match.currentInnings)
        .slice(-12)
        .map(toRecentSummary)
    : match.currentInnings === 1
      ? match.recentBalls
      : [];

  const latestBall = inningsRecentBalls[inningsRecentBalls.length - 1];
  const liveAnnouncement = match.result
    ? match.result
    : match.status === 'innings_break'
      ? `Innings break. ${bowling.shortName} need ${match.target ?? 0} runs to win.`
      : latestBall?.isWicket
        ? `Wicket! ${batting.shortName} ${match.totalRuns} for ${match.wickets} in ${match.overs} overs.`
        : latestBall?.isBoundary
          ? `Boundary! ${batting.shortName} ${match.totalRuns} for ${match.wickets}.`
          : '';

  return (
    <section
      aria-labelledby="scoreboard-heading"
      className="rounded-xl border border-[#1F2937] bg-[#111827] p-3.5 sm:p-6 shadow-sm"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Top status bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 pb-3 sm:pb-4 border-b border-[#1F2937]">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:py-1 rounded-full text-[11px] sm:text-xs font-semibold bg-[#F43F5E]/15 text-[#F43F5E] border border-[#F43F5E]/30">
            <span className="h-1.5 w-1.5 rounded-full bg-[#F43F5E] animate-pulse" aria-hidden="true" />
            {match.status === 'live'
              ? 'LIVE'
              : match.status === 'innings_break'
                ? 'INNINGS BREAK'
                : 'COMPLETED'}
          </span>
          <span className="text-[11px] sm:text-xs text-[#94A3B8] font-medium truncate">
            Simulated {match.format} Match · Match {match.cycle} · Inn {match.currentInnings}/2
          </span>
          {match.freeHit && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/30 text-[11px] font-semibold">
              <Zap className="h-3 w-3" aria-hidden="true" />
              FREE HIT
            </span>
          )}
        </div>

        <div className="text-[11px] sm:text-xs text-[#94A3B8] tabular-nums shrink-0">
          <span className="text-[#F8FAFC] font-medium">{match.legalBalls}</span> / 120 balls
        </div>
      </div>

      {/* Main score & crease */}
      <div className="mt-3.5 sm:mt-5 grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        <div className="lg:col-span-8 space-y-3 sm:space-y-4 min-w-0">
          <div className="flex items-center justify-between sm:justify-start gap-2 sm:gap-3 min-w-0">
            <TeamBadge shortName={batting.shortName} isBatting />
            <div className="min-w-0 flex-1 sm:flex-initial">
              <h1
                id="scoreboard-heading"
                className="text-xs sm:text-base font-semibold text-[#F8FAFC] truncate"
              >
                {batting.name} <span className="text-[#94A3B8] font-normal">vs</span> {bowling.name}
              </h1>
              {match.currentInnings === 2 && firstInnings && (
                <p className="text-[11px] sm:text-xs text-[#94A3B8] tabular-nums mt-0.5 truncate">
                  1st Inn: {match.teams[firstInnings.battingTeam].shortName}{' '}
                  {firstInnings.runs}/{firstInnings.wickets} (
                  {Math.floor(firstInnings.legalBalls / 6)}.{firstInnings.legalBalls % 6} ov)
                </p>
              )}
            </div>
            <TeamBadge shortName={bowling.shortName} isBatting={false} />
          </div>

          <div className="flex flex-wrap items-baseline gap-2 sm:gap-3">
            <span className="text-3xl sm:text-5xl font-bold tracking-tight text-[#F8FAFC] tabular-nums font-['Space_Grotesk'] transition-colors">
              {batting.shortName} {match.totalRuns}/{match.wickets}
            </span>
            <span className="text-base sm:text-xl text-[#94A3B8] font-medium tabular-nums">
              ({match.overs} ov)
            </span>
          </div>

          {match.currentInnings === 2 &&
            match.status === 'live' &&
            runsNeeded !== null &&
            runsNeeded > 0 && (
              <p className="text-xs sm:text-sm font-medium text-[#38BDF8] tabular-nums">
                {batting.shortName} need {runsNeeded} run{runsNeeded === 1 ? '' : 's'} from{' '}
                {ballsRemaining} ball{ballsRemaining === 1 ? '' : 's'}
              </p>
            )}

          {match.result && (
            <div className="rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 px-3.5 py-2 flex items-center gap-2 text-xs sm:text-sm text-[#10B981] font-medium">
              <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{match.result}</span>
            </div>
          )}

          {/* Authoritative Innings Progress Bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-[#94A3B8] tabular-nums">
              <span>Innings Progress</span>
              <span>
                {match.overs} / 20.0 ov ({inningsProgressPct}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Innings over progress"
              aria-valuemin={0}
              aria-valuemax={120}
              aria-valuenow={match.legalBalls}
              className="h-1.5 sm:h-2 w-full rounded-full bg-[#172033] border border-[#1F2937] overflow-hidden"
            >
              <div
                className="h-full bg-[#10B981] transition-all duration-300"
                style={{ width: `${inningsProgressPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 text-sm">
            <div className="rounded-lg bg-[#172033] border border-[#1F2937] px-2.5 py-1.5 sm:px-3.5 sm:py-2">
              <span className="text-[11px] text-[#94A3B8] block">Current RR</span>
              <span className="font-semibold tabular-nums text-[#F8FAFC]">
                {match.runRate.toFixed(2)}
              </span>
            </div>

            <div className="rounded-lg bg-[#172033] border border-[#1F2937] px-2.5 py-1.5 sm:px-3.5 sm:py-2">
              <span className="text-[11px] text-[#94A3B8] block">Balls Remaining</span>
              <span className="font-semibold tabular-nums text-[#F8FAFC]">
                {ballsRemaining}
              </span>
            </div>

            {match.target !== null && (
              <>
                <div className="rounded-lg bg-[#172033] border border-[#1F2937] px-2.5 py-1.5 sm:px-3.5 sm:py-2">
                  <span className="text-[11px] text-[#94A3B8] block">Target</span>
                  <span className="font-semibold tabular-nums text-[#F8FAFC]">{match.target}</span>
                </div>
                <div className="rounded-lg bg-[#172033] border border-[#1F2937] px-2.5 py-1.5 sm:px-3.5 sm:py-2">
                  <span className="text-[11px] text-[#94A3B8] block">Required RR</span>
                  <span className="font-semibold tabular-nums text-[#38BDF8]">
                    {match.requiredRunRate !== null ? match.requiredRunRate.toFixed(2) : '—'}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* At the Crease card */}
        <div className="lg:col-span-4 rounded-lg border border-[#1F2937] bg-[#172033] p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 text-xs sm:text-sm">
          <div className="text-[11px] uppercase tracking-wider text-[#94A3B8] font-semibold">
            At the Crease
          </div>
          <div className="space-y-1.5 sm:space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[#F8FAFC] truncate">{match.striker} *</span>
              <span className="tabular-nums text-[#F8FAFC] font-medium shrink-0">
                {strikerStat ? `${strikerStat.runs} (${strikerStat.balls})` : '0 (0)'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#94A3B8] truncate">{match.nonStriker}</span>
              <span className="tabular-nums text-[#94A3B8] shrink-0">
                {nonStrikerStat ? `${nonStrikerStat.runs} (${nonStrikerStat.balls})` : '0 (0)'}
              </span>
            </div>
          </div>
          <div className="pt-2 border-t border-[#1F2937] flex items-center justify-between gap-2">
            <span className="text-[#94A3B8] truncate">Bowler: {match.currentBowler}</span>
            <span className="tabular-nums text-xs font-medium text-[#F8FAFC] shrink-0">
              {bowlerStat
                ? `${bowlerStat.wickets}/${bowlerStat.runsConceded} (${Math.floor(bowlerStat.legalBalls / 6)}.${bowlerStat.legalBalls % 6})`
                : '0/0 (0.0)'}
            </span>
          </div>
        </div>
      </div>

      {/* Recent deliveries strip */}
      <div className="mt-3.5 sm:mt-5 pt-3 sm:pt-4 border-t border-[#1F2937] flex flex-wrap items-center gap-1.5 sm:gap-2">
        <span className="text-xs font-medium text-[#94A3B8] mr-1">Recent:</span>
        {inningsRecentBalls.length === 0 ? (
          <span className="text-xs text-[#64748B]">
            Waiting for first delivery in Innings {match.currentInnings}...
          </span>
        ) : (
          inningsRecentBalls.map((b, idx) => {
            const isLatest = idx === inningsRecentBalls.length - 1;
            const isExtra = b.label.includes('Wd') || b.label.includes('Nb');
            return (
              <span
                key={b.seq}
                className={`inline-flex items-center justify-center min-w-7 sm:min-w-8 h-7 sm:h-8 px-1.5 sm:px-2 rounded-md text-xs font-semibold border tabular-nums ${
                  b.isWicket
                    ? 'bg-[#F43F5E]/20 text-[#F43F5E] border-[#F43F5E]/40'
                    : isExtra
                      ? 'bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30'
                      : b.isBoundary
                        ? 'bg-[#10B981]/20 text-[#10B981] border-[#10B981]/40'
                        : 'bg-[#172033] text-[#F8FAFC] border-[#1F2937]'
                } ${isLatest ? 'ring-2 ring-[#10B981]/40' : ''}`}
              >
                {b.label}
              </span>
            );
          })
        )}
      </div>
    </section>
  );
}
