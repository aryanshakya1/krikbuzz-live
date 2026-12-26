type UpdateListener = (available: boolean) => void;

let registrationRef: ServiceWorkerRegistration | null = null;
let updateAvailable = false;
const listeners = new Set<UpdateListener>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener(updateAvailable);
  }
}

export function subscribeSwUpdate(listener: UpdateListener): () => void {
  listeners.add(listener);
  listener(updateAvailable);
  return () => {
    listeners.delete(listener);
  };
}

export function applySwUpdate(): void {
  if (!registrationRef?.waiting) {
    return;
  }
  registrationRef.waiting.postMessage({ type: 'SKIP_WAITING' });
}

export function registerServiceWorker(): void {
  if (
    !import.meta.env.PROD ||
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return;
  }

  window.addEventListener('load', () => {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        registrationRef = reg;
        if (reg.waiting && navigator.serviceWorker.controller) {
          updateAvailable = true;
          notifyListeners();
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              updateAvailable = true;
              notifyListeners();
            }
          });
        });
      })
      .catch(() => {
        // Service worker registration failure must never break the live match UI.
      });
  });
}
