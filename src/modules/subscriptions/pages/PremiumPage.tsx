import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Alert, Button, Card, CardTitle, ErrorAlert, LoadingBlock, MoneyAmount, PageHeader, QueryError, StatusBadge } from '@/components/ui';
import { formatDate, formatDateTime } from '@/lib/dates';
import { useIdempotencyKey } from '@/lib/idempotency';
import { startCheckout } from '@/services/payments/client';
import { useBillingStatus, usePublicPlans } from '../hooks';
import { PlanCards } from '../components/PlanCards';
import { limitText, PAYMENT_STATUS_LABEL, PROVIDER_LABEL } from '../labels';

export function PremiumPage() {
  const navigate = useNavigate();
  const status = useBillingStatus();
  const plans = usePublicPlans();
  const [idemKey, renewIdem] = useIdempotencyKey();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  async function buy(planCode: string) {
    setPending(planCode); setError(null);
    try {
      const s = await startCheckout(planCode, idemKey);
      renewIdem();
      if (s.simulated) navigate(`/app/premium/simulation?ref=${encodeURIComponent(s.reference)}`);
      else window.location.assign(s.checkout_url);
    } catch (err) {
      setError(err);
      setPending(null);
    }
  }

  if (status.isLoading || plans.isLoading) return <LoadingBlock />;
  if (status.error) return <QueryError error={status.error} onRetry={status.refetch} />;
  if (plans.error) return <QueryError error={plans.error} onRetry={plans.refetch} />;
  const { entitlements: e, payments } = status.data!;

  return (
    <>
      <PageHeader title="Premium" subtitle="Paiement unique par Mobile Money, sans renouvellement automatique." />
      <Card className="mb-6">
        <CardTitle>Votre offre : {e.plan_name}</CardTitle>
        {e.is_premium ? (
          <p className="text-sm">Premium actif jusqu’au <strong>{formatDate(e.premium_until)}</strong>. Un nouveau paiement prolonge cette date.</p>
        ) : (
          <ul className="space-y-1 text-sm text-muted">
            <li>Dettes en cours : {e.usage.active_debts} — {limitText(e.limits.active_debts, 'dettes')}</li>
            <li>Groupes actifs : {e.usage.active_groups} — {limitText(e.limits.active_groups, 'groupes')}</li>
            <li>Historique : {e.limits.history_days === null ? 'complet' : `${e.limits.history_days} derniers jours`}</li>
            <li>Exports PDF et CSV des dettes : {e.limits.exports ? 'inclus' : 'Premium'}</li>
          </ul>
        )}
      </Card>
      {error ? <ErrorAlert error={error} className="mb-4" /> : null}
      <PlanCards plans={plans.data!} action={(p) => p.price_amount === 0 ? (
        !e.is_premium && <StatusBadge>Offre actuelle</StatusBadge>
      ) : (
        <Button className="w-full" loading={pending === p.code} disabled={!!pending} onClick={() => buy(p.code)}>
          {e.is_premium ? 'Prolonger' : 'Passer au Premium'}
        </Button>
      )} />
      <Alert tone="info" className="mt-4">Vous serez redirigé vers la page sécurisée du prestataire de paiement. Soldeo ne voit jamais votre code Mobile Money.</Alert>

      <h2 className="mb-3 mt-8 font-display text-lg font-semibold">Mes paiements</h2>
      {!payments.length ? <p className="text-sm text-muted">Aucun paiement.</p> : (
        <Card className="divide-y divide-line p-0 sm:p-0">
          {payments.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{p.plan_name}</p>
                <p className="text-xs text-muted">{formatDateTime(p.created_at)} · {PROVIDER_LABEL[p.provider] ?? p.provider} · Réf. {p.internal_reference}</p>
              </div>
              <StatusBadge tone={p.status === 'succeeded' ? 'positive' : p.status === 'failed' ? 'negative' : 'neutral'}>{PAYMENT_STATUS_LABEL[p.status]}</StatusBadge>
              {p.requires_review && <StatusBadge tone="warning">Vérification en cours</StatusBadge>}
              <MoneyAmount amount={p.amount} currency={p.currency} />
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
