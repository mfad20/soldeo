import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Alert, Button, ErrorAlert, Field, Input, Modal } from '@/components/ui';
import { AmountInput } from '@/components/shared';
import { useIdempotencyKey } from '@/lib/idempotency';
import { formatMoney, parseAmountInput } from '@/lib/money';
import type { Debt, DebtBalance } from '@/types/database';
import { useReplaceDebt } from '../hooks';
import { settled } from '@/lib/settled';

/** Correction du montant d'une dette déjà remboursée (D6) : l'ancienne est annulée, la nouvelle reprend les remboursements. */
export function ReplaceAmountDialog({ debt, balance, open, onOpenChange }: { debt: Debt; balance: DebtBalance; open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  const [key] = useIdempotencyKey();
  const replace = useReplaceDebt();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [fieldError, setFieldError] = useState<string>();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = parseAmountInput(amount);
    if (!p.ok) { setFieldError(p.error); return; }
    if (p.value < balance.repaid_amount) { setFieldError(`Au moins ${formatMoney(balance.repaid_amount, debt.currency)} (déjà remboursé).`); return; }
    setFieldError(undefined);
    const nextResult = await settled(replace.mutateAsync({ id: debt.id, version: debt.version, amount: p.value, reason, idempotencyKey: key }));
    if (!nextResult.ok) return;
    const next = nextResult.value;
    onOpenChange(false);
    navigate(`/app/dettes/${next.id}`, { replace: true });
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Corriger le montant"
      description="La dette actuelle sera annulée et remplacée par une nouvelle, liée à elle. Les remboursements déjà saisis sont reportés.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Alert tone="info">Montant actuel : {formatMoney(debt.principal_amount, debt.currency)} · déjà remboursé : {formatMoney(balance.repaid_amount, debt.currency)}</Alert>
        <Field label="Nouveau montant" error={fieldError}>
          {(id, d) => <AmountInput id={id} describedBy={d} invalid={!!fieldError} currency={debt.currency} value={amount} onChange={setAmount} />}
        </Field>
        <Field label="Motif de la correction">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />}</Field>
        <ErrorAlert error={replace.error} />
        <Button type="submit" block loading={replace.isPending} disabled={reason.trim().length < 3}>Corriger</Button>
      </form>
    </Modal>
  );
}
