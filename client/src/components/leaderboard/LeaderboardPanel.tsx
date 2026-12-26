import { useQuery } from '@tanstack/react-query';
import { Award, Trophy } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { ConnectionStatus } from '../../hooks/useMatchStream';
import { fetchLeaderboard } from '../../services/api';

function getRankBadgeStyle(rank: number): string {
  if (rank === 1) return 'bg-kb-primary-soft text-kb-primary border-kb-primary/40';
  if (rank === 2) return 'bg-kb-info-soft text-kb-info border-kb-info/40';
  if (rank === 3) return 'bg-kb-warning-soft text-kb-warning border-kb-warning/40';
  return 'bg-kb-surface text-kb-muted border-kb-border';
}

export function LeaderboardPanel({
  matchId,
  connectionStatus = 'live',
  isUsingCachedSnapshot = false,
}: {
  matchId: string;
  connectionStatus?: ConnectionStatus;
  isUsingCachedSnapshot?: boolean;
}) {
  const { user } = useAuth();
  const isCachedOrOffline = connectionStatus === 'offline' || isUsingCachedSnapshot;

  const leaderboardQuery = useQuery({
    queryKey: ['leaderboard', matchId],
    queryFn: () => fetchLeaderboard(matchId),
  });

  const entries = leaderboardQuery.data?.leaderboard ?? [];

  return (
    <section
      aria-labelledby="leaderboard-heading"
      className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-kb-warning" aria-hidden="true" />
          <h2
            id="leaderboard-heading"
            className="text-sm font-semibold uppercase tracking-wider text-kb-muted"
          >
            {isCachedOrOffline ? 'Leaderboard' : 'Live Leaderboard'}
          </h2>
        </div>
        {isCachedOrOffline ? (
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-kb-warning-soft text-kb-warning-text border border-kb-warning/35">
            Cached
          </span>
        ) : (
          <span className="text-[11px] text-kb-subtle tabular-nums">Top fans</span>
        )}
      </div>

      {leaderboardQuery.isLoading ? (
        <div className="space-y-2 animate-pulse motion-reduce:animate-none">
          <div className="h-9 bg-kb-elevated rounded-lg" />
          <div className="h-9 bg-kb-elevated rounded-lg" />
          <div className="h-9 bg-kb-elevated rounded-lg" />
        </div>
      ) : leaderboardQuery.isError ? (
        <p role="alert" className="text-xs text-kb-danger">
          Unable to load leaderboard.
        </p>
      ) : entries.length === 0 ? (
        <div className="rounded-xl border border-kb-border bg-kb-elevated p-4 text-center space-y-1">
          <Award className="h-5 w-5 text-kb-subtle mx-auto" aria-hidden="true" />
          <p className="text-xs text-kb-muted">
            No settled predictions yet. Predict an over to claim rank #1.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {entries.slice(0, 10).map((entry) => {
            const isCurrentUser = user?.id === entry.userId;
            return (
              <li
                key={entry.userId}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                  isCurrentUser
                    ? 'bg-kb-primary-soft border-kb-primary/40'
                    : 'bg-kb-elevated border-kb-border'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`inline-flex items-center justify-center h-6 w-6 rounded-md border text-[11px] font-bold tabular-nums shrink-0 ${getRankBadgeStyle(entry.rank)}`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <span className="font-semibold text-kb-text truncate block">
                      {entry.name}
                      {isCurrentUser ? ' (You)' : ''}
                    </span>
                    <span className="text-[10px] text-kb-muted tabular-nums">
                      {entry.correctPredictions} exact · {entry.settledPredictions} settled
                    </span>
                  </div>
                </div>
                <span className="font-bold tabular-nums text-kb-primary shrink-0">
                  {entry.totalPoints} pts
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
