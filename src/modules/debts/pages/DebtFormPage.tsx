import { useEffect } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useParams } from 'react-router';
import { Alert, Button, Card, ErrorAlert, Field, Input, LoadingBlock, PageHeader, Select, Textarea } from '@/components/ui';
import { AmountInput, BackLink, PhoneInput } from '@/components/shared';
import { useIdempotencyKey } from '@/lib/idempotency';
import { formatAmountTyping, parseAmountInput } from '@/lib/money';
import { normalizeCiPhone } from '@/lib/phone';
import { todayIso } from '@/lib/dates';
import { toAppError } from '@/lib/errors';
import { useContacts } from '@/modules/contacts';
import { useMyProfile } from '@/modules/profile';
import { debtFormSchema, type DebtFormValues } from '../schemas';
import { useCreateDebt, useDebt, useUpdateDebt } from '../hooks';
import { settled } from '@/lib/settled';

export function DebtFormPage() {
  const { id } = useParams();
  const editing = !!id;
  const navigate = useNavigate();
  const [key, renewKey] = useIdempotencyKey();
  const { data: profile } = useMyProfile();
  const { data: contacts } = useContacts();
  const { data: existing, isLoading } = useDebt(id);
  const create = useCreateDebt();
  const update = useUpdateDebt();
  const mutation = editing ? update : create;

  const { register, control, handleSubmit, reset, setValue, formState: { errors } } = useForm<DebtFormValues>({
    resolver: zodResolver(debtFormSchema),
    defaultValues: { direction: 'lent', amount: '', contactMode: 'new', occurredOn: todayIso(), dueOn: '', reason: '', comment: '' },
  });

  useEffect(() => {
    if (!existing) return;
    const { debt } = existing;
    reset({
      direction: debt.direction, amount: formatAmountTyping(String(debt.principal_amount)), contactMode: 'existing',
      contactId: debt.contact_id, reason: debt.reason ?? '', comment: debt.comment ?? '', occurredOn: debt.occurred_on, dueOn: debt.due_on ?? '',
    });
  }, [existing, reset]);

  useEffect(() => { if (!editing && contacts?.length) setValue('contactMode', 'existing'); }, [contacts?.length, editing, setValue]);

  const contactMode = useWatch({ control, name: 'contactMode' });
  const direction = useWatch({ control, name: 'direction' });
  const amountLocked = editing && (existing?.balance.repaid_amount ?? 0) > 0;
  const currency = existing?.debt.currency ?? profile?.preferred_currency ?? 'XOF';

  const onSubmit = handleSubmit(async (v) => {
    const amount = (parseAmountInput(v.amount) as { ok: true; value: number }).value;
    if (editing && existing) {
      if (!(await settled(update.mutateAsync({
        id: existing.debt.id, version: existing.debt.version, contactId: v.contactId!, amount,
        reason: v.reason || null, comment: v.comment || null, dueOn: v.dueOn || null,
      }))).ok) return;
      navigate(`/app/dettes/${existing.debt.id}`, { replace: true });
      return;
    }
    const phone = v.contactMode === 'new' && v.newContactPhone?.trim() ? normalizeCiPhone(v.newContactPhone) : null;
    const debtResult = await settled(create.mutateAsync({
    direction: v.direction, amount, currency, occurredOn: v.occurredOn, dueOn: v.dueOn || null,
    contactId: v.contactMode === 'existing' ? v.contactId ?? null : null,
      newContactName: v.contactMode === 'new' ? v.newContactName ?? null : null,
      newContactPhone: phone?.ok ? phone.e164 : null,
      reason: v.reason || null, comment: v.comment || null, idempotencyKey: key,
    }));
    if (!debtResult.ok) return;
    const debt = debtResult.value;
    renewKey();
    navigate(`/app/dettes/${debt.id}`, { replace: true });
  });

  if (editing && isLoading) return <LoadingBlock />;
  if (editing && existing && existing.debt.lifecycle_status !== 'active') {
    return <Alert tone="warning">Une dette annulée ne se modifie plus.</Alert>;
  }
  const limitReached = toAppError(mutation.error).code === 'SOLDEO_PLAN_LIMIT_DEBTS';

  return (
    <>
      <PageHeader title={editing ? 'Modifier la dette' : 'Nouvelle dette'}
        back={<BackLink to={editing ? `/app/dettes/${id}` : '/app/dettes'} label={editing ? 'Retour à la dette' : 'Mes dettes'} />} />
      <Card className="max-w-2xl">
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          {!editing && (
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Type</legend>
              <div className="grid grid-cols-2 gap-2">
                {(['lent', 'borrowed'] as const).map((dir) => (
                  <label key={dir} className="cursor-pointer rounded-xl border border-line p-3 text-center text-sm font-semibold has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-700">
                    <input type="radio" value={dir} className="sr-only" {...register('direction')} />
                    {dir === 'lent' ? 'J’ai prêté' : 'J’ai emprunté'}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <Field label="Montant" error={errors.amount?.message} hint={amountLocked ? 'Des remboursements existent : utilisez « Corriger le montant » depuis la fiche.' : 'En FCFA entiers.'}>
            {(fid, d) => (
              <Controller control={control} name="amount" render={({ field }) => (
                <AmountInput id={fid} describedBy={d} invalid={!!errors.amount} currency={currency} disabled={amountLocked}
                  value={field.value} onChange={field.onChange} onBlur={field.onBlur} ref={field.ref} />
              )} />
            )}
          </Field>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">{direction === 'lent' ? 'À qui ?' : 'Auprès de qui ?'}</legend>
            {!!contacts?.length && (
              <div className="flex gap-4 text-sm">
                <label className="inline-flex items-center gap-2"><input type="radio" value="existing" className="accent-brand-700" {...register('contactMode')} /> Contact existant</label>
                {!editing && <label className="inline-flex items-center gap-2"><input type="radio" value="new" className="accent-brand-700" {...register('contactMode')} /> Nouveau contact</label>}
              </div>
            )}
            {contactMode === 'existing' && !!contacts?.length ? (
              <Field label="Contact" error={errors.contactId?.message}>
                {(fid, d) => (
                  <Select id={fid} aria-describedby={d} invalid={!!errors.contactId} {...register('contactId')}>
                    <option value="">Choisir…</option>
                    {contacts.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
                  </Select>
                )}
              </Field>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Nom" error={errors.newContactName?.message}>
                  {(fid, d) => <Input id={fid} aria-describedby={d} invalid={!!errors.newContactName} {...register('newContactName')} />}
                </Field>
                <Field label="Téléphone (facultatif)" error={errors.newContactPhone?.message}>
                  {(fid, d) => <Controller control={control} name="newContactPhone" render={({ field }) => (
                    <PhoneInput id={fid} describedBy={d} invalid={!!errors.newContactPhone} value={field.value ?? ''} onChange={field.onChange} />)} />}
                </Field>
              </div>
            )}
          </fieldset>

          <Field label="Motif (facultatif)" error={errors.reason?.message}>
            {(fid, d) => <Input id={fid} aria-describedby={d} placeholder="Ex. loyer, transport, dépannage" {...register('reason')} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" error={errors.occurredOn?.message}>
              {(fid, d) => <Input id={fid} aria-describedby={d} type="date" max={todayIso()} disabled={editing} {...register('occurredOn')} />}
            </Field>
            <Field label="Remboursement prévu le (facultatif)" error={errors.dueOn?.message}>
              {(fid, d) => <Input id={fid} aria-describedby={d} type="date" invalid={!!errors.dueOn} {...register('dueOn')} />}
            </Field>
          </div>
          <Field label="Commentaire (facultatif)" error={errors.comment?.message}>
            {(fid, d) => <Textarea id={fid} aria-describedby={d} maxLength={1000} {...register('comment')} />}
          </Field>

          <ErrorAlert error={mutation.error} />
          {limitReached && <Link to="/app/premium" className="block text-sm font-semibold text-brand-700 hover:underline">Découvrir le Premium →</Link>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => navigate(-1)}>Annuler</Button>
            <Button type="submit" loading={mutation.isPending}>{editing ? 'Enregistrer' : 'Créer la dette'}</Button>
          </div>
        </form>
      </Card>
    </>
  );
}
