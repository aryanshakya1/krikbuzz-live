import { useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  Award,
  BarChart3,
  ClipboardList,
  MessageSquare,
  Radio,
  RefreshCw,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { AskMatchPanel } from '../components/ai/AskMatchPanel';
import { MatchAnalyticsPanel } from '../components/analytics/MatchAnalyticsPanel';
import { FanChatPanel } from '../components/chat/FanChatPanel';
import { BallFeedPanel } from '../components/commentary/BallFeedPanel';
import { LeaderboardPanel } from '../components/leaderboard/LeaderboardPanel';
import { PredictionPanel } from '../components/predictions/PredictionPanel';
import { MatchHeroCard } from '../components/scoreboard/MatchHeroCard';
import { ScorecardPanel } from '../components/scorecard/ScorecardPanel';
import { InningsSummaryPanel } from '../components/summary/InningsSummaryPanel';
import { useSharedMatchStream } from '../context/MatchStreamContext';

type TabId = 'live' | 'scorecard' | 'analytics' | 'summary' | 'chat' | 'ask';

const TABS: { id: TabId; label: string; icon: typeof Radio }[] = [
  { id: 'live', label: 'Live', icon: Radio },
  { id: 'scorecard', label: 'Scorecard', icon: ClipboardList },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'summary', label: 'Summary', icon: Award },
  { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
];

export function MatchCentrePage() {
  const {
    streamState,
    connectionStatus,
    error,
    lastSyncAt,
    lastSyncedIso,
    isUsingCachedSnapshot,
    reconnectNow,
  } = useSharedMatchStream();
  const [activeTab, setActiveTab] = useState<TabId>('live');
  const { match, balls, analytics } = streamState;
  const isOffline = connectionStatus === 'offline';
  const formattedSyncTime = lastSyncAt ?? (lastSyncedIso ? new Date(lastSyncedIso).toLocaleTimeString() : null);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = TABS[(index + 1) % TABS.length];
      if (next) setActiveTab(next.id);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = TABS[(index - 1 + TABS.length) % TABS.length];
      if (prev) setActiveTab(prev.id);
    }
  }

  if (!match && (connectionStatus === 'connecting' || connectionStatus === 'synchronizing')) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-6 animate-pulse space-y-4">
          <div className="h-4 w-40 bg-[#172033] rounded" />
          <div className="h-12 w-64 bg-[#172033] rounded" />
          <div className="h-4 w-full bg-[#172033] rounded" />
        </div>
        <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-6 animate-pulse space-y-3">
          <div className="h-4 w-48 bg-[#172033] rounded" />
          <div className="h-20 w-full bg-[#172033] rounded" />
        </div>
      </div>
    );
  }

  if (!match) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div
          role={isOffline ? 'status' : 'alert'}
          className={`rounded-xl border bg-[#111827] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            isOffline ? 'border-[#F59E0B]/30' : 'border-[#F43F5E]/30'
          }`}
        >
          <div className="flex items-start gap-3">
            {isOffline ? (
              <WifiOff className="h-5 w-5 text-[#F59E0B] shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-5 w-5 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div>
              <h1 className="text-base font-semibold text-[#F8FAFC]">
                {isOffline ? 'Offline mode' : 'Unable to load live match data'}
              </h1>
              <p className="text-sm text-[#94A3B8] mt-1">
                {isOffline
                  ? 'No offline scorecard is available yet. Connect to the internet once to synchronize match data.'
                  : (error ?? 'Check that the backend server and MongoDB are running.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={reconnectNow}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-[#172033] hover:bg-[#1F2937] text-[#F8FAFC] border border-[#1F2937] cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#10B981]"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const currentInnAnalytics =
    analytics.innings.find((inn) => inn.innings === match.currentInnings) ?? analytics.innings[0];
  const recentOvers = currentInnAnalytics?.overs.slice(-4) ?? [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {(isOffline || connectionStatus === 'reconnecting' || isUsingCachedSnapshot) && (
        <div
          role="status"
          className="rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
        >
          <div className="flex items-start sm:items-center gap-2.5 text-[#F8FAFC]">
            <WifiOff className="h-4 w-4 text-[#F59E0B] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            <div className="space-y-0.5">
              <span className="block font-medium text-[#FDE68A]">
                {isOffline
                  ? "You're offline — showing the last synchronized scorecard."
                  : 'Reconnecting to live stream — preserving last known score and recovering missed deliveries.'}
              </span>
              {formattedSyncTime && (
                <span className="block text-xs text-[#FCD34D]/80 tabular-nums">
                  Last synced: {formattedSyncTime}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={reconnectNow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#172033] hover:bg-[#1F2937] text-[#F8FAFC] border border-[#1F2937] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#10B981]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry Now
          </button>
        </div>
      )}

      {/* Full-width Premium Match Scoreboard */}
      <MatchHeroCard match={match} balls={balls} />

      {/* Accessible Tabs */}
      <div
        role="tablist"
        aria-label="Match centre views"
        className="flex items-center gap-2 border-b border-[#1F2937] pb-3 overflow-x-auto"
      >
        {TABS.map((tab, idx) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              role="tab"
              type="button"
              aria-selected={isSelected}
              aria-controls={`panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#10B981] ${
                isSelected
                  ? 'bg-[#10B981] text-[#090E17] font-semibold'
                  : 'bg-[#111827] text-[#94A3B8] border border-[#1F2937] hover:text-[#F8FAFC]'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Desktop 65% / 35% Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          className="lg:col-span-8 min-w-0"
        >
          {activeTab === 'live' && (
            <BallFeedPanel matchId={match.matchId} balls={balls} analytics={analytics} />
          )}
          {activeTab === 'scorecard' && <ScorecardPanel match={match} />}
          {activeTab === 'analytics' && (
            <MatchAnalyticsPanel match={match} analytics={analytics} />
          )}
          {activeTab === 'summary' && <InningsSummaryPanel match={match} />}
          {activeTab === 'chat' && (
            <FanChatPanel matchId={match.matchId} connectionStatus={connectionStatus} />
          )}
          {activeTab === 'ask' && <AskMatchPanel match={match} />}
        </div>

        {/* Secondary 35% Column: Sticky Predictions, Leaderboard & Match Summary */}
        <aside
          className="lg:col-span-4 lg:sticky lg:top-20 space-y-6 min-w-0"
          aria-label="Match summary"
        >
          <PredictionPanel match={match} />
          <LeaderboardPanel matchId={match.matchId} />
          <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#94A3B8]">
              Innings Snapshot
            </h2>
            {currentInnAnalytics ? (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-[#172033] border border-[#1F2937] p-3">
                  <dt className="text-[11px] text-[#94A3B8]">Boundaries</dt>
                  <dd className="text-lg font-bold tabular-nums text-[#10B981] mt-0.5">
                    {currentInnAnalytics.totalBoundaries}
                  </dd>
                </div>
                <div className="rounded-lg bg-[#172033] border border-[#1F2937] p-3">
                  <dt className="text-[11px] text-[#94A3B8]">Dot-Ball %</dt>
                  <dd className="text-lg font-bold tabular-nums text-[#F8FAFC] mt-0.5">
                    {currentInnAnalytics.dotBallPercentage.toFixed(1)}%
                  </dd>
                </div>
                <div className="rounded-lg bg-[#172033] border border-[#1F2937] p-3">
                  <dt className="text-[11px] text-[#94A3B8]">Extras</dt>
                  <dd className="text-lg font-bold tabular-nums text-[#F59E0B] mt-0.5">
                    {currentInnAnalytics.extras}
                  </dd>
                </div>
                <div className="rounded-lg bg-[#172033] border border-[#1F2937] p-3">
                  <dt className="text-[11px] text-[#94A3B8]">Wickets</dt>
                  <dd className="text-lg font-bold tabular-nums text-[#F43F5E] mt-0.5">
                    {currentInnAnalytics.wickets}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs text-[#64748B]">Waiting for deliveries in this innings.</p>
            )}
          </div>

          <div className="rounded-xl border border-[#1F2937] bg-[#111827] p-5 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#94A3B8]">
              Recent Overs
            </h2>
            {recentOvers.length === 0 ? (
              <p className="text-xs text-[#64748B]">No completed or active overs yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {recentOvers
                  .slice()
                  .reverse()
                  .map((ov) => (
                    <li
                      key={ov.over}
                      className="flex items-center justify-between rounded-lg bg-[#172033] border border-[#1F2937] px-3.5 py-2"
                    >
                      <span className="font-medium text-[#F8FAFC] tabular-nums">
                        Over {ov.over}
                      </span>
                      <span className="text-xs text-[#94A3B8] tabular-nums">
                        {ov.runs} run{ov.runs === 1 ? '' : 's'}
                        {ov.wickets > 0 ? ` · ${ov.wickets}W` : ''} · {ov.cumulativeRuns} total
                      </span>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
