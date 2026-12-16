import { APP_ENV } from '@/services/supabase/client';

/** Bandeau obligatoire hors production : aucun paiement réel n'est possible. */
export function TestModeBanner() {
  if (APP_ENV === 'production') return null;
  return (
    <div role="status" className="bg-warning-bg px-4 py-2 text-center text-sm font-medium text-warning">
      Environnement de test ({APP_ENV}) : les paiements sont fictifs, aucun argent n’est prélevé.
    </div>
  );
}
