import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  RefreshCw,
  Server,
} from 'lucide-react';
import {
  fetchBackendHealth,
  type DatabaseStatus,
  type StatusResponse,
} from '../services/health';

type ConnectionState = 'checking' | 'connected' | 'error';

function formatDatabaseLabel(db: DatabaseStatus | undefined): {
  label: string;
  tone: 'emerald' | 'amber' | 'rose';
} {
  if (db === 'connected') {
    return { label: 'Connected', tone: 'emerald' };
  }
  if (db === 'not_configured') {
    return { label: 'Not Configured', tone: 'amber' };
  }
  return { label: 'Disconnected', tone: 'rose' };
}

export function SystemStatusPage() {
  const [connectionState, setConnectionState] = useState<ConnectionState>('checking');
  const [statusData, setStatusData] = useState<StatusResponse | null>(null);
  const [healthOk, setHealthOk] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastChecked, setLastChecked] = useState<string | null>(null);

  const checkConnectivity = useCallback(async () => {
    setConnectionState('checking');
    setErrorMessage(null);
    try {
      const { health, status } = await fetchBackendHealth();
      setHealthOk(health.status === 'ok');
      setStatusData(status);
      setConnectionState('connected');
      setLastChecked(new Date().toLocaleTimeString());
    } catch (error) {
      setHealthOk(false);
      setStatusData(null);
      setConnectionState('error');
      setErrorMessage(error instanceof Error ? error.message : 'Unable to reach backend API');
      setLastChecked(new Date().toLocaleTimeString());
    }
  }, []);

  useEffect(() => {
    void checkConnectivity();
  }, [checkConnectivity]);

  const dbInfo = formatDatabaseLabel(statusData?.database);

  return (
    <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
      <section
        aria-labelledby="system-status-heading"
        className="kb-card rounded-2xl border border-kb-border bg-kb-surface p-5 sm:p-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-kb-border">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-kb-primary">
              System Diagnostics
            </p>
            <h1 id="system-status-heading" className="text-xl font-semibold text-kb-text mt-1">
              Platform Connectivity &amp; Health
            </h1>
            <p className="text-sm text-kb-muted mt-1">
              Live verification against the Express backend and MongoDB connection state.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void checkConnectivity()}
            disabled={connectionState === 'checking'}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-kb-elevated hover:border-kb-strong text-kb-text border border-kb-border transition-colors disabled:opacity-60 cursor-pointer focus-visible:outline-2 focus-visible:outline-kb-primary"
          >
            <RefreshCw
              className={`h-4 w-4 ${connectionState === 'checking' ? 'animate-spin motion-reduce:animate-none' : ''}`}
              aria-hidden="true"
            />
            Refresh Status
          </button>
        </div>

        {connectionState === 'error' && errorMessage && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-kb-danger/35 bg-kb-danger-soft p-4 flex items-start gap-3"
          >
            <AlertCircle className="h-5 w-5 text-kb-danger shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-sm">
              <p className="font-medium text-kb-text">Backend API unreachable</p>
              <p className="text-kb-muted mt-0.5">{errorMessage}</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5">
          <div className="rounded-xl border border-kb-border bg-kb-elevated p-4">
            <div className="flex items-center justify-between text-xs text-kb-muted">
              <span>Health Contract</span>
              <Server className="h-4 w-4 text-kb-info" aria-hidden="true" />
            </div>
            <div className="mt-3 flex items-center gap-2">
              {healthOk ? (
                <CheckCircle2 className="h-5 w-5 text-kb-primary" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-5 w-5 text-kb-subtle" aria-hidden="true" />
              )}
              <span className="text-base font-semibold tabular-nums text-kb-text">
                {connectionState === 'checking'
                  ? 'Checking...'
                  : healthOk
                    ? 'GET /api/health → ok'
                    : 'Unavailable'}
              </span>
            </div>
            <p className="text-xs text-kb-subtle mt-2">
              {lastChecked ? `Last checked at ${lastChecked}` : 'Pending initial check'}
            </p>
          </div>

          <div className="rounded-xl border border-kb-border bg-kb-elevated p-4">
            <div className="flex items-center justify-between text-xs text-kb-muted">
              <span>Database State</span>
              <Database className="h-4 w-4 text-kb-primary" aria-hidden="true" />
            </div>
            <div className="mt-3 flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  dbInfo.tone === 'emerald'
                    ? 'bg-kb-primary'
                    : dbInfo.tone === 'amber'
                      ? 'bg-kb-warning'
                      : 'bg-kb-danger'
                }`}
                aria-hidden="true"
              />
              <span className="text-base font-semibold text-kb-text">
                {statusData ? dbInfo.label : 'Unknown'}
              </span>
            </div>
            <p className="text-xs text-kb-subtle mt-2">
              {statusData?.database === 'not_configured'
                ? 'Set MONGODB_URI in server/.env to connect'
                : 'Honest Mongoose connection state'}
            </p>
          </div>

          <div className="rounded-xl border border-kb-border bg-kb-elevated p-4">
            <div className="flex items-center justify-between text-xs text-kb-muted">
              <span>Server Uptime</span>
              <Activity className="h-4 w-4 text-kb-primary" aria-hidden="true" />
            </div>
            <div className="mt-3">
              <span className="text-base font-semibold tabular-nums text-kb-text">
                {statusData ? `${statusData.uptimeSeconds}s` : '—'}
              </span>
            </div>
            <p className="text-xs text-kb-subtle mt-2">
              {statusData?.service ?? 'Waiting for server response'}
            </p>
          </div>
        </div>

        {statusData?.websocket && (
          <div className="mt-4 rounded-xl border border-kb-border bg-kb-elevated p-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-kb-muted mb-3">
              WebSocket Hub Metrics
            </h2>
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div>
                <dt className="text-xs text-kb-muted">Active Clients</dt>
                <dd className="font-semibold tabular-nums text-kb-text mt-0.5">
                  {statusData.websocket.activeConnections}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-kb-muted">Live Broadcasts</dt>
                <dd className="font-semibold tabular-nums text-kb-primary mt-0.5">
                  {statusData.websocket.broadcastCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-kb-muted">Replayed Events</dt>
                <dd className="font-semibold tabular-nums text-kb-info mt-0.5">
                  {statusData.websocket.replayCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-kb-muted">WS Errors</dt>
                <dd className="font-semibold tabular-nums text-kb-text mt-0.5">
                  {statusData.websocket.errorCount}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </section>
    </div>
  );
}
