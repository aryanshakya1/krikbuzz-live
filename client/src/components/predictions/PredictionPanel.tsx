import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Lock, LogIn, Target, Trophy } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useIsOffline } from '../../hooks/useIsOffline';
import type { ConnectionStatus } from '../../hooks/useMatchStream';
import { fetchMyPredictions, submitPrediction } from '../../services/api';
import type { MatchData, PredictionBucket } from '../../types/api';

const BUCKETS: { value: PredictionBucket; label: string; hint: string }[] = [
  { value: '0-5', label: '0–5', hint: 'Tight over' },
  { value: '6-10', label: '6–10', hint: 'Balanced' },
  { value: '11+', label: '11+', hint: 'Big over' },
];

export function PredictionPanel({
  match,
  connectionStatus = 'live',
  isUsingCachedSnapshot = false,
}: {
  match: MatchData;
  connectionStatus?: ConnectionStatus;
  isUsingCachedSnapshot?: boolean;
}) {
  const { user } = useAuth();
  const isOffline = useIsOffline();
  const queryClient = useQueryClient();
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isFan = user?.role === 'fan';
  const streamUnavailable =
    isOffline ||
    isUsingCachedSnapshot ||
    connectionStatus === 'offline' ||
    connectionStatus === 'reconnecting' ||
    connectionStatus === 'connecting' ||
    connectionStatus === 'synchronizing';

  const myPredictionsQuery = useQuery({
    queryKey: ['my-predictions', match.matchId, user?.id ?? 'anon'],
    queryFn: () => fetchMyPredictions(match.matchId),
    enabled: Boolean(user && isFan && !streamUnavailable),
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
      className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-kb-primary" aria-hidden="true" />
          <h2
            id="prediction-panel-heading"
            className="text-sm font-semibold uppercase tracking-wider text-kb-muted"
          >
            Over Prediction
          </h2>
        </div>
        <span className="text-[11px] text-kb-subtle tabular-nums">
          Exact +10 · Adjacent +3
        </span>
      </div>

      {streamUnavailable ? (
        <div className="rounded-xl border border-kb-warning/35 bg-kb-warning-soft p-3.5 flex items-center gap-2.5 text-xs text-kb-warning-text">
          <Lock className="h-4 w-4 text-kb-warning shrink-0" aria-hidden="true" />
          <span>
            {isOffline || connectionStatus === 'offline'
              ? 'Predictions are unavailable while offline.'
              : 'Predictions are paused while synchronizing live match state.'}
          </span>
        </div>
      ) : !user ? (
        <div className="rounded-xl border border-kb-border bg-kb-elevated p-3.5 space-y-3 text-sm">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-kb-muted">
              <span className="font-medium text-kb-text">Preview Run Ranges</span>
              <span>Sign in required</span>
            </div>
            <div className="grid grid-cols-3 gap-2" aria-hidden="true">
              {BUCKETS.map((b) => (
                <div
                  key={b.value}
                  className="rounded-xl border border-kb-border bg-kb-surface/70 px-2 py-2 text-center opacity-80"
                >
                  <span className="block text-sm font-bold tabular-nums text-kb-text">
                    {b.label}
                  </span>
                  <span className="block text-[10px] text-kb-muted mt-0.5">{b.hint}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="text-kb-muted text-xs leading-relaxed">
            Predict runs in the upcoming over to earn <strong className="text-kb-primary">+10 exact</strong> or{' '}
            <strong className="text-kb-info">+3 adjacent</strong> points. Sign in as a fan to participate.
          </p>
          <div className="flex items-center gap-2">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-kb-primary hover:bg-kb-primary-hover text-kb-on-primary transition-colors"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              Login to Predict
            </Link>
            <Link
              to="/signup"
              className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-medium bg-kb-surface hover:border-kb-strong text-kb-text border border-kb-border transition-colors"
            >
              Signup
            </Link>
          </div>
        </div>
      ) : !isFan ? (
        <div className="rounded-xl border border-kb-border bg-kb-elevated p-3.5 flex items-center gap-2.5 text-xs text-kb-muted">
          <Lock className="h-4 w-4 text-kb-warning shrink-0" aria-hidden="true" />
          <span>Predictions are restricted to fan accounts.</span>
        </div>
      ) : myPredictionsQuery.isLoading ? (
        <div className="space-y-2 animate-pulse motion-reduce:animate-none">
          <div className="h-4 w-40 bg-kb-elevated rounded" />
          <div className="h-10 w-full bg-kb-elevated rounded" />
        </div>
      ) : myPredictionsQuery.isError ? (
        <div
          role="alert"
          className="rounded-xl border border-kb-danger/35 bg-kb-danger-soft p-3 text-xs text-kb-text flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 text-kb-danger shrink-0" aria-hidden="true" />
          <span>Unable to load prediction status.</span>
        </div>
      ) : eligibleOver === null ? (
        <div className="rounded-xl border border-kb-border bg-kb-elevated p-3.5 flex items-center gap-2.5 text-xs text-kb-muted">
          <Lock className="h-4 w-4 text-kb-warning shrink-0" aria-hidden="true" />
          <span>
            {match.status === 'innings_break'
              ? 'Innings 2 Over 1 is already locked.'
              : match.status === 'completed'
                ? 'Next match cycle Over 1 is already locked.'
                : 'No upcoming overs remaining in this innings.'}
          </span>
        </div>
      ) : existingForEligible ? (
        <div className="rounded-xl border border-kb-primary/35 bg-kb-primary-soft p-3.5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2 text-kb-primary font-semibold">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Submitted for {isUpcomingNextCycle ? `Cycle ${existingForEligible.cycle} · ` : ''}Inn{' '}
              {existingForEligible.innings} · Over {existingForEligible.over}
            </span>
            <span className="px-2 py-0.5 rounded bg-kb-surface border border-kb-primary/30 tabular-nums">
              {existingForEligible.bucket} runs
            </span>
          </div>
          <p className="text-kb-muted">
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
            <span className="text-kb-text font-medium">
              {isUpcomingNextCycle
                ? `Upcoming Cycle ${eligibleCycle} · Innings ${eligibleInnings} · Over ${eligibleOver}`
                : isUpcomingNextInnings
                  ? `Upcoming Innings ${eligibleInnings} · Over ${eligibleOver}`
                  : `Target: Innings ${eligibleInnings} · Over ${eligibleOver}`}
            </span>
            <span className="text-kb-primary font-semibold">Open</span>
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
                  className={`rounded-xl border px-2.5 py-2.5 text-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary ${
                    isSelected
                      ? 'bg-kb-primary-soft border-kb-primary text-kb-primary'
                      : 'bg-kb-elevated border-kb-border text-kb-text hover:border-kb-strong'
                  }`}
                >
                  <span className="block text-sm font-bold tabular-nums">{b.label}</span>
                  <span className="block text-[10px] text-kb-muted mt-0.5">{b.hint}</span>
                </button>
              );
            })}
          </div>

          {submitError && (
            <div
              role="alert"
              className="rounded-xl border border-kb-danger/35 bg-kb-danger-soft px-3 py-2 text-xs text-kb-text flex items-center gap-2"
            >
              <AlertCircle className="h-3.5 w-3.5 text-kb-danger shrink-0" aria-hidden="true" />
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
            className="w-full rounded-xl bg-kb-primary hover:bg-kb-primary-hover disabled:opacity-50 disabled:cursor-not-allowed text-kb-on-primary font-semibold py-2.5 px-4 text-xs sm:text-sm transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
          >
            {mutation.isPending
              ? 'Submitting Prediction...'
              : `Lock Prediction for Over ${eligibleOver}`}
          </button>
        </div>
      )}

      {recentSettled.length > 0 && (
        <div className="pt-3 border-t border-kb-border space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-kb-muted">
            Your Recent Results
          </div>
          <ul className="space-y-1.5 text-xs">
            {recentSettled.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-kb-elevated border border-kb-border px-3 py-2"
              >
                <span className="text-kb-muted tabular-nums">
                  Inn {p.innings} Ov {p.over}: <strong className="text-kb-text">{p.bucket}</strong>{' '}
                  (actual {p.actualRuns} · {p.actualBucket})
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold tabular-nums shrink-0 ${
                    p.points === 10
                      ? 'text-kb-primary'
                      : p.points === 3
                        ? 'text-kb-info'
                        : 'text-kb-subtle'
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
