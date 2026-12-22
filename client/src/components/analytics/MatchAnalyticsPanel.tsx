import {
  Bar,
  BarChart,
  CartesianGrid,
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

  // Merge cumulative runs per over for innings comparison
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
        Match analytics will appear once the first deliveries are recorded in this cycle.
      </div>
    );
  }

  return (
    <section aria-labelledby="analytics-heading" className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4">
          <span className="text-xs text-[#94A3B8] block">Boundaries</span>
          <span className="text-xl font-bold tabular-nums text-[#10B981] mt-1 block">
            {currentInnAnalytics.totalBoundaries}
          </span>
          <span className="text-[11px] text-[#64748B] tabular-nums">
            {currentInnAnalytics.totalFours} fours · {currentInnAnalytics.totalSixes} sixes
          </span>
        </div>

        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4">
          <span className="text-xs text-[#94A3B8] block">Dot-Ball %</span>
          <span className="text-xl font-bold tabular-nums text-[#F8FAFC] mt-1 block">
            {currentInnAnalytics.dotBallPercentage.toFixed(1)}%
          </span>
          <span className="text-[11px] text-[#64748B] tabular-nums">
            {currentInnAnalytics.dotBalls}/{currentInnAnalytics.legalBalls} legal balls
          </span>
        </div>

        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4">
          <span className="text-xs text-[#94A3B8] block">Extras</span>
          <span className="text-xl font-bold tabular-nums text-[#F59E0B] mt-1 block">
            {currentInnAnalytics.extras}
          </span>
          <span className="text-[11px] text-[#64748B]">Wides &amp; no-balls</span>
        </div>

        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-4">
          <span className="text-xs text-[#94A3B8] block">Wickets</span>
          <span className="text-xl font-bold tabular-nums text-[#F43F5E] mt-1 block">
            {currentInnAnalytics.wickets}
          </span>
          <span className="text-[11px] text-[#64748B]">Innings {currentInnAnalytics.innings}</span>
        </div>
      </div>

      {/* Runs Per Over Chart */}
      <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6">
        <h2 id="analytics-heading" className="text-base font-semibold text-[#F8FAFC]">
          Runs Per Over (Innings {currentInnAnalytics.innings})
        </h2>
        <p className="text-xs text-[#94A3B8] mt-0.5 mb-4">
          Includes incomplete overs and extras for Match #{analytics.cycle}
        </p>
        <div className="h-64 w-full" aria-label="Runs per over bar chart">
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
              />
              <Bar dataKey="runs" name="Runs" fill="#10B981" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Cumulative Progression / Innings Comparison */}
      <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 sm:p-6">
        <h3 className="text-base font-semibold text-[#F8FAFC]">
          Cumulative Runs Progression {inn2 ? '· Innings Comparison' : ''}
        </h3>
        <p className="text-xs text-[#94A3B8] mt-0.5 mb-4">
          Total score progression across overs in Match #{analytics.cycle}
        </p>
        <div className="h-64 w-full" aria-label="Cumulative runs progression line chart">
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
