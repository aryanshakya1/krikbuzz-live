import { useEffect, useState } from 'react';
import { ChevronDown, ShieldAlert } from 'lucide-react';
import { fetchOlderMatchBalls } from '../../services/api';
import type { BallData, InningsAnalytics } from '../../types/api';
import { formatCricketBallNotation } from '../../utils/cricketNotation';
import { describeBallDeterministically } from '../../utils/matchEventReducer';

const INITIAL_VISIBLE_BALLS = 18;
const LOAD_MORE_STEP = 20;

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
      style: 'bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30',
    };
  }
  if (ball.extraType === 'no_ball') {
    return {
      text: ball.battingRuns > 0 ? `${ball.battingRuns}Nb` : 'Nb',
      style: 'bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30',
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
}: {
  matchId: string;
  balls: BallData[];
  analytics: { cycle: number; innings: InningsAnalytics[] };
}) {
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_BALLS);
  const [olderBalls, setOlderBalls] = useState<BallData[]>([]);
  const [hasMoreBackend, setHasMoreBackend] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);

  // Reset pagination state cleanly when the match cycle advances
  useEffect(() => {
    setVisibleLimit(INITIAL_VISIBLE_BALLS);
    setOlderBalls([]);
    setHasMoreBackend(true);
    setOlderError(null);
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

  const latestSeq = visibleBalls[0]?.seq ?? 0;

  // Group visible deliveries by (cycle, innings, over) preserving descending order.
  // Over totals come from authoritative current-cycle `analytics`, never partial subsets.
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

  return (
    <section
      aria-labelledby="ball-feed-heading"
      className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6"
      style={{ overflowAnchor: 'auto' }}
    >
      <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#1F2937]">
        <div>
          <h2 id="ball-feed-heading" className="text-base font-semibold text-[#F8FAFC]">
            Ball-by-Ball Live Feed
          </h2>
          <p className="text-xs text-[#94A3B8] mt-0.5">
            Live match updates · AI-authored templates populated with verified match data · Showing{' '}
            {visibleBalls.length} deliveries
          </p>
        </div>
      </div>

      {visibleBalls.length === 0 ? (
        <div className="py-10 text-center text-sm text-[#94A3B8] flex flex-col items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-[#64748B]" aria-hidden="true" />
          <span>Waiting for deliveries in the current match...</span>
        </div>
      ) : (
        <div className="space-y-4 mt-4">
          {overGroups.map((group) => (
            <div
              key={group.key}
              className="rounded-lg border border-[#1F2937] bg-[#0D1420]/60 overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#172033]/80 border-b border-[#1F2937] text-xs">
                <span className="font-semibold text-[#F8FAFC]">
                  Over {group.over} · Innings {group.innings}
                </span>
                <span className="text-[#94A3B8] tabular-nums">
                  {group.runs} run{group.runs === 1 ? '' : 's'}
                  {group.wickets > 0 ? ` · ${group.wickets} wkt` : ''} ·{' '}
                  {group.legalBalls >= 6 ? 'End of Over' : 'In Progress'} ({group.scoreAtEnd})
                </span>
              </div>

              <ul className="divide-y divide-[#1F2937]/70 px-3.5">
                {group.balls.map((ball) => {
                  const badge = formatBallBadge(ball);
                  const isLatest = ball.seq === latestSeq;
                  return (
                    <li
                      key={ball.seq}
                      className={`py-3 flex items-start justify-between gap-3 text-sm ${
                        isLatest ? 'bg-[#172033]/50 -mx-3.5 px-3.5' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`inline-flex items-center justify-center min-w-9 h-9 px-2 rounded-lg text-xs font-bold border tabular-nums shrink-0 mt-0.5 ${badge.style}`}
                        >
                          {badge.text}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold tabular-nums text-[#10B981]">
                              Ov {formatCricketBallNotation(ball)}
                            </span>
                            {ball.extraType === 'wide' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#F59E0B]/15 text-[#F59E0B]">
                                WIDE
                              </span>
                            )}
                            {ball.extraType === 'no_ball' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#F59E0B]/15 text-[#F59E0B]">
                                NO BALL
                              </span>
                            )}
                            {ball.isFreeHit && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#38BDF8]/15 text-[#38BDF8]">
                                FREE HIT
                              </span>
                            )}
                          </div>
                          <p className="text-[#F8FAFC] mt-1 leading-snug break-words">
                            {ball.commentary ?? describeBallDeterministically(ball)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-semibold tabular-nums text-[#F8FAFC] block">
                          {ball.scoreSnapshot.runs}/{ball.scoreSnapshot.wickets}
                        </span>
                        <span className="text-[11px] text-[#64748B] tabular-nums">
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
            <p role="alert" className="text-xs text-[#F43F5E]">
              {olderError}
            </p>
          )}

          {canLoadOlder && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                onClick={() => void handleLoadOlder()}
                disabled={loadingOlder}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#172033] hover:bg-[#1F2937] text-[#F8FAFC] border border-[#1F2937] transition-colors disabled:opacity-60 cursor-pointer"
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
