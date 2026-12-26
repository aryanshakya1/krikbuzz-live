import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from '../src/components/Navbar';
import { AuthProvider } from '../src/context/AuthContext';
import { MatchStreamProvider } from '../src/context/MatchStreamContext';
import { setStoredToken } from '../src/services/api';

const TEST_VAPID_PUBLIC_KEY =
  'BOr7f5m6M5hT6x8kR9s4V7yJ2nL1qP8wZ3cA6dE9fG2hJ5kM8nP1qS4tV7wX0yZ3aB6cD9eF2gH5jK8mN1pQAA';
const OTHER_VAPID_PUBLIC_KEY =
  'BOr7f5m6M5hT6x8kR9s4V7yJ2nL1qP8wZ3cA6dE9fG2hJ5kM8nP1qS4tV7wX0yZ3aB6cD9eF2gH5jK8mN1pQBB';

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AuthProvider>
            <MatchStreamProvider>{children}</MatchStreamProvider>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
  };
}

function makeFakeBrowserSubscription(
  endpoint = 'https://fcm.googleapis.com/fcm/send/browser-sub-1',
  applicationServerKeyBytes?: Uint8Array,
) {
  return {
    endpoint,
    expirationTime: null,
    options: applicationServerKeyBytes
      ? { applicationServerKey: applicationServerKeyBytes.buffer }
      : {},
    toJSON: () => ({
      endpoint,
      expirationTime: null,
      keys: {
        p256dh:
          'BOr7f5m6M5hT6x8kR9s4V7yJ2nL1qP8wZ3cA6dE9fG2hJ5kM8nP1qS4tV7wX0yZ3aB6cD9eF2gH5jK8mN1pQ',
        auth: 'tBHItJI5svbpez7KI4CCXg',
      },
    }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
}

describe('Phase 4E — Client Push Notifications & Service Worker', () => {
  const originalFetch = globalThis.fetch;
  const originalNotification = globalThis.Notification;
  const originalPushManager = (globalThis as { PushManager?: unknown }).PushManager;

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: originalNotification,
    });
    Object.defineProperty(globalThis, 'PushManager', {
      configurable: true,
      writable: true,
      value: originalPushManager,
    });
    vi.restoreAllMocks();
  });

  it('never requests Notification permission on mount and subscribes/unsubscribes only on user action', async () => {
    setStoredToken('jwt-fan-token');
    const fakeSub = makeFakeBrowserSubscription();
    let currentSub: ReturnType<typeof makeFakeBrowserSubscription> | null = null;
    const requestPermissionSpy = vi.fn().mockResolvedValue('granted');

    Object.defineProperty(globalThis, 'PushManager', {
      configurable: true,
      writable: true,
      value: function PushManager() {},
    });
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: {
        permission: 'default',
        requestPermission: requestPermissionSpy,
      },
    });
    const reg1 = {
      pushManager: {
        getSubscription: vi.fn(async () => currentSub),
        subscribe: vi.fn(async () => {
          currentSub = fakeSub;
          return fakeSub;
        }),
      },
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue(reg1),
        ready: Promise.resolve(reg1),
        register: vi.fn().mockResolvedValue(reg1),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({ user: { id: 'u1', name: 'Fan One', email: 'fan1@example.com', role: 'fan' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/push/config')) {
        return new Response(
          JSON.stringify({ enabled: true, publicKey: TEST_VAPID_PUBLIC_KEY }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/push/subscribe')) {
        expect(init?.method).toBe('POST');
        return new Response(
          JSON.stringify({ subscribed: true, matchId: 'demo' }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/push/unsubscribe')) {
        return new Response(
          JSON.stringify({ removed: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    globalThis.fetch = fetchSpy as typeof fetch;

    const Wrapper = createWrapper();
    render(<Navbar />, { wrapper: Wrapper });

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(expect.stringContaining('/api/push/config'), expect.anything());
    });
    // Must never auto-prompt on mount
    expect(requestPermissionSpy).not.toHaveBeenCalled();

    // Open Bell popover after auth/me & push/config resolve
    fireEvent.click(screen.getByRole('button', { name: /wicket push notification settings/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Enable Wicket Alerts/i })).toBeTruthy();
    });

    // Click Enable Wicket Alerts
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Enable Wicket Alerts/i }));
    });

    expect(requestPermissionSpy).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByText(/Wicket alerts are active for this browser/i)).toBeTruthy();
    });

    // Click Turn off wicket alerts
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Turn off wicket alerts/i }));
    });

    expect(fakeSub.unsubscribe).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Enable Wicket Alerts/i })).toBeTruthy();
    });
  });

  it('shows browser-settings instructions when permission is denied and cleans up on logout', async () => {
    setStoredToken('jwt-fan-token-logout');
    const fakeSub = makeFakeBrowserSubscription();

    Object.defineProperty(globalThis, 'PushManager', {
      configurable: true,
      writable: true,
      value: function PushManager() {},
    });
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: {
        permission: 'denied',
        requestPermission: vi.fn(),
      },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(fakeSub),
          },
        }),
        register: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const unsubCalls: Array<{ authHeader: string | null }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({ user: { id: 'u1', name: 'Fan One', email: 'fan1@example.com', role: 'fan' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/push/config')) {
        return new Response(
          JSON.stringify({ enabled: true, publicKey: TEST_VAPID_PUBLIC_KEY }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/api/push/unsubscribe')) {
        const headers = new Headers(init?.headers);
        unsubCalls.push({ authHeader: headers.get('Authorization') });
        return new Response(JSON.stringify({ removed: true }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const Wrapper = createWrapper();
    render(<Navbar />, { wrapper: Wrapper });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /logout/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /wicket push notification settings/i }));
    expect(screen.getByText(/Notifications are blocked in your browser settings/i)).toBeTruthy();

    // Logout must capture Bearer token before clearing localStorage and unsubscribe
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /logout/i }));
    });

    await waitFor(() => {
      expect(unsubCalls).toHaveLength(1);
      expect(unsubCalls[0]?.authHeader).toBe('Bearer jwt-fan-token-logout');
      expect(fakeSub.unsubscribe).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps logout responsive and clears local auth even when offline/unsubscribe fails', async () => {
    setStoredToken('jwt-fan-offline-logout');
    const fakeSub = makeFakeBrowserSubscription();

    Object.defineProperty(globalThis, 'PushManager', {
      configurable: true,
      writable: true,
      value: function PushManager() {},
    });
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: {
        permission: 'granted',
        requestPermission: vi.fn(),
      },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue(fakeSub),
          },
        }),
        register: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({ user: { id: 'u1', name: 'Fan One', email: 'fan1@example.com', role: 'fan' } }),
          { status: 200 },
        );
      }
      if (url.includes('/api/push/config')) {
        return new Response(
          JSON.stringify({ enabled: true, publicKey: TEST_VAPID_PUBLIC_KEY }),
          { status: 200 },
        );
      }
      if (url.includes('/api/push/unsubscribe')) {
        throw new Error('Network offline');
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const Wrapper = createWrapper();
    render(<Navbar />, { wrapper: Wrapper });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /logout/i })).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /logout/i }));
    });

    await waitFor(() => {
      expect(localStorage.getItem('krikbuzz_auth_token')).toBeNull();
      expect(screen.queryByRole('button', { name: /logout/i })).toBeNull();
    });
  });

  it('re-subscribes when browser PushSubscription has a mismatched VAPID applicationServerKey', async () => {
    setStoredToken('jwt-fan-token');
    const staleKeyBytes = new Uint8Array(65).fill(9);
    const staleSub = makeFakeBrowserSubscription(
      'https://fcm.googleapis.com/fcm/send/stale-sub',
      staleKeyBytes,
    );
    const freshSub = makeFakeBrowserSubscription('https://fcm.googleapis.com/fcm/send/fresh-sub');
    let currentSub: ReturnType<typeof makeFakeBrowserSubscription> | null = staleSub;
    staleSub.unsubscribe.mockImplementation(async () => {
      currentSub = null;
      return true;
    });

    Object.defineProperty(globalThis, 'PushManager', {
      configurable: true,
      writable: true,
      value: function PushManager() {},
    });
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: {
        permission: 'granted',
        requestPermission: vi.fn().mockResolvedValue('granted'),
      },
    });
    const reg3 = {
      pushManager: {
        getSubscription: vi.fn(async () => currentSub),
        subscribe: vi.fn(async () => {
          currentSub = freshSub;
          return freshSub;
        }),
      },
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: vi.fn().mockResolvedValue(reg3),
        ready: Promise.resolve(reg3),
        register: vi.fn().mockResolvedValue(reg3),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    const subscribePayloads: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/auth/me')) {
        return new Response(
          JSON.stringify({ user: { id: 'u1', name: 'Fan One', email: 'fan1@example.com', role: 'fan' } }),
          { status: 200 },
        );
      }
      if (url.includes('/api/push/config')) {
        return new Response(
          JSON.stringify({ enabled: true, publicKey: OTHER_VAPID_PUBLIC_KEY }),
          { status: 200 },
        );
      }
      if (url.includes('/api/push/status')) {
        return new Response(
          JSON.stringify({ subscribed: true, endpointRegisteredForUser: true, subscriptionCount: 1 }),
          { status: 200 },
        );
      }
      if (url.includes('/api/push/subscribe')) {
        subscribePayloads.push(String(init?.body ?? ''));
        return new Response(JSON.stringify({ subscribed: true, matchId: 'demo' }), { status: 201 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const Wrapper = createWrapper();
    render(<Navbar />, { wrapper: Wrapper });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /wicket/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /wicket/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Enable Wicket Alerts/i })).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Enable Wicket Alerts/i }));
    });

    await waitFor(() => {
      expect(subscribePayloads).toHaveLength(1);
    });
    expect(staleSub.unsubscribe).toHaveBeenCalledTimes(1);
    expect(subscribePayloads[0]).toContain('fresh-sub');
  });

  it('verifies sw.js push payload parsing, eventId deduplication, and same-origin notificationclick', async () => {
    const swCode = fs.readFileSync(path.resolve(__dirname, '../public/sw.js'), 'utf8');
    const listeners = new Map<string, (event: unknown) => void>();
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const openWindow = vi.fn().mockResolvedValue(undefined);
    const focus = vi.fn().mockResolvedValue(undefined);

    const sandbox = {
      __KRIKBUZZ_CACHE_VERSION__: 'test-v1',
      __KRIKBUZZ_PRECACHE_URLS__: ['/'],
      self: {
        location: { origin: 'https://krikbuzz.example', href: 'https://krikbuzz.example/sw.js' },
        addEventListener: (type: string, cb: (event: unknown) => void) => {
          listeners.set(type, cb);
        },
        skipWaiting: vi.fn(),
        clients: {
          claim: vi.fn(),
          matchAll: vi.fn().mockResolvedValue([{ url: 'https://krikbuzz.example/', focus }]),
          openWindow,
        },
        registration: { showNotification },
      },
      URL,
      Set,
      Promise,
      caches: {
        open: vi.fn(),
        keys: vi.fn().mockResolvedValue([]),
        delete: vi.fn(),
      },
      fetch: vi.fn(),
      Response,
    };

    vm.runInNewContext(swCode, sandbox);

    const pushHandler = listeners.get('push');
    const clickHandler = listeners.get('notificationclick');
    expect(pushHandler).toBeTypeOf('function');
    expect(clickHandler).toBeTypeOf('function');

    const waitPromises: Promise<unknown>[] = [];
    const wicketPayload = {
      type: 'wicket',
      eventId: 'wicket:demo:1:42',
      title: 'WICKET! — Krikbuzz Live',
      body: 'V. Kohli dismissed for 47 (29).',
      url: '/',
    };

    // Valid wicket push shows notification
    pushHandler!({
      data: { text: () => JSON.stringify(wicketPayload) },
      waitUntil: (p: Promise<unknown>) => waitPromises.push(p),
    });
    await Promise.all(waitPromises);
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification).toHaveBeenCalledWith(
      'WICKET! — Krikbuzz Live',
      expect.objectContaining({
        tag: 'wicket:demo:1:42',
        renotify: false,
        icon: '/icons/icon-192.png',
      }),
    );

    // Duplicate eventId is ignored
    pushHandler!({
      data: { text: () => JSON.stringify(wicketPayload) },
      waitUntil: (p: Promise<unknown>) => waitPromises.push(p),
    });
    await Promise.all(waitPromises);
    expect(showNotification).toHaveBeenCalledTimes(1);

    // Malformed payload is ignored safely
    pushHandler!({
      data: { text: () => JSON.stringify({ type: 'unknown', title: 'bad' }) },
      waitUntil: (p: Promise<unknown>) => waitPromises.push(p),
    });
    await Promise.all(waitPromises);
    expect(showNotification).toHaveBeenCalledTimes(1);

    // Notification click focuses existing same-origin client
    const closeSpy = vi.fn();
    clickHandler!({
      notification: { data: { url: 'https://evil.example.com/phish' }, close: closeSpy },
      waitUntil: (p: Promise<unknown>) => waitPromises.push(p),
    });
    await Promise.all(waitPromises);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(openWindow).not.toHaveBeenCalled();
  });
});
