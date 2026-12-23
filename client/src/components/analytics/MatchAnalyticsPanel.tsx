import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { InningsAnalytics, MatchData } from '../../types/api';

export function MatchAnalyticsPanel({
  match,
  analytics,
}: {
  match: MatchData;
  analytics: { cycle: number; innings: InningsAnalytics[] };
}) {
  const currentInnAnalytics =
    analytics.innings.find((inn) => inn.innings === match.currentInnings) ?? analytics.innings[0];

  const inn1 = analytics.innings.find((inn) => inn.innings === 1);
  const inn2 = analytics.innings.find((inn) => inn.innings === 2);

  const maxOver = Math.max(
    ...(inn1?.overs.map((o) => o.over) ?? [0]),
    ...(inn2?.overs.map((o) => o.over) ?? [0]),
  );
  const comparisonData = Array.from({ length: maxOver }, (_, idx) => {
    const over = idx + 1;
    return {
      over: `Ov ${over}`,
      inn1: inn1?.overs.find((o) => o.over === over)?.cumulativeRuns ?? null,
      inn2: inn2?.overs.find((o) => o.over === over)?.cumulativeRuns ?? null,
    };
  });

  if (!currentInnAnalytics || currentInnAnalytics.overs.length === 0) {
    return (
      <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-6 text-sm text-[#94A3B8]">
        Match analytics will appear once the first deliveries are recorded in this match.
      </div>
    );
  }

  const completedOversCount = Math.floor(currentInnAnalytics.legalBalls / 6);
  const inningsActive =
    match.status === 'live' && currentInnAnalytics.innings === match.currentInnings;
  const lastOverNumber =
    currentInnAnalytics.overs[currentInnAnalytics.overs.length - 1]?.over ?? 0;
  const lastOverEntry = currentInnAnalytics.overs[currentInnAnalytics.overs.length - 1];
  const hasActiveIncompleteOver =
    inningsActive && lastOverEntry !== undefined && lastOverEntry.legalBalls < 6;
  const endedMidOver =
    !inningsActive && lastOverEntry !== undefined && lastOverEntry.legalBalls < 6;

  const boundaryRuns = currentInnAnalytics.totalFours * 4 + currentInnAnalytics.totalSixes * 6;
  const totalInningsRuns = lastOverEntry?.cumulativeRuns ?? 0;
  const boundaryRunPct =
    totalInningsRuns > 0 && Number.isFinite(boundaryRuns / totalInningsRuns)
      ? Math.min(100, (boundaryRuns / totalInningsRuns) * 100).toFixed(1)
      : '0.0';

  const bestOver = currentInnAnalytics.overs.reduce((best, cur) =>
    cur.runs > best.runs ? cur : best,
  );
  const isBestOverInProgress =
    inningsActive && bestOver.over === lastOverNumber && bestOver.legalBalls < 6;

  return (
    <section aria-labelledby="analytics-heading" className="space-y-6">
      {/* Unique, non-redundant analytics summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4">
          <span className="text-xs text-[#94A3B8] block">Boundary Run Share</span>
          <span className="text-xl font-bold tabular-nums text-[#10B981] mt-1 block">
            {boundaryRunPct}%
          </span>
          <span className="text-[11px] text-[#64748B] tabular-nums">
            {boundaryRuns} of {totalInningsRuns} runs ({currentInnAnalytics.totalFours}x4 ·{' '}
            {currentInnAnalytics.totalSixes}x6)
          </span>
        </div>

        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4">
          <span className="text-xs text-[#94A3B8] block">Highest-Scoring Over</span>
          <span className="text-xl font-bold tabular-nums text-[#F8FAFC] mt-1 block">
            {bestOver.runs} runs
          </span>
          <span className="text-[11px] text-[#64748B] tabular-nums">
            Over {bestOver.over} (
            {bestOver.legalBalls >= 6
              ? 'Completed'
              : isBestOverInProgress
                ? 'In Progress'
                : 'Innings Ended'}
            )
          </span>
        </div>

        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4">
          <span className="text-xs text-[#94A3B8] block">Over Status</span>
          <span className="text-xl font-bold tabular-nums text-[#38BDF8] mt-1 block">
            {completedOversCount} / 20
          </span>
          <span className="text-[11px] text-[#64748B]">
            {hasActiveIncompleteOver
              ? 'Active over in progress'
              : endedMidOver
                ? `Innings ended at ${Math.floor(currentInnAnalytics.legalBalls / 6)}.${currentInnAnalytics.legalBalls % 6} ov`
                : 'All bowled overs completed'}
          </span>
        </div>
      </div>

      {/* Runs Per Over Chart */}
      <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 id="analytics-heading" className="text-base font-semibold text-[#F8FAFC]">
              Runs Per Over (Innings {currentInnAnalytics.innings})
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Match {analytics.cycle} · Completed overs vs current over
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[#94A3B8]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#10B981]" aria-hidden="true" />
              Completed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#F59E0B]" aria-hidden="true" />
              In Progress
            </span>
          </div>
        </div>

        <div className="h-56 sm:h-64 w-full" aria-label="Runs per over bar chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={currentInnAnalytics.overs}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1F2937" />
              <XAxis
                dataKey="over"
                stroke="#94A3B8"
                fontSize={12}
                tickFormatter={(v) => `Ov ${v}`}
              />
              <YAxis stroke="#94A3B8" fontSize={12} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#172033',
                  borderColor: '#1F2937',
                  color: '#F8FAFC',
                  borderRadius: '0.5rem',
                }}
                formatter={(value, _name, props) => {
                  const payload = props?.payload as { over?: number; legalBalls?: number } | undefined;
                  const isCompleted = (payload?.legalBalls ?? 0) >= 6;
                  const isActive =
                    inningsActive && !isCompleted && payload?.over === lastOverNumber;
                  const statusLabel = isCompleted
                    ? ' (Completed)'
                    : isActive
                      ? ' (In Progress)'
                      : ' (Innings Ended)';
                  return [`${value} runs${statusLabel}`, 'Runs'];
                }}
                labelFormatter={(label) => `Over ${label}`}
              />
              <Bar dataKey="runs" name="Runs" radius={[4, 4, 0, 0]}>
                {currentInnAnalytics.overs.map((entry) => (
                  <Cell
                    key={`over-${entry.over}`}
                    fill={entry.legalBalls >= 6 ? '#10B981' : '#F59E0B'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Cumulative Progression / Innings Comparison */}
      <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4 sm:p-6">
        <h3 className="text-base font-semibold text-[#F8FAFC]">
          Cumulative Runs Progression {inn2 ? '· Innings Comparison' : ''}
        </h3>
        <p className="text-xs text-[#94A3B8] mt-0.5 mb-4">
          Total score progression across overs in Match {analytics.cycle}
        </p>
        <div className="h-56 sm:h-64 w-full" aria-label="Cumulative runs progression line chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={comparisonData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1F2937" />
              <XAxis dataKey="over" stroke="#94A3B8" fontSize={12} />
              <YAxis stroke="#94A3B8" fontSize={12} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#172033',
                  borderColor: '#1F2937',
                  color: '#F8FAFC',
                  borderRadius: '0.5rem',
                }}
              />
              <Legend />
              {inn1 && (
                <Line
                  type="monotone"
                  dataKey="inn1"
                  name={`${match.teams.home.shortName} (Inn 1)`}
                  stroke="#10B981"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls={false}
                />
              )}
              {inn2 && (
                <Line
                  type="monotone"
                  dataKey="inn2"
                  name={`${match.teams.away.shortName} (Inn 2)`}
                  stroke="#38BDF8"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls={false}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
