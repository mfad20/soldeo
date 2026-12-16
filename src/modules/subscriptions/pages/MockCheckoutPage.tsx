import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { Alert, Button, Card, ErrorAlert, LoadingBlock, MoneyAmount } from '@/components/ui';
import { APP_ENV } from '@/services/supabase/client';
import { completeMockPayment } from '@/services/payments/client';
import { usePaymentStatus } from '../hooks';

/** Page de paiement fictif : absente en production (le serveur refuse aussi le prestataire « mock »). */
export function MockCheckoutPage() {
  const [params] = useSearchParams();
  const ref = params.get('ref');
  const navigate = useNavigate();
  const q = usePaymentStatus(ref);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (APP_ENV === 'production' || !ref) return <Navigate to="/app/premium" replace />;
  if (q.isLoading) return <LoadingBlock />;

  async function finish(outcome: 'succeeded' | 'failed') {
    setBusy(true); setError(null);
    try {
      await completeMockPayment(ref!, outcome);
      navigate(`/app/premium/retour?ref=${encodeURIComponent(ref!)}`, { replace: true });
    } catch (err) { setError(err); setBusy(false); }
  }

  return (
    <Card className="mx-auto max-w-md">
      <Alert tone="warning">Paiement simulé — environnement de test. Aucun argent n’est prélevé.</Alert>
      <h1 className="mt-4 font-display text-xl font-semibold">Simulateur Mobile Money</h1>
      {q.data && <p className="mt-2">Montant : <MoneyAmount amount={q.data.amount} currency={q.data.currency} /></p>}
      <p className="text-xs text-muted">Référence {ref}</p>
      {error ? <ErrorAlert error={error} className="mt-3" /> : null}
      <div className="mt-5 flex gap-3">
        <Button loading={busy} onClick={() => finish('succeeded')}>Simuler un succès</Button>
        <Button variant="secondary" disabled={busy} onClick={() => finish('failed')}>Simuler un échec</Button>
      </div>
    </Card>
  );
}
