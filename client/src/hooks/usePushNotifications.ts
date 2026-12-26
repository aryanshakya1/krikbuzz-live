import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useIsOffline } from './useIsOffline';
import {
  fetchPushConfig,
  fetchPushStatus,
  subscribePush,
  unsubscribePush,
  type BrowserPushSubscriptionPayload,
} from '../services/api';

export type PushNotificationState =
  | 'unsupported'
  | 'disabled'
  | 'auth_required'
  | 'prompt'
  | 'granted_unsubscribed'
  | 'subscribed'
  | 'denied'
  | 'subscribing'
  | 'unsubscribing'
  | 'offline'
  | 'error';

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function isPushApiSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

function serializeBrowserSubscription(sub: PushSubscription): BrowserPushSubscriptionPayload | null {
  const json = typeof sub.toJSON === 'function' ? sub.toJSON() : null;
  const endpoint = json?.endpoint ?? sub.endpoint;
  const p256dh = json?.keys?.p256dh;
  const auth = json?.keys?.auth;
  if (!endpoint || !p256dh || !auth) {
    return null;
  }
  return {
    endpoint,
    expirationTime: json?.expirationTime ?? sub.expirationTime ?? null,
    keys: { p256dh, auth },
  };
}

/**
 * Best-effort cleanup on logout so another user signing in on the same browser
 * never inherits the previous account's push subscription.
 */
export async function cleanupBrowserPushOnLogout(authToken?: string | null): Promise<void> {
  if (!isPushApiSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const existing = await reg?.pushManager.getSubscription();
    if (!existing) return;
    await unsubscribePush(existing.endpoint, authToken ?? undefined).catch(() => undefined);
    await existing.unsubscribe().catch(() => undefined);
  } catch {
    // Logout must never fail due to push cleanup errors.
  }
}

export function usePushNotifications(matchId = 'demo') {
  const { user } = useAuth();
  const isOffline = useIsOffline();
  const supported = isPushApiSupported();

  const [serverEnabled, setServerEnabled] = useState<boolean | null>(null);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [busy, setBusy] = useState<'subscribing' | 'unsubscribing' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    supported ? Notification.permission : 'default',
  );

  const busyRef = useRef(false);

  const reconcile = useCallback(async () => {
    if (!supported || isOffline) return;

    try {
      const cfg = await fetchPushConfig();
      setServerEnabled(cfg.enabled);
      setVapidPublicKey(cfg.publicKey);
      setPermission(Notification.permission);

      if (!cfg.enabled || !user) {
        setIsSubscribed(false);
        return;
      }

      const reg = await navigator.serviceWorker.getRegistration();
      const browserSub = await reg?.pushManager.getSubscription();
      if (!browserSub) {
        setIsSubscribed(false);
        return;
      }

      // Detect VAPID key mismatch and clean up stale browser subscription if needed.
      const subAppKey = browserSub.options?.applicationServerKey;
      if (subAppKey && cfg.publicKey) {
        const currentKeyB64 = uint8ArrayToBase64Url(new Uint8Array(subAppKey));
        if (currentKeyB64 !== cfg.publicKey) {
          await unsubscribePush(browserSub.endpoint).catch(() => undefined);
          await browserSub.unsubscribe().catch(() => undefined);
          setIsSubscribed(false);
          return;
        }
      }

      const status = await fetchPushStatus(matchId, browserSub.endpoint);
      setIsSubscribed(status.endpointRegisteredForUser);
    } catch {
      // Non-fatal during background reconciliation.
    }
  }, [isOffline, matchId, supported, user]);

  useEffect(() => {
    void reconcile();
  }, [reconcile]);

  const subscribe = useCallback(async () => {
    if (!supported || isOffline || busyRef.current || !user) return;
    if (!serverEnabled || !vapidPublicKey) {
      setErrorMessage('Wicket push notifications are disabled on this server.');
      return;
    }

    busyRef.current = true;
    setBusy('subscribing');
    setErrorMessage(null);

    try {
      const permResult = await Notification.requestPermission();
      setPermission(permResult);
      if (permResult !== 'granted') {
        setIsSubscribed(false);
        return;
      }

      const reg =
        (await navigator.serviceWorker.getRegistration()) ??
        (await navigator.serviceWorker.register('/sw.js', { scope: '/' }));
      await navigator.serviceWorker.ready;

      let browserSub = await reg.pushManager.getSubscription();
      if (browserSub?.options?.applicationServerKey) {
        const existingKey = uint8ArrayToBase64Url(
          new Uint8Array(browserSub.options.applicationServerKey),
        );
        if (existingKey !== vapidPublicKey) {
          await browserSub.unsubscribe().catch(() => undefined);
          browserSub = null;
        }
      }

      if (!browserSub) {
        browserSub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      const payload = serializeBrowserSubscription(browserSub);
      if (!payload) {
        throw new Error('Browser returned an incomplete push subscription.');
      }

      await subscribePush(matchId, payload);
      setIsSubscribed(true);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to enable wicket notifications.',
      );
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, [isOffline, matchId, serverEnabled, supported, user, vapidPublicKey]);

  const unsubscribe = useCallback(async () => {
    if (!supported || isOffline || busyRef.current || !user) return;

    busyRef.current = true;
    setBusy('unsubscribing');
    setErrorMessage(null);

    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const browserSub = await reg?.pushManager.getSubscription();
      if (browserSub) {
        await unsubscribePush(browserSub.endpoint);
        await browserSub.unsubscribe().catch(() => undefined);
      }
      setIsSubscribed(false);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to disable wicket notifications.',
      );
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, [isOffline, supported, user]);

  let state: PushNotificationState;
  if (!supported) {
    state = 'unsupported';
  } else if (isOffline) {
    state = 'offline';
  } else if (busy) {
    state = busy;
  } else if (serverEnabled === false) {
    state = 'disabled';
  } else if (!user) {
    state = 'auth_required';
  } else if (errorMessage) {
    state = 'error';
  } else if (permission === 'denied') {
    state = 'denied';
  } else if (isSubscribed) {
    state = 'subscribed';
  } else if (permission === 'granted') {
    state = 'granted_unsubscribed';
  } else {
    state = 'prompt';
  }

  return {
    state,
    supported,
    isSubscribed,
    permission,
    errorMessage,
    subscribe,
    unsubscribe,
    clearError: () => setErrorMessage(null),
  };
}
