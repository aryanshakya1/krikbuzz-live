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
import { BrandLogo } from '../components/branding/BrandLogo';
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
  const formattedSyncTime =
    lastSyncAt ?? (lastSyncedIso ? new Date(lastSyncedIso).toLocaleTimeString() : null);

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
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-5">
        <div className="rounded-2xl border border-kb-border bg-kb-surface p-6 flex items-center gap-3">
          <BrandLogo size="lg" className="animate-pulse motion-reduce:animate-none" />
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-kb-text">Connecting to Krikbuzz Live</p>
            <p className="text-xs text-kb-muted">
              Synchronizing latest authoritative match state and ball stream...
            </p>
          </div>
        </div>
        <div className="rounded-2xl border border-kb-border bg-kb-surface p-5 animate-pulse motion-reduce:animate-none space-y-3">
          <div className="h-4 w-48 bg-kb-elevated rounded" />
          <div className="h-16 w-full bg-kb-elevated rounded" />
        </div>
      </div>
    );
  }

  if (!match) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div
          role={isOffline ? 'status' : 'alert'}
          className={`kb-card rounded-2xl border bg-kb-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            isOffline ? 'border-kb-warning/40' : 'border-kb-danger/40'
          }`}
        >
          <div className="flex items-start gap-3">
            {isOffline ? (
              <WifiOff className="h-5 w-5 text-kb-warning shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-5 w-5 text-kb-danger shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div>
              <h1 className="text-base font-semibold text-kb-text">
                {isOffline ? 'Offline mode' : 'Unable to load live match data'}
              </h1>
              <p className="text-sm text-kb-muted mt-1">
                {isOffline
                  ? 'No offline scorecard is available yet. Connect to the internet once to synchronize match data.'
                  : (error ?? 'Check that the backend server and MongoDB are running.')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={reconnectNow}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-kb-elevated hover:border-kb-strong text-kb-text border border-kb-border cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-kb-primary"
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
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 py-3 sm:py-5 space-y-4 sm:space-y-5">
      {(isOffline || connectionStatus === 'reconnecting' || isUsingCachedSnapshot) && (
        <div
          role="status"
          className="rounded-xl border border-kb-warning/40 bg-kb-warning-soft px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
        >
          <div className="flex items-start sm:items-center gap-2.5 text-kb-text">
            <WifiOff
              className="h-4 w-4 text-kb-warning shrink-0 mt-0.5 sm:mt-0"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <span className="block font-medium text-kb-warning-text">
                {isOffline
                  ? "You're offline — showing the last synchronized scorecard."
                  : 'Reconnecting to live stream — preserving last known score and recovering missed deliveries.'}
              </span>
              {formattedSyncTime && (
                <span className="block text-xs text-kb-warning-text/80 tabular-nums">
                  Last synced: {formattedSyncTime}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={reconnectNow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-kb-elevated hover:border-kb-strong text-kb-text border border-kb-border cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry Now
          </button>
        </div>
      )}

      {/* Full-width Premium Match Scoreboard */}
      <MatchHeroCard
        match={match}
        balls={balls}
        connectionStatus={connectionStatus}
        isUsingCachedSnapshot={isUsingCachedSnapshot}
      />

      {/* Accessible Tabs */}
      <div
        role="tablist"
        aria-label="Match centre views"
        className="flex items-center gap-1.5 sm:gap-2 border-b border-kb-border pb-3 overflow-x-auto"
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
              onClick={(e) => {
                setActiveTab(tab.id);
                e.currentTarget.scrollIntoView?.({
                  behavior: 'smooth',
                  inline: 'nearest',
                  block: 'nearest',
                });
              }}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`inline-flex items-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kb-primary ${
                isSelected
                  ? 'bg-kb-primary text-kb-on-primary font-semibold shadow-sm'
                  : 'bg-kb-surface text-kb-muted border border-kb-border hover:text-kb-text hover:border-kb-strong'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Desktop 65% / 35% Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        <div
          id={`panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          className="lg:col-span-8 min-w-0"
        >
          {activeTab === 'live' && (
            <BallFeedPanel
              matchId={match.matchId}
              balls={balls}
              analytics={analytics}
              connectionStatus={connectionStatus}
              isUsingCachedSnapshot={isUsingCachedSnapshot}
            />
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
          className="lg:col-span-4 lg:sticky lg:top-20 space-y-5 sm:space-y-6 min-w-0"
          aria-label="Match summary"
        >
          <PredictionPanel
            match={match}
            connectionStatus={connectionStatus}
            isUsingCachedSnapshot={isUsingCachedSnapshot}
          />
          <LeaderboardPanel
            matchId={match.matchId}
            connectionStatus={connectionStatus}
            isUsingCachedSnapshot={isUsingCachedSnapshot}
          />
          <div className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-kb-muted">
              Innings Snapshot
            </h2>
            {currentInnAnalytics ? (
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-kb-elevated border border-kb-border p-3">
                  <dt className="text-[11px] text-kb-muted">Boundaries</dt>
                  <dd className="text-lg font-bold tabular-nums text-kb-primary mt-0.5">
                    {currentInnAnalytics.totalBoundaries}
                  </dd>
                </div>
                <div className="rounded-xl bg-kb-elevated border border-kb-border p-3">
                  <dt className="text-[11px] text-kb-muted">Dot-Ball %</dt>
                  <dd className="text-lg font-bold tabular-nums text-kb-text mt-0.5">
                    {currentInnAnalytics.dotBallPercentage.toFixed(1)}%
                  </dd>
                </div>
                <div className="rounded-xl bg-kb-elevated border border-kb-border p-3">
                  <dt className="text-[11px] text-kb-muted">Extras</dt>
                  <dd className="text-lg font-bold tabular-nums text-kb-warning mt-0.5">
                    {currentInnAnalytics.extras}
                  </dd>
                </div>
                <div className="rounded-xl bg-kb-elevated border border-kb-border p-3">
                  <dt className="text-[11px] text-kb-muted">Wickets</dt>
                  <dd className="text-lg font-bold tabular-nums text-kb-danger mt-0.5">
                    {currentInnAnalytics.wickets}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs text-kb-subtle">Waiting for deliveries in this innings.</p>
            )}
          </div>

          <div className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-5 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-kb-muted">
              Recent Overs
            </h2>
            {recentOvers.length === 0 ? (
              <p className="text-xs text-kb-subtle">No completed or active overs yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {recentOvers
                  .slice()
                  .reverse()
                  .map((ov) => (
                    <li
                      key={ov.over}
                      className="flex items-center justify-between rounded-xl bg-kb-elevated border border-kb-border px-3.5 py-2"
                    >
                      <span className="font-medium text-kb-text tabular-nums">Over {ov.over}</span>
                      <span className="text-xs text-kb-muted tabular-nums">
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
