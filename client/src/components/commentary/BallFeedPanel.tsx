import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ShieldAlert } from 'lucide-react';
import type { ConnectionStatus } from '../../hooks/useMatchStream';
import { fetchOlderMatchBalls } from '../../services/api';
import type { BallData, InningsAnalytics } from '../../types/api';
import { formatCricketBallNotation } from '../../utils/cricketNotation';
import { describeBallDeterministically } from '../../utils/matchEventReducer';
import { shouldAnimateLiveDelivery } from '../scoreboard/MatchHeroCard';

const INITIAL_VISIBLE_BALLS = 18;
const LOAD_MORE_STEP = 20;

function formatBallBadge(ball: BallData): { text: string; style: string } {
  if (ball.wicket.isWicket) {
    return {
      text: 'W',
      style: 'bg-kb-danger-soft text-kb-danger border-kb-danger/40',
    };
  }
  if (ball.extraType === 'wide') {
    return {
      text: 'Wd',
      style: 'bg-kb-warning-soft text-kb-warning border-kb-warning/35',
    };
  }
  if (ball.extraType === 'no_ball') {
    return {
      text: ball.battingRuns > 0 ? `${ball.battingRuns}Nb` : 'Nb',
      style: 'bg-kb-warning-soft text-kb-warning border-kb-warning/35',
    };
  }
  if (ball.battingRuns === 4 || ball.battingRuns === 6) {
    return {
      text: String(ball.battingRuns),
      style: 'bg-kb-primary-soft text-kb-primary border-kb-primary/40',
    };
  }
  return {
    text: String(ball.battingRuns),
    style: 'bg-kb-elevated text-kb-text border-kb-border',
  };
}

interface OverGroup {
  key: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  balls: BallData[];
  runs: number;
  wickets: number;
  legalBalls: number;
  scoreAtEnd: string;
}

export function BallFeedPanel({
  matchId,
  balls,
  analytics,
  connectionStatus = 'live',
  isUsingCachedSnapshot = false,
}: {
  matchId: string;
  balls: BallData[];
  analytics: { cycle: number; innings: InningsAnalytics[] };
  connectionStatus?: ConnectionStatus;
  isUsingCachedSnapshot?: boolean;
}) {
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_BALLS);
  const [olderBalls, setOlderBalls] = useState<BallData[]>([]);
  const [hasMoreBackend, setHasMoreBackend] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);

  const lastLiveSeqRef = useRef<number | null>(null);
  const [animatedSeq, setAnimatedSeq] = useState<number | null>(null);

  // Reset pagination state cleanly when the match cycle advances
  useEffect(() => {
    setVisibleLimit(INITIAL_VISIBLE_BALLS);
    setOlderBalls([]);
    setHasMoreBackend(true);
    setOlderError(null);
    lastLiveSeqRef.current = null;
    setAnimatedSeq(null);
  }, [analytics.cycle, matchId]);

  // Merge any fetched older deliveries with the live stream balls, deduplicated by seq
  const mergedMap = new Map<number, BallData>();
  for (const b of olderBalls) {
    if (b.cycle === analytics.cycle) {
      mergedMap.set(b.seq, b);
    }
  }
  for (const b of balls) {
    mergedMap.set(b.seq, b);
  }

  const allDescending = Array.from(mergedMap.values()).sort((a, b) => b.seq - a.seq);
  const visibleBalls = allDescending.slice(0, visibleLimit);
  const oldestLoadedSeq =
    allDescending.length > 0 ? allDescending[allDescending.length - 1]!.seq : 0;
  const hasMoreInMemory = allDescending.length > visibleLimit;
  const canLoadOlder = hasMoreInMemory || (hasMoreBackend && oldestLoadedSeq > 1);

  const latestBall = visibleBalls[0] ?? null;
  const latestSeq = latestBall?.seq ?? 0;

  useEffect(() => {
    const incomingSeq = latestBall?.seq ?? null;
    if (
      shouldAnimateLiveDelivery({
        previousSeq: lastLiveSeqRef.current,
        incomingSeq,
        connectionStatus,
        isUsingCachedSnapshot,
      }) &&
      (latestBall?.wicket.isWicket || latestBall?.battingRuns === 4 || latestBall?.battingRuns === 6)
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
    latestBall?.wicket.isWicket,
    latestBall?.battingRuns,
    connectionStatus,
    isUsingCachedSnapshot,
  ]);

  // Group visible deliveries by (cycle, innings, over) preserving descending order.
  const overGroups: OverGroup[] = [];
  const groupIndex = new Map<string, OverGroup>();

  for (const ball of visibleBalls) {
    const key = `${ball.cycle}-${ball.innings}-${ball.over}`;
    let group = groupIndex.get(key);
    if (!group) {
      const innAnalytics =
        ball.cycle === analytics.cycle
          ? analytics.innings.find((inn) => inn.innings === ball.innings)
          : undefined;
      const overStat = innAnalytics?.overs.find((o) => o.over === ball.over);

      group = {
        key,
        cycle: ball.cycle,
        innings: ball.innings,
        over: ball.over,
        balls: [],
        runs: overStat ? overStat.runs : 0,
        wickets: overStat ? overStat.wickets : 0,
        legalBalls: overStat ? overStat.legalBalls : 0,
        scoreAtEnd: `${ball.scoreSnapshot.runs}/${ball.scoreSnapshot.wickets}`,
      };
      groupIndex.set(key, group);
      overGroups.push(group);
    }
    group.balls.push(ball);
  }

  async function handleLoadOlder() {
    setOlderError(null);
    if (allDescending.length >= visibleLimit + LOAD_MORE_STEP || !hasMoreBackend) {
      setVisibleLimit((prev) => prev + LOAD_MORE_STEP);
      return;
    }

    setLoadingOlder(true);
    try {
      const res = await fetchOlderMatchBalls(
        matchId,
        oldestLoadedSeq,
        LOAD_MORE_STEP,
        analytics.cycle,
      );
      setHasMoreBackend(res.hasMore);
      if (res.balls.length > 0) {
        setOlderBalls((prev) => {
          const map = new Map<number, BallData>();
          for (const b of res.balls) map.set(b.seq, b);
          for (const b of prev) map.set(b.seq, b);
          return Array.from(map.values()).sort((a, b) => a.seq - b.seq);
        });
      }
      setVisibleLimit((prev) => prev + LOAD_MORE_STEP);
    } catch (err) {
      setOlderError(err instanceof Error ? err.message : 'Unable to load older deliveries');
    } finally {
      setLoadingOlder(false);
    }
  }

  const isCachedOrOffline = connectionStatus !== 'live' || isUsingCachedSnapshot;

  return (
    <section
      aria-labelledby="ball-feed-heading"
      className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-4 sm:p-6"
      style={{ overflowAnchor: 'auto' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-kb-border">
        <div>
          <h2 id="ball-feed-heading" className="text-base font-semibold text-kb-text">
            Ball-by-Ball Live Feed
          </h2>
          <p className="text-xs text-kb-muted mt-0.5">
            {isCachedOrOffline
              ? 'Cached commentary from last synchronized match state'
              : 'Live match updates · AI-authored templates populated with verified match data'}{' '}
            · Showing {visibleBalls.length} deliveries
          </p>
        </div>
        {isCachedOrOffline && (
          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-kb-warning-soft text-kb-warning-text border border-kb-warning/35">
            Cached
          </span>
        )}
      </div>

      {visibleBalls.length === 0 ? (
        <div className="py-10 text-center text-sm text-kb-muted flex flex-col items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-kb-subtle" aria-hidden="true" />
          <span>Waiting for deliveries in the current match...</span>
        </div>
      ) : (
        <div className="space-y-4 mt-4">
          {overGroups.map((group) => (
            <div
              key={group.key}
              className="rounded-xl border border-kb-border bg-kb-bg/50 overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-kb-elevated border-b border-kb-border text-xs">
                <span className="font-semibold text-kb-text">
                  Over {group.over} · Innings {group.innings}
                </span>
                <span className="text-kb-muted tabular-nums">
                  {group.runs} run{group.runs === 1 ? '' : 's'}
                  {group.wickets > 0 ? ` · ${group.wickets} wkt` : ''} ·{' '}
                  {group.legalBalls >= 6 ? 'End of Over' : 'In Progress'} ({group.scoreAtEnd})
                </span>
              </div>

              <ul className="divide-y divide-kb-border px-3.5">
                {group.balls.map((ball) => {
                  const badge = formatBallBadge(ball);
                  const isLatest = ball.seq === latestSeq;
                  const isAnimated = animatedSeq === ball.seq;
                  const animClass = isAnimated
                    ? ball.wicket.isWicket
                      ? 'kb-anim-wicket'
                      : 'kb-anim-boundary'
                    : '';
                  return (
                    <li
                      key={ball.seq}
                      className={`py-3 flex items-start justify-between gap-3 text-sm ${
                        isLatest ? 'bg-kb-elevated/60 -mx-3.5 px-3.5' : ''
                      } ${animClass}`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`inline-flex items-center justify-center min-w-9 h-9 px-2 rounded-lg text-xs font-bold border tabular-nums shrink-0 mt-0.5 ${badge.style}`}
                        >
                          {badge.text}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold tabular-nums text-kb-primary">
                              Ov {formatCricketBallNotation(ball)}
                            </span>
                            {ball.extraType === 'wide' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-kb-warning-soft text-kb-warning">
                                WIDE
                              </span>
                            )}
                            {ball.extraType === 'no_ball' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-kb-warning-soft text-kb-warning">
                                NO BALL
                              </span>
                            )}
                            {ball.isFreeHit && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-kb-info-soft text-kb-info">
                                FREE HIT
                              </span>
                            )}
                          </div>
                          <p className="text-kb-body mt-1 leading-snug break-words">
                            {ball.commentary ?? describeBallDeterministically(ball)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-semibold tabular-nums text-kb-text block">
                          {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets}
                        </span>
                        <span className="text-[11px] text-kb-subtle tabular-nums">
                          {ball.scoreSnapshot.overs} ov
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          {olderError && (
            <p role="alert" className="text-xs text-kb-danger">
              {olderError}
            </p>
          )}

          {canLoadOlder && !isCachedOrOffline && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                onClick={() => void handleLoadOlder()}
                disabled={loadingOlder}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-kb-elevated hover:border-kb-strong text-kb-text border border-kb-border transition-colors disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
              >
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                {loadingOlder ? 'Loading Older Deliveries...' : 'Load Older Deliveries'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
