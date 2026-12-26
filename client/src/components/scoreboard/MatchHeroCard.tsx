import { useEffect, useRef, useState } from 'react';
import { Flag, Trophy, WifiOff, Zap } from 'lucide-react';
import type { ConnectionStatus } from '../../hooks/useMatchStream';
import type { BallData, MatchData, RecentBallSummary } from '../../types/api';
import { getDeliveryBadgeClasses } from '../../utils/cricketNotation';
import { TeamLogo } from '../branding/TeamLogo';

interface DetailedRecentBall extends RecentBallSummary {
  battingRuns: number;
  isExtra: boolean;
}

function toRecentSummary(ball: BallData): DetailedRecentBall {
  const isExtra = ball.extraType === 'wide' || ball.extraType === 'no_ball';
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
    battingRuns: ball.battingRuns,
    isExtra,
  };
}

function toDetailedFromMatchRecent(b: RecentBallSummary): DetailedRecentBall {
  const isExtra = b.label.includes('Wd') || b.label.includes('Nb');
  const numeric = Number.parseInt(b.label, 10);
  const battingRuns = Number.isNaN(numeric) ? 0 : numeric;
  return { ...b, battingRuns, isExtra };
}

export function shouldAnimateLiveDelivery(params: {
  previousSeq: number | null;
  incomingSeq: number | null;
  connectionStatus: ConnectionStatus;
  isUsingCachedSnapshot: boolean;
}): boolean {
  if (params.connectionStatus !== 'live' || params.isUsingCachedSnapshot) {
    return false;
  }
  if (params.previousSeq === null || params.incomingSeq === null) {
    return false;
  }
  return params.incomingSeq > params.previousSeq;
}

function getHeroStatusBadge(
  matchStatus: MatchData['status'],
  connectionStatus: ConnectionStatus,
  isUsingCachedSnapshot: boolean,
): {
  label: string;
  className: string;
  dotClass: string;
  pulse: boolean;
  isOfflineLike: boolean;
} {
  if (connectionStatus === 'offline' || isUsingCachedSnapshot) {
    return {
      label: matchStatus === 'completed' ? 'COMPLETED · CACHED' : 'CACHED · OFFLINE',
      className: 'bg-kb-warning-soft text-kb-warning-text border-kb-warning/40',
      dotClass: 'bg-kb-warning',
      pulse: false,
      isOfflineLike: true,
    };
  }
  if (connectionStatus === 'reconnecting') {
    return {
      label: 'RECONNECTING',
      className: 'bg-kb-warning-soft text-kb-warning-text border-kb-warning/40',
      dotClass: 'bg-kb-warning',
      pulse: true,
      isOfflineLike: false,
    };
  }
  if (connectionStatus === 'connecting' || connectionStatus === 'synchronizing') {
    return {
      label: 'SYNCING',
      className: 'bg-kb-info-soft text-kb-info border-kb-info/40',
      dotClass: 'bg-kb-info',
      pulse: true,
      isOfflineLike: false,
    };
  }
  if (matchStatus === 'innings_break') {
    return {
      label: 'INNINGS BREAK',
      className: 'bg-kb-info-soft text-kb-info border-kb-info/40',
      dotClass: 'bg-kb-info',
      pulse: false,
      isOfflineLike: false,
    };
  }
  if (matchStatus === 'completed') {
    return {
      label: 'COMPLETED',
      className: 'bg-kb-primary-soft text-kb-primary border-kb-primary/40',
      dotClass: 'bg-kb-primary',
      pulse: false,
      isOfflineLike: false,
    };
  }
  return {
    label: 'LIVE',
    className: 'bg-kb-danger-soft text-kb-danger border-kb-danger/35',
    dotClass: 'bg-kb-danger',
    pulse: true,
    isOfflineLike: false,
  };
}

export function MatchHeroCard({
  match,
  balls,
  connectionStatus = 'live',
  isUsingCachedSnapshot = false,
}: {
  match: MatchData;
  balls?: BallData[];
  connectionStatus?: ConnectionStatus;
  isUsingCachedSnapshot?: boolean;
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
  const chaseProgressPct =
    match.target !== null && match.target > 0
      ? Math.min(100, Math.max(0, Math.round((match.totalRuns / match.target) * 100)))
      : 0;

  // Derive recent deliveries strictly for the current cycle and current innings.
  const inningsRecentBalls: DetailedRecentBall[] = balls
    ? balls
        .filter((b) => b.cycle === match.cycle && b.innings === match.currentInnings)
        .slice(-12)
        .map(toRecentSummary)
    : match.currentInnings === 1
      ? match.recentBalls.map(toDetailedFromMatchRecent)
      : [];

  const latestBall = inningsRecentBalls[inningsRecentBalls.length - 1] ?? null;

  // Track last-seen live sequence so animations fire ONLY for newly arriving live balls.
  const lastLiveSeqRef = useRef<number | null>(null);
  const lastCycleRef = useRef<number>(match.cycle);
  const [animatedSeq, setAnimatedSeq] = useState<number | null>(null);

  useEffect(() => {
    if (lastCycleRef.current !== match.cycle) {
      lastCycleRef.current = match.cycle;
      lastLiveSeqRef.current = latestBall?.seq ?? null;
      setAnimatedSeq(null);
      return;
    }

    const incomingSeq = latestBall?.seq ?? null;
    if (
      shouldAnimateLiveDelivery({
        previousSeq: lastLiveSeqRef.current,
        incomingSeq,
        connectionStatus,
        isUsingCachedSnapshot,
      }) &&
      (latestBall?.isWicket || latestBall?.isBoundary)
    ) {
      setAnimatedSeq(incomingSeq);
      const timer = window.setTimeout(() => {
        setAnimatedSeq((cur) => (cur === incomingSeq ? null : cur));
      }, 1400);
      lastLiveSeqRef.current = incomingSeq;
      return () => window.clearTimeout(timer);
    }

    if (connectionStatus === 'live' && !isUsingCachedSnapshot && incomingSeq !== null) {
      lastLiveSeqRef.current = incomingSeq;
    }
  }, [
    latestBall?.seq,
    latestBall?.isWicket,
    latestBall?.isBoundary,
    match.cycle,
    connectionStatus,
    isUsingCachedSnapshot,
  ]);

  const badge = getHeroStatusBadge(match.status, connectionStatus, isUsingCachedSnapshot);
  const liveAnnouncement =
    connectionStatus !== 'live' || isUsingCachedSnapshot
      ? ''
      : match.result
        ? match.result
        : match.status === 'innings_break'
          ? `Innings break. ${bowling.shortName} need ${match.target ?? 0} runs to win.`
          : latestBall?.isWicket
            ? `Wicket! ${batting.shortName} ${match.totalRuns} for ${match.wickets} in ${match.overs} overs.`
            : latestBall?.isBoundary
              ? `Boundary! ${batting.shortName} ${match.totalRuns} for ${match.wickets}.`
              : '';

  const showChaseCard = match.currentInnings === 2 && match.target !== null;
  const chaseStatusText = match.result
    ? match.result
    : runsNeeded === 0
      ? `Target reached by ${batting.shortName}`
      : ballsRemaining === 0
        ? runsNeeded === 1
          ? 'Scores level — match tied'
          : `${batting.shortName} finished ${runsNeeded} short`
        : `${batting.shortName} need ${runsNeeded} run${runsNeeded === 1 ? '' : 's'} from ${ballsRemaining} ball${ballsRemaining === 1 ? '' : 's'}`;

  return (
    <section
      aria-labelledby="scoreboard-heading"
      className="kb-stadium-hero rounded-2xl border border-kb-border bg-kb-surface p-3 sm:p-4 lg:p-5 transition-colors"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Compact top status strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-kb-border">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badge.className}`}
          >
            {badge.isOfflineLike ? (
              <WifiOff className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <span
                className={`h-1.5 w-1.5 rounded-full ${badge.dotClass} ${badge.pulse ? 'animate-pulse motion-reduce:animate-none' : ''}`}
                aria-hidden="true"
              />
            )}
            {badge.label}
          </span>
          <span className="text-[11px] text-kb-muted font-medium truncate">
            Simulated {match.format} Match · Match {match.cycle} · Inn {match.currentInnings}/2
          </span>
          {match.freeHit && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-kb-warning-soft text-kb-warning-text border border-kb-warning/35 text-[10px] font-semibold">
              <Zap className="h-3 w-3" aria-hidden="true" />
              FREE HIT
            </span>
          )}
        </div>

        <div className="text-[11px] text-kb-muted tabular-nums shrink-0">
          <span className="text-kb-text font-semibold">{match.legalBalls}</span> / 120 balls
        </div>
      </div>

      {/* Compact Main Scoreboard Grid */}
      <div className="mt-3 grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-center">
        {/* Left: Teams, Primary Score, Chase / Progress */}
        <div className="lg:col-span-8 space-y-2.5 min-w-0">
          <div className="space-y-1 min-w-0">
            <h1
              id="scoreboard-heading"
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm font-semibold text-kb-text leading-tight"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <TeamLogo shortName={batting.shortName} size="md" isActive />
                <span className="sm:hidden">{batting.shortName}</span>
                <span className="hidden sm:inline">{batting.name}</span>
              </span>
              <span className="text-kb-muted font-normal">vs</span>
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <TeamLogo shortName={bowling.shortName} size="md" />
                <span className="sm:hidden">{bowling.shortName}</span>
                <span className="hidden sm:inline">{bowling.name}</span>
              </span>
            </h1>
            {match.currentInnings === 2 && firstInnings && (
              <p className="text-[11px] text-kb-muted tabular-nums truncate">
                1st Inn: {match.teams[firstInnings.battingTeam].shortName}{' '}
                {firstInnings.runs}/{firstInnings.wickets} (
                {Math.floor(firstInnings.legalBalls / 6)}.{firstInnings.legalBalls % 6} ov)
              </p>
            )}
          </div>

          {/* Primary Score Row + Inline Key Stats */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-3xl sm:text-4xl lg:text-[42px] leading-none font-bold tracking-tight text-kb-text tabular-nums font-['Space_Grotesk']">
                {batting.shortName} {match.totalRuns}/{match.wickets}
              </span>
              <span className="text-sm sm:text-lg text-kb-muted font-medium tabular-nums">
                ({match.overs} ov)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="rounded-lg bg-kb-elevated border border-kb-border px-2.5 py-1 flex items-baseline gap-1.5">
                <span className="text-[10px] uppercase tracking-wider text-kb-muted">CRR</span>
                <span className="font-bold tabular-nums text-kb-text">
                  {match.runRate.toFixed(2)}
                </span>
              </div>
              <div className="rounded-lg bg-kb-elevated border border-kb-border px-2.5 py-1 flex items-baseline gap-1">
                <span className="font-bold tabular-nums text-kb-text">{ballsRemaining}</span>
                <span className="text-[10px] text-kb-muted whitespace-nowrap">
                  {ballsRemaining === 1 ? 'ball' : 'balls'} left
                </span>
              </div>
              {match.target !== null && (
                <>
                  <div className="rounded-lg bg-kb-elevated border border-kb-border px-2.5 py-1 flex items-baseline gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-kb-muted">Tgt</span>
                    <span className="font-bold tabular-nums text-kb-text">{match.target}</span>
                  </div>
                  <div className="rounded-lg bg-kb-elevated border border-kb-border px-2.5 py-1 flex items-baseline gap-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-kb-muted">RRR</span>
                    <span className="font-bold tabular-nums text-kb-info">
                      {match.requiredRunRate !== null ? match.requiredRunRate.toFixed(2) : '—'}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>

          {match.result && (
            <div className="rounded-xl border border-kb-primary/35 bg-kb-primary-soft px-3 py-2 flex items-center gap-2 text-xs sm:text-sm text-kb-primary font-semibold">
              <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{match.result}</span>
            </div>
          )}

          {/* Progress Bars (Compact) */}
          <div className={`grid grid-cols-1 ${showChaseCard ? 'sm:grid-cols-2' : ''} gap-2.5`}>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-kb-muted tabular-nums">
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
                className="h-1.5 w-full rounded-full bg-kb-elevated border border-kb-border overflow-hidden"
              >
                <div
                  className="h-full bg-kb-primary transition-all duration-300"
                  style={{ width: `${inningsProgressPct}%` }}
                />
              </div>
            </div>

            {showChaseCard && (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                  <span className="inline-flex items-center gap-1 font-semibold text-kb-info truncate">
                    <Flag className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{chaseStatusText}</span>
                  </span>
                  <span className="text-kb-muted shrink-0">
                    {match.totalRuns}/{match.target} ({chaseProgressPct}%)
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Chase progress toward target"
                  aria-valuemin={0}
                  aria-valuemax={match.target ?? 1}
                  aria-valuenow={Math.min(match.totalRuns, match.target ?? match.totalRuns)}
                  className="h-1.5 w-full rounded-full bg-kb-elevated border border-kb-border overflow-hidden"
                >
                  <div
                    className="h-full bg-kb-info transition-all duration-300"
                    style={{ width: `${chaseProgressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Compact At the Crease card */}
        <div className="lg:col-span-4 rounded-xl border border-kb-border bg-kb-elevated p-3 space-y-2 text-xs">
          <div className="text-[10px] uppercase tracking-wider text-kb-muted font-semibold">
            At the Crease
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-kb-text truncate">
                {match.striker}{' '}
                <span className="text-kb-primary" aria-label="on strike">
                  *
                </span>
              </span>
              <span className="tabular-nums text-kb-text font-semibold shrink-0">
                {strikerStat ? `${strikerStat.runs} (${strikerStat.balls})` : '0 (0)'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-kb-muted truncate">{match.nonStriker}</span>
              <span className="tabular-nums text-kb-muted shrink-0">
                {nonStrikerStat ? `${nonStrikerStat.runs} (${nonStrikerStat.balls})` : '0 (0)'}
              </span>
            </div>
          </div>
          <div className="pt-2 border-t border-kb-border flex items-center justify-between gap-2">
            <span className="text-kb-muted truncate">Bowler: {match.currentBowler}</span>
            <span className="tabular-nums font-semibold text-kb-text shrink-0">
              {bowlerStat
                ? `${bowlerStat.wickets}/${bowlerStat.runsConceded} (${Math.floor(bowlerStat.legalBalls / 6)}.${bowlerStat.legalBalls % 6})`
                : '0/0 (0.0)'}
            </span>
          </div>
        </div>
      </div>

      {/* Compact Recent Deliveries Strip */}
      <div className="mt-3 pt-2.5 border-t border-kb-border flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium text-kb-muted mr-1">Recent:</span>
        {inningsRecentBalls.length === 0 ? (
          <span className="text-xs text-kb-subtle">
            Waiting for first delivery in Innings {match.currentInnings}...
          </span>
        ) : (
          inningsRecentBalls.map((b, idx) => {
            const isLatest = idx === inningsRecentBalls.length - 1;
            const isAnimated = animatedSeq === b.seq;
            const animClass = isAnimated
              ? b.isWicket
                ? 'kb-anim-wicket'
                : 'kb-anim-boundary'
              : '';
            return (
              <span
                key={b.seq}
                className={`inline-flex items-center justify-center min-w-7 h-7 px-1.5 rounded-md text-[11px] border tabular-nums ${getDeliveryBadgeClasses(
                  {
                    isWicket: b.isWicket,
                    isExtra: b.isExtra,
                    battingRuns: b.battingRuns,
                  },
                )} ${isLatest ? 'ring-2 ring-kb-primary/40' : ''} ${animClass}`}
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
