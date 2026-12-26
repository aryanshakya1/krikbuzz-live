import { useEffect, useState } from 'react';
import { useOptionalMatchStream } from '../context/MatchStreamContext';

/**
 * Returns true when the browser is offline or the shared match stream is in 'offline' state.
 * Safe to call outside MatchStreamProvider (e.g., isolated component tests).
 */
export function useIsOffline(explicitOffline?: boolean): boolean {
  const stream = useOptionalMatchStream();
  const [navOffline, setNavOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => setNavOffline(false);
    const onOffline = () => setNavOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (typeof explicitOffline === 'boolean') {
    return explicitOffline;
  }
  if (stream) {
    return stream.connectionStatus === 'offline';
  }
  return navOffline;
}
