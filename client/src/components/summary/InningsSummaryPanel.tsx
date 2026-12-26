import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useIsOffline } from '../../hooks/useIsOffline';
import { fetchInningsSummary, generateInningsSummary } from '../../services/api';
import type { InningsSummaryResponse, MatchData } from '../../types/api';

function isInningsCompleted(match: MatchData, innings: 1 | 2): boolean {
  if (innings === 1) {
    if (match.currentInnings === 2 || match.status === 'innings_break' || match.status === 'completed') {
      return true;
    }
    const inn1 = match.inningsStats.find((s) => s.innings === 1);
    return Boolean(inn1 && (inn1.legalBalls >= 120 || inn1.wickets >= 10));
  }
  return match.currentInnings === 2 && match.status === 'completed';
}

export function InningsSummaryPanel({ match }: { match: MatchData }) {
  const { user } = useAuth();
  const isOffline = useIsOffline();
  const queryClient = useQueryClient();
  const [selectedInnings, setSelectedInnings] = useState<1 | 2>(() =>
    match.currentInnings === 2 && match.status === 'completed' ? 2 : 1,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeContextRef = useRef({
    matchId: match.matchId,
    cycle: match.cycle,
    innings: selectedInnings,
    userId: user?.id,
  });

  useEffect(() => {
    activeContextRef.current = {
      matchId: match.matchId,
      cycle: match.cycle,
      innings: selectedInnings,
      userId: user?.id,
    };
    setErrorMsg(null);
  }, [match.matchId, match.cycle, selectedInnings, user?.id]);

  const completed = isInningsCompleted(match, selectedInnings);
  const queryKey = ['innings-summary', match.matchId, match.cycle, selectedInnings] as const;

  const summaryQuery = useQuery<InningsSummaryResponse>({
    queryKey,
    queryFn: () => fetchInningsSummary(match.matchId, selectedInnings, match.cycle),
    enabled: completed,
    retry: false,
    staleTime: 30_000,
  });

  const generateMutation = useMutation({
    mutationFn: (vars: { matchId: string; cycle: number; innings: 1 | 2; userId?: string }) =>
      generateInningsSummary(vars.matchId, vars.innings, vars.cycle),
    onSuccess: (res, vars) => {
      const current = activeContextRef.current;
      if (
        vars.matchId !== current.matchId ||
        vars.cycle !== current.cycle ||
        vars.innings !== current.innings ||
        vars.userId !== current.userId ||
        res.cycle !== current.cycle ||
        res.innings !== current.innings
      ) {
        return;
      }
      setErrorMsg(null);
      queryClient.setQueryData(
        ['innings-summary', vars.matchId, vars.cycle, vars.innings],
        res,
      );
    },
    onError: (err, vars) => {
      const current = activeContextRef.current;
      if (
        vars.matchId !== current.matchId ||
        vars.cycle !== current.cycle ||
        vars.innings !== current.innings ||
        vars.userId !== current.userId
      ) {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate AI summary');
    },
  });

  function handleGenerate() {
    if (generateMutation.isPending || !completed) return;
    setErrorMsg(null);
    generateMutation.mutate({
      matchId: match.matchId,
      cycle: match.cycle,
      innings: selectedInnings,
      userId: user?.id,
    });
  }

  const summary = summaryQuery.data;

  return (
    <section
      aria-labelledby="innings-summary-heading"
      className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#1F2937]">
        <div className="flex items-center gap-2">
          <Award className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
          <div>
            <h2 id="innings-summary-heading" className="text-base font-semibold text-[#F8FAFC]">
              Innings Summary
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Three verified match highlights for completed innings · Cycle #{match.cycle}
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-lg border border-[#1F2937] bg-[#0D1420] p-1" role="group" aria-label="Select innings">
          {([1, 2] as const).map((inn) => {
            const active = selectedInnings === inn;
            return (
              <button
                key={inn}
                type="button"
                onClick={() => setSelectedInnings(inn)}
                aria-pressed={active}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#10B981] text-[#090E17] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Innings {inn}
              </button>
            );
          })}
        </div>
      </div>

      {!completed ? (
        <div className="rounded-lg border border-[#1F2937] bg-[#0D1420]/60 p-6 text-center space-y-2">
          <Clock className="h-6 w-6 text-[#64748B] mx-auto" aria-hidden="true" />
          <p className="text-xs sm:text-sm text-[#94A3B8]">
            Innings {selectedInnings} is still in progress. The summary will be available automatically once the innings concludes.
          </p>
        </div>
      ) : summaryQuery.isLoading ? (
        <div className="rounded-lg border border-[#1F2937] bg-[#0D1420]/60 p-6 flex items-center justify-center gap-2 text-xs text-[#94A3B8]">
          <Loader2 className="h-4 w-4 animate-spin text-[#10B981]" aria-hidden="true" />
          Loading Innings {selectedInnings} summary...
        </div>
      ) : summaryQuery.isError ? (
        <div
          role="alert"
          className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 p-4 text-xs text-[#F8FAFC] flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 text-[#F43F5E] shrink-0" aria-hidden="true" />
          <span>
            {summaryQuery.error instanceof Error
              ? summaryQuery.error.message
              : 'Unable to load innings summary.'}
          </span>
        </div>
      ) : summary ? (
        <div className="space-y-4">
          {/* Score & Mode Header */}
          <div className="rounded-lg border border-[#1F2937] bg-[#172033] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs text-[#94A3B8]">
                {summary.team} vs {summary.bowlingTeam} · Innings {summary.innings}
              </div>
              <div className="text-lg sm:text-xl font-bold text-[#F8FAFC] tabular-nums">
                {summary.score.runs}/{summary.score.wickets}{' '}
                <span className="text-xs sm:text-sm font-normal text-[#94A3B8]">
                  ({summary.score.overs} ov · RR {summary.score.runRate})
                </span>
              </div>
              {summary.target !== null && (
                <div className="text-xs text-[#94A3B8] tabular-nums">
                  Target: {summary.target}
                  {summary.result ? ` · ${summary.result}` : ''}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {summary.summaryMode === 'gemini_grounded' ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#10B981]/15 text-[#10B981] text-[11px] font-medium">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  Gemini Grounded
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#1E293B] text-[#E2E8F0] text-[11px] font-medium">
                  <CheckCircle2 className="h-3 w-3 text-[#94A3B8]" aria-hidden="true" />
                  Deterministic Summary
                </span>
              )}
              {summary.cached && (
                <span className="px-2 py-0.5 rounded bg-[#111827] border border-[#1F2937] text-[11px] text-[#94A3B8]">
                  Cached
                </span>
              )}
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 px-3 py-2 text-xs text-[#F8FAFC] flex items-center gap-2"
            >
              <AlertCircle className="h-3.5 w-3.5 text-[#F43F5E] shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Three Verified Highlights */}
          <div className="grid grid-cols-1 gap-3">
            {summary.highlights.map((h, idx) => (
              <article
                key={h.id}
                className="rounded-lg border border-[#1F2937] bg-[#0D1420]/70 p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#10B981]">
                    {idx + 1}. {h.title}
                  </h3>
                  <span className="px-2 py-0.5 rounded bg-[#111827] border border-[#1F2937] text-[10px] text-[#94A3B8]">
                    {h.source}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#E2E8F0] leading-relaxed">{h.text}</p>
              </article>
            ))}
          </div>

          {/* On-Demand AI Enhancement Action */}
          {summary.summaryMode !== 'gemini_grounded' && (
            <div className="pt-2 border-t border-[#1F2937] flex flex-wrap items-center justify-between gap-3">
              {isOffline ? (
                <span className="text-xs text-[#FDE68A]">
                  AI summary generation is unavailable while offline.
                </span>
              ) : !user ? (
                <>
                  <span className="text-xs text-[#94A3B8]">
                    Sign in to generate Gemini-ranked highlights for this innings.
                  </span>
                  <Link
                    to="/login"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#10B981] hover:bg-[#059669] text-[#090E17] transition-colors"
                  >
                    <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                    Login
                  </Link>
                </>
              ) : (
                <>
                  <span className="text-xs text-[#94A3B8]">
                    Enhance highlight selection with Gemini AI (persisted for all fans).
                  </span>
                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={generateMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 disabled:cursor-not-allowed px-3.5 py-2 text-xs font-semibold text-[#090E17] transition-colors cursor-pointer"
                  >
                    {generateMutation.isPending ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        Generating...
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        Generate AI Summary
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
