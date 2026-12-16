import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Ban, Pencil, Plus, RotateCcw, Scale } from 'lucide-react';
import { Alert, Button, Card, CardTitle, DebtStatusBadge, EmptyState, LoadingBlock, MoneyAmount, PageHeader, QueryError, StatusBadge } from '@/components/ui';
import { BackLink, ReasonDialog } from '@/components/shared';
import { formatDate, formatDateTime } from '@/lib/dates';
import { useCancelDebt, useDebt, useDebtReplacement, useRepayments, useReverseRepayment } from '../hooks';
import { RepaymentDialog } from '../components/RepaymentDialog';
import { ReplaceAmountDialog } from '../components/ReplaceAmountDialog';

export function DebtDetailPage() {
  const { id } = useParams();
  const { data, isLoading, error, refetch } = useDebt(id);
  const { data: repayments } = useRepayments(id);
  const cancelled = data?.debt.lifecycle_status === 'cancelled';
  const { data: replacementId } = useDebtReplacement(id, cancelled);
  const cancel = useCancelDebt();
  const reverse = useReverseRepayment();
  const [repayOpen, setRepayOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reverseId, setReverseId] = useState<string | null>(null);

  if (isLoading) return <LoadingBlock />;
  if (error) return <QueryError error={error} onRetry={refetch} />;
  if (!data) return <EmptyState title="Dette introuvable" action={<Link to="/app/dettes" className="font-semibold text-brand-700">Retour à mes dettes</Link>} />;

  const { debt, balance } = data;
  const lent = debt.direction === 'lent';
  const active = !cancelled;
  const progress = balance.principal_amount ? Math.round((balance.repaid_amount / balance.principal_amount) * 100) : 0;

  return (
    <>
      <PageHeader back={<BackLink to="/app/dettes" label="Mes dettes" />}
        title={debt.counterparty_name}
        subtitle={<span className="inline-flex items-center gap-2">{lent ? 'Prêt — on vous doit' : 'Emprunt — vous devez'} <DebtStatusBadge status={balance.display_status} /></span>}
        actions={active ? <>
          <Link to={`/app/dettes/${debt.id}/modifier`} className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:bg-canvas">
            <Pencil className="size-4" aria-hidden /> Modifier
          </Link>
          {balance.remaining_amount > 0 && <Button onClick={() => setRepayOpen(true)}><Plus className="size-4" aria-hidden /> Remboursement</Button>}
        </> : undefined} />

      {cancelled && (
        <Alert tone="warning" className="mb-4">
          Dette annulée le {formatDateTime(debt.cancelled_at)}{debt.cancel_reason ? ` — ${debt.cancel_reason}` : ''}.
          {replacementId && <> <Link className="font-semibold underline" to={`/app/dettes/${replacementId}`}>Voir la version corrigée</Link></>}
        </Alert>
      )}
      {debt.replaces_debt_id && (
        <Alert tone="info" className="mb-4">Cette dette corrige une version précédente. <Link className="font-semibold underline" to={`/app/dettes/${debt.replaces_debt_id}`}>Voir l’ancienne version</Link></Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="space-y-4 lg:col-span-2">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div><p className="text-xs text-muted">Montant</p><MoneyAmount amount={balance.principal_amount} currency={debt.currency} className="text-lg" /></div>
            <div><p className="text-xs text-muted">Remboursé</p><MoneyAmount amount={balance.repaid_amount} currency={debt.currency} className="text-lg" /></div>
            <div><p className="text-xs text-muted">Restant</p><MoneyAmount amount={balance.remaining_amount} currency={debt.currency} tone={lent ? 'positive' : 'negative'} className="text-lg" /></div>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Part remboursée">
            <div className="h-full rounded-full bg-brand-600" style={{ width: `${progress}%` }} />
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">Date</dt><dd className="font-medium">{formatDate(debt.occurred_on)}</dd></div>
            <div><dt className="text-muted">Remboursement prévu</dt><dd className="font-medium">{formatDate(debt.due_on)}</dd></div>
            {debt.reason && <div><dt className="text-muted">Motif</dt><dd className="font-medium">{debt.reason}</dd></div>}
            {debt.comment && <div className="sm:col-span-2"><dt className="text-muted">Commentaire</dt><dd className="whitespace-pre-line">{debt.comment}</dd></div>}
          </dl>
        </Card>

        {active && (
          <Card className="space-y-2">
            <CardTitle>Actions</CardTitle>
            {balance.repaid_amount > 0 && <Button variant="secondary" block onClick={() => setReplaceOpen(true)}><Scale className="size-4" aria-hidden /> Corriger le montant</Button>}
            <Button variant="ghost" block className="text-negative hover:bg-negative-bg" onClick={() => setCancelOpen(true)}><Ban className="size-4" aria-hidden /> Annuler la dette</Button>
          </Card>
        )}
      </div>

      <section className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Remboursements</h2>
        {!repayments?.length ? <EmptyState title="Aucun remboursement">Les remboursements partiels ou totaux apparaîtront ici.</EmptyState> : (
          <Card className="divide-y divide-line p-0 sm:p-0">
            {repayments.map((r) => (
              <div key={r.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{formatDate(r.paid_on)} {r.carried_from_id && <StatusBadge>Reporté</StatusBadge>}</p>
                  <p className="text-sm text-muted">
                    {r.status === 'reversed' ? `Contrepassé — ${r.reversal_reason}` : r.source === 'declared' ? 'Déclaré par vous' : 'Confirmé par le prestataire'}
                    {r.note ? ` · ${r.note}` : ''}
                  </p>
                </div>
                <MoneyAmount amount={r.amount} currency={debt.currency} className={r.status === 'reversed' ? 'text-muted line-through' : ''} />
                {active && r.status === 'valid' && (
                  <Button size="sm" variant="ghost" aria-label="Contrepasser ce remboursement" onClick={() => setReverseId(r.id)}><RotateCcw className="size-4" aria-hidden /></Button>
                )}
              </div>
            ))}
          </Card>
        )}
      </section>

      {active && <RepaymentDialog balance={balance} open={repayOpen} onOpenChange={setRepayOpen} />}
      {active && <ReplaceAmountDialog debt={debt} balance={balance} open={replaceOpen} onOpenChange={setReplaceOpen} />}
      <ReasonDialog open={cancelOpen} onOpenChange={setCancelOpen} title="Annuler la dette" confirmLabel="Annuler la dette"
        description="La dette restera visible dans l’historique avec le statut « Annulée »."
        onConfirm={(reason) => cancel.mutateAsync({ id: debt.id, reason })} />
      <ReasonDialog open={!!reverseId} onOpenChange={(o) => !o && setReverseId(null)} title="Contrepasser le remboursement" confirmLabel="Contrepasser"
        description="Le remboursement reste visible, barré, et le restant dû est rétabli."
        onConfirm={(reason) => reverse.mutateAsync({ id: reverseId!, reason })} />
    </>
  );
}
