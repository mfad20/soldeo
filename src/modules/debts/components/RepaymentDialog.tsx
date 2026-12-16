import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, ErrorAlert, Field, Input, Modal } from '@/components/ui';
import { AmountInput } from '@/components/shared';
import { useIdempotencyKey } from '@/lib/idempotency';
import { formatAmountTyping, formatMoney, parseAmountInput } from '@/lib/money';
import { todayIso } from '@/lib/dates';
import type { DebtBalance } from '@/types/database';
import { repaymentSchema, type RepaymentValues } from '../schemas';
import { useRecordRepayment } from '../hooks';
import { settled } from '@/lib/settled';

export function RepaymentDialog({ balance, open, onOpenChange }: { balance: DebtBalance; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [key, renewKey] = useIdempotencyKey();
  const record = useRecordRepayment();
  const { control, register, handleSubmit, setValue, setError, reset, formState: { errors } } = useForm<RepaymentValues>({
    resolver: zodResolver(repaymentSchema), defaultValues: { amount: '', paidOn: todayIso(), note: '' },
  });

  const onSubmit = handleSubmit(async (v) => {
    const amount = (parseAmountInput(v.amount) as { ok: true; value: number }).value;
    if (amount > balance.remaining_amount) {
      setError('amount', { message: `Au plus ${formatMoney(balance.remaining_amount, balance.currency)} (restant dû).` });
      return;
    }
    if (!(await settled(record.mutateAsync({ debtId: balance.debt_id, amount, paidOn: v.paidOn, note: v.note || null, idempotencyKey: key }))).ok) return;
    renewKey();
    reset({ amount: '', paidOn: todayIso(), note: '' });
    onOpenChange(false);
  });

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Enregistrer un remboursement"
      description={`Restant dû : ${formatMoney(balance.remaining_amount, balance.currency)}. Remboursement déclaré par vous.`}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Montant remboursé" error={errors.amount?.message}>
          {(id, d) => <Controller control={control} name="amount" render={({ field }) => (
            <AmountInput id={id} describedBy={d} invalid={!!errors.amount} currency={balance.currency} value={field.value} onChange={field.onChange} onBlur={field.onBlur} ref={field.ref} />)} />}
        </Field>
        <button type="button" className="text-sm font-semibold text-brand-700 hover:underline"
          onClick={() => setValue('amount', formatAmountTyping(String(balance.remaining_amount)), { shouldValidate: true })}>
          Remboursement total ({formatMoney(balance.remaining_amount, balance.currency)})
        </button>
        <Field label="Date du remboursement" error={errors.paidOn?.message}>
          {(id, d) => <Input id={id} aria-describedby={d} type="date" min={balance.occurred_on} max={todayIso()} {...register('paidOn')} />}
        </Field>
        <Field label="Note (facultatif)">{(id) => <Input id={id} maxLength={300} {...register('note')} />}</Field>
        <ErrorAlert error={record.error} />
        <Button type="submit" block loading={record.isPending}>Enregistrer</Button>
      </form>
    </Modal>
  );
}
