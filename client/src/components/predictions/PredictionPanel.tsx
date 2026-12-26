import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Lock, LogIn, Target, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useIsOffline } from '../../hooks/useIsOffline';
import { fetchMyPredictions, submitPrediction } from '../../services/api';
import type { MatchData, PredictionBucket } from '../../types/api';

const BUCKETS: { value: PredictionBucket; label: string; hint: string }[] = [
  { value: '0-5', label: '0–5', hint: 'Tight over' },
  { value: '6-10', label: '6–10', hint: 'Balanced' },
  { value: '11+', label: '11+', hint: 'Big over' },
];

export function PredictionPanel({ match }: { match: MatchData }) {
  const { user } = useAuth();
  const isOffline = useIsOffline();
  const queryClient = useQueryClient();
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isFan = user?.role === 'fan';

  const myPredictionsQuery = useQuery({
    queryKey: ['my-predictions', match.matchId, user?.id ?? 'anon'],
    queryFn: () => fetchMyPredictions(match.matchId),
    enabled: Boolean(user && isFan),
  });

  const mutation = useMutation({
    mutationFn: (input: { innings: 1 | 2; over: number; bucket: PredictionBucket }) =>
      submitPrediction(match.matchId, input),
    onSuccess: () => {
      setSubmitError(null);
      setSelectedBucket(null);
      void queryClient.invalidateQueries({ queryKey: ['my-predictions', match.matchId] });
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit prediction');
    },
  });

  const data = myPredictionsQuery.data;
  const eligibleCycle = data?.eligibleCycle ?? match.cycle;
  const eligibleInnings = data?.eligibleInnings ?? match.currentInnings;
  const eligibleOver = data?.eligibleOver ?? null;
  const isUpcomingNextCycle = eligibleCycle > match.cycle;
  const isUpcomingNextInnings = !isUpcomingNextCycle && eligibleInnings !== match.currentInnings;

  useEffect(() => {
    setSelectedBucket(null);
    setSubmitError(null);
  }, [match.cycle, match.currentInnings, match.status, eligibleCycle, eligibleInnings, eligibleOver]);

  const existingForEligible = data?.predictions.find(
    (p) =>
      p.cycle === eligibleCycle &&
      p.innings === eligibleInnings &&
      p.over === eligibleOver,
  );
  const recentSettled = data?.predictions.filter((p) => p.status === 'settled').slice(0, 3) ?? [];

  return (
    <section
      aria-labelledby="prediction-panel-heading"
      className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-[#10B981]" aria-hidden="true" />
          <h2
            id="prediction-panel-heading"
            className="text-sm font-semibold uppercase tracking-wider text-[#94A3B8]"
          >
            Over Prediction
          </h2>
        </div>
        <span className="text-[11px] text-[#64748B] tabular-nums">
          Exact +10 · Adjacent +3
        </span>
      </div>

      {isOffline ? (
        <div className="rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3.5 flex items-center gap-2.5 text-xs text-[#FDE68A]">
          <Lock className="h-4 w-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
          <span>Predictions are unavailable while offline.</span>
        </div>
      ) : !user ? (
        <div className="rounded-lg border border-[#1F2937] bg-[#172033] p-4 space-y-3 text-sm">
          <p className="text-[#94A3B8] text-xs leading-relaxed">
            Sign in as a fan to predict runs in upcoming overs and climb the live leaderboard.
          </p>
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#10B981] hover:bg-[#059669] text-[#090E17] transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Login to Predict
            </Link>
            <Link
              to="/signup"
              className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-medium bg-[#111827] hover:bg-[#1F2937] text-[#F8FAFC] border border-[#1F2937] transition-colors"
            >
              Signup
            </Link>
          </div>
        </div>
      ) : !isFan ? (
        <div className="rounded-lg border border-[#1F2937] bg-[#172033] p-3.5 flex items-center gap-2.5 text-xs text-[#94A3B8]">
          <Lock className="h-4 w-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
          <span>Predictions are restricted to fan accounts.</span>
        </div>
      ) : myPredictionsQuery.isLoading ? (
        <div className="space-y-2 animate-pulse">
          <div className="h-4 w-40 bg-[#172033] rounded" />
          <div className="h-10 w-full bg-[#172033] rounded" />
        </div>
      ) : myPredictionsQuery.isError ? (
        <div
          role="alert"
          className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 p-3 text-xs text-[#F8FAFC] flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 text-[#F43F5E] shrink-0" aria-hidden="true" />
          <span>Unable to load prediction status.</span>
        </div>
      ) : eligibleOver === null ? (
        <div className="rounded-lg border border-[#1F2937] bg-[#172033] p-3.5 flex items-center gap-2.5 text-xs text-[#94A3B8]">
          <Lock className="h-4 w-4 text-[#F59E0B] shrink-0" aria-hidden="true" />
          <span>
            {match.status === 'innings_break'
              ? 'Innings 2 Over 1 is already locked.'
              : match.status === 'completed'
                ? 'Next match cycle Over 1 is already locked.'
                : 'No upcoming overs remaining in this innings.'}
          </span>
        </div>
      ) : existingForEligible ? (
        <div className="rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 p-3.5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2 text-[#10B981] font-semibold">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Submitted for {isUpcomingNextCycle ? `Cycle ${existingForEligible.cycle} · ` : ''}Inn {existingForEligible.innings} · Over {existingForEligible.over}
            </span>
            <span className="px-2 py-0.5 rounded bg-[#10B981]/20 tabular-nums">
              {existingForEligible.bucket} runs
            </span>
          </div>
          <p className="text-[#94A3B8]">
            {match.status !== 'live'
              ? `Locks automatically on the first delivery of ${isUpcomingNextCycle ? `Cycle ${existingForEligible.cycle} ` : ''}Innings ${existingForEligible.innings}, Over ${existingForEligible.over}.`
              : data?.currentOver === eligibleOver && data?.currentOverStarted
                ? `Over ${eligibleOver} is locked and in progress.`
                : `Locks automatically on the first delivery of Over ${eligibleOver}.`}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#F8FAFC] font-medium">
              {isUpcomingNextCycle
                ? `Upcoming Cycle ${eligibleCycle} · Innings ${eligibleInnings} · Over ${eligibleOver}`
                : isUpcomingNextInnings
                  ? `Upcoming Innings ${eligibleInnings} · Over ${eligibleOver}`
                  : `Target: Innings ${eligibleInnings} · Over ${eligibleOver}`}
            </span>
            <span className="text-[#10B981] font-medium">Open</span>
          </div>

          <div
            role="radiogroup"
            aria-label={`Select run bucket for ${isUpcomingNextCycle ? `Cycle ${eligibleCycle} ` : ''}Innings ${eligibleInnings} Over ${eligibleOver}`}
            className="grid grid-cols-3 gap-2"
          >
            {BUCKETS.map((b) => {
              const isSelected = selectedBucket === b.value;
              return (
                <button
                  key={b.value}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => {
                    setSelectedBucket(b.value);
                    setSubmitError(null);
                  }}
                  disabled={mutation.isPending}
                  className={`rounded-lg border px-2.5 py-2.5 text-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#10B981] ${
                    isSelected
                      ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                      : 'bg-[#172033] border-[#1F2937] text-[#F8FAFC] hover:border-[#374151]'
                  }`}
                >
                  <span className="block text-sm font-bold tabular-nums">{b.label}</span>
                  <span className="block text-[10px] text-[#94A3B8] mt-0.5">{b.hint}</span>
                </button>
              );
            })}
          </div>

          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 px-3 py-2 text-xs text-[#F8FAFC] flex items-center gap-2"
            >
              <AlertCircle className="h-3.5 w-3.5 text-[#F43F5E] shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <button
            type="button"
            disabled={!selectedBucket || mutation.isPending}
            onClick={() => {
              if (!selectedBucket) return;
              mutation.mutate({
                innings: eligibleInnings,
                over: eligibleOver,
                bucket: selectedBucket,
              });
            }}
            className="w-full rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 disabled:cursor-not-allowed text-[#090E17] font-semibold py-2 px-4 text-xs sm:text-sm transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#10B981]"
          >
            {mutation.isPending ? 'Submitting Prediction...' : `Lock Prediction for Over ${eligibleOver}`}
          </button>
        </div>
      )}

      {recentSettled.length > 0 && (
        <div className="pt-3 border-t border-[#1F2937] space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Your Recent Results
          </div>
          <ul className="space-y-1.5 text-xs">
            {recentSettled.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-[#172033] border border-[#1F2937] px-3 py-2"
              >
                <span className="text-[#94A3B8] tabular-nums">
                  Inn {p.innings} Ov {p.over}: <strong className="text-[#F8FAFC]">{p.bucket}</strong>{' '}
                  (actual {p.actualRuns} · {p.actualBucket})
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold tabular-nums shrink-0 ${
                    p.points === 10
                      ? 'text-[#10B981]'
                      : p.points === 3
                        ? 'text-[#38BDF8]'
                        : 'text-[#64748B]'
                  }`}
                >
                  {p.points > 0 && <Trophy className="h-3 w-3" aria-hidden="true" />}+{p.points} pts
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
