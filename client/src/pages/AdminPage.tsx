import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Play, Shield, ShieldAlert } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useIsOffline } from '../hooks/useIsOffline';
import { simulateBall } from '../services/api';

export function AdminPage() {
  const { user, isLoading } = useAuth();
  const isOffline = useIsOffline();
  const queryClient = useQueryClient();

  const simulateMutation = useMutation({
    mutationFn: () => simulateBall('demo'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['match', 'demo'] });
      void queryClient.invalidateQueries({ queryKey: ['match-balls', 'demo'] });
    },
  });

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10 text-sm text-kb-muted">
        Checking admin permissions...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div
          role="alert"
          className="kb-card rounded-2xl border border-kb-danger/35 bg-kb-surface p-6 flex items-start gap-3"
        >
          <AlertCircle className="h-5 w-5 text-kb-danger shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h1 className="text-base font-semibold text-kb-text">403 — Admin Access Required</h1>
            <p className="text-sm text-kb-muted mt-1">
              Your account ({user.email}) has role <code>{user.role}</code> and cannot trigger
              simulator controls.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <section className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-kb-border pb-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-kb-primary-soft border border-kb-primary/35 flex items-center justify-center shrink-0">
              <Shield className="h-5 w-5 text-kb-primary" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-kb-text font-['Space_Grotesk']">
                Admin Simulator Controls
              </h1>
              <p className="text-xs text-kb-muted mt-0.5">
                Privileged match-advancement operations for <code>demo</code>
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-kb-warning-soft text-kb-warning-text border border-kb-warning/35">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            Privileged Control
          </span>
        </div>

        <p className="text-sm text-kb-muted">
          Trigger a serialized delivery on the <code>demo</code> match via{' '}
          <code className="px-1.5 py-0.5 rounded bg-kb-elevated border border-kb-border text-kb-text text-xs">
            POST /api/matches/demo/simulate
          </code>
          .
        </p>

        <button
          type="button"
          onClick={() => simulateMutation.mutate()}
          disabled={isOffline || simulateMutation.isPending}
          className="inline-flex items-center gap-2 rounded-xl bg-kb-primary hover:bg-kb-primary-hover text-kb-on-primary font-semibold px-4 py-2.5 text-sm transition-colors disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          {isOffline
            ? 'Unavailable Offline'
            : simulateMutation.isPending
              ? 'Simulating...'
              : 'Simulate Next Delivery'}
        </button>

        {simulateMutation.isError && (
          <div
            role="alert"
            className="rounded-xl border border-kb-danger/35 bg-kb-danger-soft p-3 text-sm text-kb-text"
          >
            {simulateMutation.error instanceof Error
              ? simulateMutation.error.message
              : 'Simulation failed'}
          </div>
        )}

        {simulateMutation.isSuccess && (
          <div className="rounded-xl border border-kb-primary/35 bg-kb-primary-soft p-3 flex items-center gap-2.5 text-sm text-kb-primary">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              Committed seq #{simulateMutation.data.match.lastSeq} ·{' '}
              {simulateMutation.data.match.totalRuns}/{simulateMutation.data.match.wickets} (
              {simulateMutation.data.match.overs} ov)
            </span>
          </div>
        )}
      </section>
    </div>
  );
}
