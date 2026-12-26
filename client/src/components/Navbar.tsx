import { useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  Download,
  LogIn,
  LogOut,
  Menu,
  Radio,
  RefreshCw,
  Shield,
  Sparkles,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSharedMatchStream } from '../context/MatchStreamContext';
import type { ConnectionStatus } from '../hooks/useMatchStream';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { ThemeSelector } from './ThemeSelector';

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function getStatusBadge(status: ConnectionStatus): {
  label: string;
  dotClass: string;
  pillClass: string;
} {
  switch (status) {
    case 'live':
      return {
        label: 'Live',
        dotClass: 'bg-kb-primary',
        pillClass: 'bg-kb-primary-soft text-kb-primary border-kb-primary/35',
      };
    case 'synchronizing':
      return {
        label: 'Syncing',
        dotClass: 'bg-kb-info animate-pulse motion-reduce:animate-none',
        pillClass: 'bg-kb-info-soft text-kb-info border-kb-info/35',
      };
    case 'reconnecting':
      return {
        label: 'Reconnecting',
        dotClass: 'bg-kb-warning animate-pulse motion-reduce:animate-none',
        pillClass: 'bg-kb-warning-soft text-kb-warning-text border-kb-warning/35',
      };
    case 'offline':
      return {
        label: 'Offline',
        dotClass: 'bg-kb-danger',
        pillClass: 'bg-kb-danger-soft text-kb-danger border-kb-danger/35',
      };
    default:
      return {
        label: 'Connecting',
        dotClass: 'bg-kb-info animate-pulse motion-reduce:animate-none',
        pillClass: 'bg-kb-info-soft text-kb-info border-kb-info/35',
      };
  }
}

export function Navbar() {
  const { user, logout } = useAuth();
  const {
    connectionStatus,
    streamState,
    lastSyncAt,
    lastLatencyMs,
    replayedCount,
    reconnectAttempt,
    reconnectNow,
  } = useSharedMatchStream();

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const pwa = usePwaInstall();
  const push = usePushNotifications('demo');

  const badge = getStatusBadge(connectionStatus);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kb-primary ${
      isActive
        ? 'bg-kb-elevated text-kb-text border border-kb-strong'
        : 'text-kb-muted hover:text-kb-text border border-transparent'
    }`;

  return (
    <header className="border-b border-kb-border bg-kb-header backdrop-blur-sm sticky top-0 z-30 transition-colors">
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
        <Link
          to="/"
          className="flex items-center gap-2.5 min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kb-primary rounded-lg"
        >
          <div className="h-9 w-9 rounded-xl bg-kb-primary-soft border border-kb-primary/35 flex items-center justify-center shrink-0">
            <Radio className="h-5 w-5 text-kb-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="block text-base sm:text-lg font-bold tracking-tight text-kb-text truncate font-['Space_Grotesk']">
              Krikbuzz Live
            </span>
            <span className="hidden lg:block text-[11px] text-kb-muted truncate">
              Every ball. Every moment. Beyond the score.
            </span>
          </div>
        </Link>

        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
          <NavLink to="/" className={navLinkClass} end>
            Match Centre
          </NavLink>
          <NavLink to="/system-status" className={navLinkClass}>
            <span className="inline-flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              System Status
            </span>
          </NavLink>
          {user?.role === 'admin' && (
            <NavLink to="/admin" className={navLinkClass}>
              <span className="inline-flex items-center gap-1.5 text-kb-primary">
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                Admin
              </span>
            </NavLink>
          )}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2 relative shrink-0">
          {pwa.updateAvailable && (
            <button
              type="button"
              onClick={pwa.applyUpdate}
              aria-label="Update Krikbuzz Live to latest version"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-kb-info-soft text-kb-info border border-kb-info/35 hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Update</span>
            </button>
          )}

          {pwa.canInstall && (
            <button
              type="button"
              onClick={() => void pwa.promptInstall()}
              aria-label="Install Krikbuzz Live app"
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-kb-primary-soft text-kb-primary border border-kb-primary/35 hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Install App</span>
            </button>
          )}

          {pwa.showIosGuide && (
            <button
              type="button"
              onClick={() => {
                setIosGuideOpen((prev) => !prev);
                setPushOpen(false);
                setDetailsOpen(false);
              }}
              aria-expanded={iosGuideOpen}
              aria-label="How to install on iOS"
              className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-medium bg-kb-elevated text-kb-muted border border-kb-border hover:text-kb-text transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Install</span>
            </button>
          )}

          {iosGuideOpen && pwa.showIosGuide && (
            <div
              role="dialog"
              aria-label="iOS installation instructions"
              className="absolute right-0 top-12 w-72 rounded-xl border border-kb-strong bg-kb-surface p-4 shadow-xl z-40 space-y-2 text-xs text-kb-muted"
            >
              <div className="flex items-center justify-between text-kb-text font-semibold">
                <span>Install on iPhone / iPad</span>
                <button
                  type="button"
                  onClick={() => setIosGuideOpen(false)}
                  aria-label="Close iOS install guide"
                  className="text-kb-muted hover:text-kb-text cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p>
                Tap the Safari <strong className="text-kb-text">Share</strong> button, then choose{' '}
                <strong className="text-kb-text">Add to Home Screen</strong> for offline scorecard access.
              </p>
            </div>
          )}

          <ThemeSelector />

          <button
            type="button"
            onClick={() => {
              setPushOpen((prev) => !prev);
              setDetailsOpen(false);
              setIosGuideOpen(false);
            }}
            aria-expanded={pushOpen}
            aria-label={
              push.isSubscribed
                ? 'Wicket alerts enabled'
                : 'Wicket push notification settings'
            }
            className={`relative inline-flex items-center justify-center h-8 w-8 sm:h-9 sm:w-9 rounded-lg border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kb-primary ${
              push.isSubscribed
                ? 'bg-kb-primary-soft text-kb-primary border-kb-primary/40 hover:opacity-90'
                : 'bg-kb-elevated text-kb-muted border-kb-border hover:text-kb-text hover:border-kb-strong'
            }`}
          >
            {push.state === 'denied' || push.state === 'unsupported' ? (
              <BellOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Bell className="h-4 w-4" aria-hidden="true" />
            )}
            {push.isSubscribed && (
              <span
                className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-kb-primary"
                aria-hidden="true"
              />
            )}
          </button>

          {pushOpen && (
            <div
              role="dialog"
              aria-label="Wicket push notifications"
              className="absolute right-0 top-12 w-72 sm:w-80 rounded-xl border border-kb-strong bg-kb-surface p-4 shadow-xl z-40 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between border-b border-kb-border pb-2">
                <span className="font-semibold text-kb-text flex items-center gap-1.5">
                  <Bell className="h-3.5 w-3.5 text-kb-primary" aria-hidden="true" />
                  Wicket Alerts
                </span>
                <button
                  type="button"
                  onClick={() => setPushOpen(false)}
                  aria-label="Close wicket alerts menu"
                  className="text-kb-muted hover:text-kb-text cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p className="text-kb-muted leading-relaxed">
                Get wicket alerts even when Krikbuzz Live is closed. You can turn notifications off anytime.
              </p>

              {push.errorMessage && (
                <p
                  role="alert"
                  className="text-kb-danger bg-kb-danger-soft border border-kb-danger/35 rounded-lg px-2.5 py-2"
                >
                  {push.errorMessage}
                </p>
              )}

              {push.state === 'unsupported' && (
                <p className="text-kb-muted">
                  Background push notifications are not supported in this browser.
                </p>
              )}

              {push.state === 'disabled' && (
                <p className="text-kb-muted">
                  Wicket push alerts are currently disabled on this server.
                </p>
              )}

              {push.state === 'auth_required' && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-kb-muted">Sign in to enable alerts.</span>
                  <Link
                    to="/login"
                    onClick={() => setPushOpen(false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold bg-kb-primary text-kb-on-primary hover:bg-kb-primary-hover transition-colors"
                  >
                    Sign in
                  </Link>
                </div>
              )}

              {push.state === 'denied' && (
                <p className="text-kb-warning-text bg-kb-warning-soft border border-kb-warning/35 rounded-lg px-2.5 py-2">
                  Notifications are blocked in your browser settings. Allow notifications for this site in browser settings to re-enable.
                </p>
              )}

              {push.state === 'offline' && (
                <p className="text-kb-muted">
                  You are offline. Connect to the internet to update notification preferences.
                </p>
              )}

              {(push.state === 'subscribed' || push.state === 'unsubscribing') && (
                <div className="space-y-2 pt-1">
                  <p className="text-kb-primary font-medium">
                    Wicket alerts are active for this browser.
                  </p>
                  <button
                    type="button"
                    disabled={push.state === 'unsubscribing'}
                    onClick={() => void push.unsubscribe()}
                    className="w-full px-3 py-2 rounded-lg font-semibold bg-kb-elevated text-kb-text border border-kb-border hover:border-kb-danger/50 hover:text-kb-danger disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {push.state === 'unsubscribing' ? 'Turning off...' : 'Turn off wicket alerts'}
                  </button>
                </div>
              )}

              {(push.state === 'prompt' ||
                push.state === 'granted_unsubscribed' ||
                push.state === 'subscribing' ||
                push.state === 'error') && (
                <button
                  type="button"
                  disabled={push.state === 'subscribing'}
                  onClick={() => void push.subscribe()}
                  className="w-full px-3 py-2 rounded-lg font-semibold bg-kb-primary text-kb-on-primary hover:bg-kb-primary-hover disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {push.state === 'subscribing' ? 'Enabling...' : 'Enable Wicket Alerts'}
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setDetailsOpen((prev) => !prev);
              setPushOpen(false);
              setIosGuideOpen(false);
            }}
            aria-expanded={detailsOpen}
            aria-label={`Stream status: ${badge.label}`}
            className={`inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kb-primary ${badge.pillClass}`}
          >
            <span className={`h-2 w-2 rounded-full ${badge.dotClass}`} aria-hidden="true" />
            <span className="hidden sm:inline">{badge.label}</span>
          </button>

          {detailsOpen && (
            <div
              role="dialog"
              aria-label="Stream diagnostics"
              className="absolute right-0 top-12 w-72 rounded-xl border border-kb-strong bg-kb-surface p-4 shadow-xl z-40 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between border-b border-kb-border pb-2">
                <span className="font-semibold text-kb-text flex items-center gap-1.5">
                  {connectionStatus === 'offline' ? (
                    <WifiOff className="h-3.5 w-3.5 text-kb-danger" aria-hidden="true" />
                  ) : (
                    <Wifi className="h-3.5 w-3.5 text-kb-primary" aria-hidden="true" />
                  )}
                  WebSocket Stream
                </span>
                <button
                  type="button"
                  onClick={() => setDetailsOpen(false)}
                  aria-label="Close stream diagnostics"
                  className="text-kb-muted hover:text-kb-text cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <dl className="space-y-1.5 text-kb-muted">
                <div className="flex justify-between">
                  <dt>Status</dt>
                  <dd className="text-kb-text font-medium">{badge.label}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Processed Seq</dt>
                  <dd className="text-kb-primary font-semibold tabular-nums">#{streamState.lastSeq}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Last Sync</dt>
                  <dd className="text-kb-text tabular-nums">{lastSyncAt ?? 'Pending'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Replayed on Sync</dt>
                  <dd className="text-kb-text tabular-nums">{replayedCount}</dd>
                </div>
                {lastLatencyMs !== null && (
                  <div className="flex justify-between">
                    <dt>Last Delivery Latency</dt>
                    <dd className="text-kb-text tabular-nums">{lastLatencyMs} ms</dd>
                  </div>
                )}
                {reconnectAttempt > 0 && (
                  <div className="flex justify-between">
                    <dt>Reconnect Attempt</dt>
                    <dd className="text-kb-warning tabular-nums">{reconnectAttempt}</dd>
                  </div>
                )}
              </dl>
              <button
                type="button"
                onClick={() => {
                  reconnectNow();
                  setDetailsOpen(false);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-kb-elevated hover:border-kb-strong text-kb-text border border-kb-border font-medium cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Reconnect Stream
              </button>
            </div>
          )}

          <div className="hidden md:flex items-center gap-2">
            {user ? (
              <>
                <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-kb-elevated border border-kb-border text-xs text-kb-text">
                  <span className="h-5 w-5 rounded-full bg-kb-primary-soft text-kb-primary font-bold text-[10px] flex items-center justify-center">
                    {getInitials(user.name)}
                  </span>
                  <span className="font-medium truncate max-w-28">{user.name}</span>
                  <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-kb-primary-soft text-kb-primary font-semibold">
                    {user.role}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={logout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-kb-elevated hover:border-kb-strong text-kb-text border border-kb-border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Logout
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-kb-elevated hover:border-kb-strong text-kb-text border border-kb-border transition-colors focus-visible:outline-2 focus-visible:outline-kb-primary"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  Login
                </Link>
                <Link
                  to="/signup"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-kb-primary hover:bg-kb-primary-hover text-kb-on-primary transition-colors focus-visible:outline-2 focus-visible:outline-kb-primary"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Signup
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-label="Toggle navigation menu"
            className="md:hidden inline-flex items-center justify-center h-8 w-8 rounded-lg border border-kb-border bg-kb-elevated text-kb-text cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="md:hidden border-t border-kb-border bg-kb-surface px-4 py-3 space-y-2">
          <div className="flex flex-col gap-1">
            <NavLink
              to="/"
              onClick={() => setMobileMenuOpen(false)}
              className={navLinkClass}
              end
            >
              Match Centre
            </NavLink>
            <NavLink
              to="/system-status"
              onClick={() => setMobileMenuOpen(false)}
              className={navLinkClass}
            >
              System Status
            </NavLink>
            {user?.role === 'admin' && (
              <NavLink
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className={navLinkClass}
              >
                Admin Controls
              </NavLink>
            )}
          </div>
          <div className="pt-2 border-t border-kb-border flex items-center justify-between gap-2">
            {user ? (
              <>
                <span className="text-xs text-kb-muted truncate">
                  {user.name} ({user.role})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    setMobileMenuOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-kb-elevated text-kb-text border border-kb-border"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Logout
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2 w-full">
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 text-center px-3 py-2 rounded-lg text-xs font-medium bg-kb-elevated text-kb-text border border-kb-border"
                >
                  Login
                </Link>
                <Link
                  to="/signup"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex-1 text-center px-3 py-2 rounded-lg text-xs font-semibold bg-kb-primary text-kb-on-primary"
                >
                  Signup
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
