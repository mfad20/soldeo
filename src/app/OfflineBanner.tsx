import { useSyncExternalStore } from 'react';

function subscribe(cb: () => void) {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); };
}

/** Hors ligne : lecture seule des écrans déjà chargés, aucune écriture mise en file. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="bg-ink px-4 py-2 text-center text-sm text-white">
      Vous êtes hors ligne. Les modifications sont impossibles jusqu’au retour du réseau.
    </div>
  );
}
