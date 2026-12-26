import type {
  AskMatchResponse,
  AuthResponse,
  AuthUser,
  BallData,
  ChatHistoryResponse,
  ChatMessageData,
  InningsSummaryResponse,
  LeaderboardEntry,
  MatchData,
  MatchSnapshot,
  MyPredictionsResponse,
  PredictionBucket,
  PredictionData,
} from '../types/api';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
const TOKEN_STORAGE_KEY = 'krikbuzz_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browser contexts.
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { error?: string };
      if (errBody.error) {
        message = errBody.error;
      }
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export async function signup(input: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function login(input: { email: string; password: string }): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchCurrentUser(): Promise<{ user: AuthUser }> {
  return apiRequest<{ user: AuthUser }>('/api/auth/me');
}

export async function fetchMatches(): Promise<{ matches: MatchData[] }> {
  return apiRequest<{ matches: MatchData[] }>('/api/matches');
}

export async function fetchMatch(matchId = 'demo'): Promise<{ match: MatchData }> {
  return apiRequest<{ match: MatchData }>(`/api/matches/${matchId}`);
}

export async function fetchMatchSnapshot(matchId = 'demo'): Promise<MatchSnapshot> {
  return apiRequest<MatchSnapshot>(`/api/matches/${matchId}/snapshot`);
}

export async function fetchMatchSnapshotWithSignal(
  matchId = 'demo',
  signal?: AbortSignal,
): Promise<MatchSnapshot> {
  return apiRequest<MatchSnapshot>(`/api/matches/${matchId}/snapshot`, { signal });
}

export async function fetchOlderMatchBalls(
  matchId = 'demo',
  beforeSeq: number,
  limit = 20,
  cycle?: number,
): Promise<{ balls: BallData[]; hasMore: boolean }> {
  const params = new URLSearchParams({
    beforeSeq: String(beforeSeq),
    limit: String(limit),
  });
  if (cycle !== undefined) {
    params.set('cycle', String(cycle));
  }
  return apiRequest<{ balls: BallData[]; hasMore: boolean }>(
    `/api/matches/${matchId}/balls/history?${params.toString()}`,
  );
}

export async function fetchMatchBalls(matchId = 'demo', since = 0): Promise<{ balls: BallData[] }> {
  return apiRequest<{ balls: BallData[] }>(`/api/matches/${matchId}/balls?since=${since}`);
}

export async function simulateBall(matchId = 'demo'): Promise<{
  match: MatchData;
  ball: BallData | null;
  phaseTransitioned: boolean;
}> {
  return apiRequest(`/api/matches/${matchId}/simulate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function submitPrediction(
  matchId: string,
  input: { innings: 1 | 2; over: number; bucket: PredictionBucket },
): Promise<{ prediction: PredictionData }> {
  return apiRequest<{ prediction: PredictionData }>(`/api/matches/${matchId}/predictions`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function fetchMyPredictions(matchId = 'demo'): Promise<MyPredictionsResponse> {
  return apiRequest<MyPredictionsResponse>(`/api/matches/${matchId}/predictions/me`);
}

export async function fetchLeaderboard(
  matchId = 'demo',
): Promise<{ matchId: string; leaderboard: LeaderboardEntry[] }> {
  return apiRequest<{ matchId: string; leaderboard: LeaderboardEntry[] }>(
    `/api/matches/${matchId}/leaderboard`,
  );
}

export async function fetchChatHistory(
  matchId = 'demo',
  options?: { before?: string | null; limit?: number },
): Promise<ChatHistoryResponse> {
  const params = new URLSearchParams();
  if (options?.before) {
    params.set('before', options.before);
  }
  if (options?.limit !== undefined) {
    params.set('limit', String(options.limit));
  }
  const qs = params.toString();
  return apiRequest<ChatHistoryResponse>(
    `/api/matches/${matchId}/chat${qs ? `?${qs}` : ''}`,
  );
}

export async function sendChatMessage(
  matchId: string,
  text: string,
): Promise<{ message: ChatMessageData }> {
  return apiRequest<{ message: ChatMessageData }>(`/api/matches/${matchId}/chat`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export async function askMatchQuestion(
  matchId: string,
  question: string,
): Promise<AskMatchResponse> {
  return apiRequest<AskMatchResponse>(`/api/matches/${matchId}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

export async function fetchInningsSummary(
  matchId: string,
  innings: 1 | 2,
  cycle?: number,
): Promise<InningsSummaryResponse> {
  const qs = cycle !== undefined ? `?cycle=${cycle}` : '';
  return apiRequest<InningsSummaryResponse>(
    `/api/matches/${matchId}/innings/${innings}/summary${qs}`,
  );
}

export async function generateInningsSummary(
  matchId: string,
  innings: 1 | 2,
  cycle?: number,
): Promise<InningsSummaryResponse> {
  return apiRequest<InningsSummaryResponse>(
    `/api/matches/${matchId}/innings/${innings}/summary/generate`,
    {
      method: 'POST',
      body: JSON.stringify(cycle !== undefined ? { cycle } : {}),
    },
  );
}

export interface PushConfigResponse {
  enabled: boolean;
  publicKey: string | null;
}

export interface PushStatusResponse {
  subscribed: boolean;
  endpointRegisteredForUser: boolean;
  subscriptionCount: number;
}

export interface BrowserPushSubscriptionPayload {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export async function fetchPushConfig(): Promise<PushConfigResponse> {
  return apiRequest<PushConfigResponse>('/api/push/config');
}

export async function fetchPushStatus(
  matchId: string,
  endpoint?: string,
): Promise<PushStatusResponse> {
  const params = new URLSearchParams({ matchId });
  if (endpoint) {
    params.set('endpoint', endpoint);
  }
  return apiRequest<PushStatusResponse>(`/api/push/status?${params.toString()}`);
}

export async function subscribePush(
  matchId: string,
  subscription: BrowserPushSubscriptionPayload,
): Promise<{ subscribed: boolean; matchId: string }> {
  return apiRequest<{ subscribed: boolean; matchId: string }>('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({ matchId, subscription }),
  });
}

export async function unsubscribePush(
  endpoint: string,
  authToken?: string,
): Promise<{ removed: boolean }> {
  return apiRequest<{ removed: boolean }>('/api/push/unsubscribe', {
    method: 'POST',
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
    body: JSON.stringify({ endpoint }),
  });
}
