import { Link, useSearchParams } from 'react-router';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { Button, Card, QueryError } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { useEntitlements } from '@/modules/profile';
import { usePaymentStatus } from '../hooks';

/**
 * Retour du prestataire. Le statut affiché est celui de la base, mis à jour uniquement par
 * le webhook vérifié ou la réconciliation : les paramètres de l'URL ne valent jamais confirmation.
 */
export function PaymentReturnPage() {
  const [params] = useSearchParams();
  const ref = params.get('ref');
  const qc = useQueryClient();
  const q = usePaymentStatus(ref);
  const ent = useEntitlements();
  const status = q.data?.status;
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => { const t = setTimeout(() => setTimedOut(true), 180_000); return () => clearTimeout(t); }, []);

  useEffect(() => {
    if (status === 'succeeded') void qc.invalidateQueries({ queryKey: ['entitlements'] }).then(() => qc.invalidateQueries({ queryKey: ['billing'] }));
  }, [status, qc]);

  if (!ref) return <Card><p>Référence de paiement manquante.</p><Link to="/app/premium" className="underline">Retour</Link></Card>;
  if (q.error) return <QueryError error={q.error} onRetry={q.refetch} />;

  const waiting = !status || status === 'pending' || status === 'processing';
  return (
    <Card className="mx-auto max-w-md text-center" aria-live="polite">
      {waiting && !timedOut && (<>
        <Loader2 className="mx-auto size-10 animate-spin text-brand-700" aria-hidden />
        <h1 className="mt-4 font-display text-xl font-semibold">Paiement en cours de vérification</h1>
        <p className="mt-2 text-sm text-muted">Validez l’opération sur votre téléphone si ce n’est pas fait. Cette page se met à jour toute seule.</p>
      </>)}
      {waiting && timedOut && (<>
        <h1 className="font-display text-xl font-semibold">Toujours en attente</h1>
        <p className="mt-2 text-sm text-muted">La confirmation du prestataire n’est pas encore arrivée. Elle sera vérifiée automatiquement ; vous recevrez une notification. Ne payez pas une seconde fois.</p>
        <Button variant="secondary" className="mt-4" onClick={() => q.refetch()}>Vérifier à nouveau</Button>
      </>)}
      {status === 'succeeded' && (<>
        <CheckCircle2 className="mx-auto size-10 text-positive" aria-hidden />
        <h1 className="mt-4 font-display text-xl font-semibold">Premium activé</h1>
        {ent.data?.premium_until && <p className="mt-2 text-sm text-muted">Valable jusqu’au {formatDate(ent.data.premium_until)}.</p>}
      </>)}
      {status && ['failed', 'cancelled', 'expired'].includes(status) && (<>
        <XCircle className="mx-auto size-10 text-negative" aria-hidden />
        <h1 className="mt-4 font-display text-xl font-semibold">Paiement non abouti</h1>
        <p className="mt-2 text-sm text-muted">{q.data?.requires_review ? 'Le montant reçu ne correspond pas : notre équipe vérifie ce paiement.' : 'Aucun abonnement n’a été activé. Vous pouvez réessayer.'}</p>
      </>)}
      <p className="mt-4 text-xs text-muted">Référence : {ref}</p>
      <Link to="/app/premium" className="mt-4 inline-block text-sm font-semibold text-brand-700 underline">Retour au Premium</Link>
    </Card>
  );
}
