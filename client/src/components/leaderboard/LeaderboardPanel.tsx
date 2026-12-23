import { useQuery } from '@tanstack/react-query';
import { Award, Trophy } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fetchLeaderboard } from '../../services/api';

function getRankBadgeStyle(rank: number): string {
  if (rank === 1) return 'bg-[#10B981]/20 text-[#10B981] border-[#10B981]/40';
  if (rank === 2) return 'bg-[#38BDF8]/20 text-[#38BDF8] border-[#38BDF8]/40';
  if (rank === 3) return 'bg-[#F59E0B]/20 text-[#F59E0B] border-[#F59E0B]/40';
  return 'bg-[#111827] text-[#94A3B8] border-[#1F2937]';
}

export function LeaderboardPanel({ matchId }: { matchId: string }) {
  const { user } = useAuth();
  const leaderboardQuery = useQuery({
    queryKey: ['leaderboard', matchId],
    queryFn: () => fetchLeaderboard(matchId),
  });

  const entries = leaderboardQuery.data?.leaderboard ?? [];

  return (
    <section
      aria-labelledby="leaderboard-heading"
      className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-[#F59E0B]" aria-hidden="true" />
          <h2
            id="leaderboard-heading"
            className="text-sm font-semibold uppercase tracking-wider text-[#94A3B8]"
          >
            Live Leaderboard
          </h2>
        </div>
        <span className="text-[11px] text-[#64748B] tabular-nums">Top fans</span>
      </div>

      {leaderboardQuery.isLoading ? (
        <div className="space-y-2 animate-pulse">
          <div className="h-9 bg-[#172033] rounded-lg" />
          <div className="h-9 bg-[#172033] rounded-lg" />
          <div className="h-9 bg-[#172033] rounded-lg" />
        </div>
      ) : leaderboardQuery.isError ? (
        <p role="alert" className="text-xs text-[#F43F5E]">
          Unable to load leaderboard.
        </p>
      ) : entries.length === 0 ? (
        <div className="rounded-lg border border-[#1F2937] bg-[#172033] p-4 text-center space-y-1">
          <Award className="h-5 w-5 text-[#64748B] mx-auto" aria-hidden="true" />
          <p className="text-xs text-[#94A3B8]">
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
                className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                  isCurrentUser
                    ? 'bg-[#10B981]/10 border-[#10B981]/40'
                    : 'bg-[#172033] border-[#1F2937]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`inline-flex items-center justify-center h-6 w-6 rounded-md border text-[11px] font-bold tabular-nums shrink-0 ${getRankBadgeStyle(entry.rank)}`}
                  >
                    {entry.rank}
                  </span>
                  <div className="min-w-0">
                    <span className="font-medium text-[#F8FAFC] truncate block">
                      {entry.name}
                      {isCurrentUser ? ' (You)' : ''}
                    </span>
                    <span className="text-[10px] text-[#94A3B8] tabular-nums">
                      {entry.correctPredictions} exact · {entry.settledPredictions} settled
                    </span>
                  </div>
                </div>
                <span className="font-bold tabular-nums text-[#10B981] shrink-0">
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
