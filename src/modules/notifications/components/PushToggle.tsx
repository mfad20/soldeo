import { useState } from 'react';
import { ErrorAlert } from '@/components/ui';
import { pushSupported, subscribePush, unsubscribePush, VAPID_PUBLIC_KEY } from '../api';

export function PushToggle({ enabled, onChange }: { enabled: boolean; onChange: (v: boolean) => void }) {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const available = pushSupported() && !!VAPID_PUBLIC_KEY;

  async function toggle(next: boolean) {
    setBusy(true); setError(null);
    try {
      if (next) await subscribePush(); else await unsubscribePush();
      onChange(next);
    } catch (err) {
      setError((err as Error).message === 'Permission refusée'
        ? new Error('Autorisez les notifications pour Soldeo dans les réglages du navigateur.') : err);
    } finally { setBusy(false); }
  }

  return (
    <div>
      <label className="flex items-center justify-between gap-4">
        <span className="text-sm">
          Notifications sur cet appareil
          {!available && <span className="block text-xs text-muted">Non disponible ici. Sur iPhone, installez d’abord Soldeo sur l’écran d’accueil.</span>}
        </span>
        <input type="checkbox" className="size-5 accent-brand-700" disabled={!available || busy} checked={enabled && available} onChange={(e) => toggle(e.target.checked)} />
      </label>
      {error ? <ErrorAlert error={error} className="mt-2" /> : null}
    </div>
  );
}
