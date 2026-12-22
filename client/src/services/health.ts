export type DatabaseStatus = 'connected' | 'disconnected' | 'not_configured';

export interface HealthResponse {
  status: string;
}

export interface StatusResponse {
  status: string;
  service: string;
  database: DatabaseStatus;
  uptimeSeconds: number;
  websocket?: {
    activeConnections: number;
    subscriptionsByMatch: Record<string, number>;
    broadcastCount: number;
    replayCount: number;
    errorCount: number;
  };
  timestamp: string;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export async function fetchBackendHealth(): Promise<{
  health: HealthResponse;
  status: StatusResponse;
}> {
  const [healthRes, statusRes] = await Promise.all([
    fetch(`${API_BASE_URL}/api/health`),
    fetch(`${API_BASE_URL}/api/status`),
  ]);

  if (!healthRes.ok) {
    throw new Error(`Health check failed with HTTP ${healthRes.status}`);
  }
  if (!statusRes.ok) {
    throw new Error(`Status check failed with HTTP ${statusRes.status}`);
  }

  const health = (await healthRes.json()) as HealthResponse;
  const status = (await statusRes.json()) as StatusResponse;

  return { health, status };
}
