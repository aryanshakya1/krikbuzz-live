import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Play, Shield } from 'lucide-react';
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
      <div className="max-w-3xl mx-auto px-4 py-10 text-sm text-[#94A3B8]">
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
          className="rounded-xl border border-[#F43F5E]/30 bg-[#111827] p-6 flex items-start gap-3"
        >
          <AlertCircle className="h-5 w-5 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h1 className="text-base font-semibold text-[#F8FAFC]">403 — Admin Access Required</h1>
            <p className="text-sm text-[#94A3B8] mt-1">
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
      <section className="rounded-xl border border-[#1F2937] bg-[#111827] p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Shield className="h-5 w-5 text-[#10B981]" aria-hidden="true" />
          <h1 className="text-xl font-bold text-[#F8FAFC] font-['Space_Grotesk']">
            Admin Simulator Controls
          </h1>
        </div>
        <p className="text-sm text-[#94A3B8]">
          Trigger a serialized delivery on the <code>demo</code> match via{' '}
          <code>POST /api/matches/demo/simulate</code>.
        </p>

        <button
          type="button"
          onClick={() => simulateMutation.mutate()}
          disabled={isOffline || simulateMutation.isPending}
          className="inline-flex items-center gap-2 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#090E17] font-semibold px-4 py-2.5 text-sm transition-colors disabled:opacity-60 cursor-pointer"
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
            className="rounded-lg border border-[#F43F5E]/30 bg-[#F43F5E]/10 p-3 text-sm text-[#F8FAFC]"
          >
            {simulateMutation.error instanceof Error
              ? simulateMutation.error.message
              : 'Simulation failed'}
          </div>
        )}

        {simulateMutation.isSuccess && (
          <div className="rounded-lg border border-[#10B981]/30 bg-[#10B981]/10 p-3 flex items-center gap-2.5 text-sm text-[#10B981]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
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
