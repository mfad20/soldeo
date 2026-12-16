import { useEffect, useState } from 'react';
import { Alert, Button, ErrorAlert, Field, Input, Modal, Select } from '@/components/ui';
import { AmountInput } from '@/components/shared';
import { useIdempotencyKey } from '@/lib/idempotency';
import { formatAmountTyping, formatMoney, parseAmountInput } from '@/lib/money';
import { todayIso } from '@/lib/dates';
import { toAppError } from '@/lib/errors';
import type { GroupMember, MemberBalance } from '@/types/database';
import { useRecordSettlement } from '../hooks';
import { settled } from '@/lib/settled';

interface Props {
  open: boolean; onOpenChange: (o: boolean) => void; groupId: string; currency: string;
  members: GroupMember[]; balances: MemberBalance[]; me: GroupMember; isAdmin: boolean;
  preset?: { from: string; to: string; amount: number } | null;
}

/** Déclarer un règlement : confirmé d'office si le déclarant est le bénéficiaire (D3), plafonné (D4). */
export function SettlementDialog({ open, onOpenChange, groupId, currency, members, balances, me, isAdmin, preset }: Props) {
  const [key, renewKey] = useIdempotencyKey();
  const record = useRecordSettlement();
  const active = members.filter((m) => m.status === 'active');
  const [from, setFrom] = useState(me.id);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [fieldError, setFieldError] = useState<string>();

  useEffect(() => {
    if (!open) return;
    // Une seule personne à rembourser : on la présélectionne.
    const creditors = balances.filter((b) => b.net > 0 && b.member_id !== me.id);
    const soleCreditor = creditors.length === 1 ? creditors[0]!.member_id : '';
    setFrom(preset?.from ?? me.id); setTo(preset?.to ?? soleCreditor); setAmount(preset ? formatAmountTyping(String(preset.amount)) : '');
    setDate(todayIso()); setNote(''); setFieldError(undefined); record.reset();
  }, [open, preset, me.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const net = (id: string) => balances.find((b) => b.member_id === id)?.net ?? 0;
  const max = from && to ? Math.max(0, Math.min(-net(from), net(to))) : 0;
  const isPlaceholder = (id: string) => active.find((m) => m.id === id)?.user_id === null;
  const canAct = (id: string) => id === me.id || (isAdmin && isPlaceholder(id));
  const allowed = from && to && from !== to && (canAct(from) || canAct(to));
  const autoConfirmed = to && canAct(to);

  async function submit(e: React.FormEvent, force = false) {
    e.preventDefault();
    const p = parseAmountInput(amount);
    if (!p.ok) { setFieldError(p.error); return; }
    if (p.value > max) { setFieldError(`Au plus ${formatMoney(max, currency)}.`); return; }
    setFieldError(undefined);
    if (!(await settled(record.mutateAsync({ groupId, from, to, amount: p.value, date, note: note.trim() || null, idempotencyKey: key, force }))).ok) return;
    renewKey();
    onOpenChange(false);
  }
  const duplicate = toAppError(record.error).code === 'SOLDEO_SETTLEMENT_DUPLICATE';

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Déclarer un règlement"
      description="Un remboursement fait en dehors de Soldeo (espèces, Mobile Money…). Soldeo ne transfère pas d’argent.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Qui a payé ?">
            {(id) => <Select id={id} value={from} onChange={(e) => setFrom(e.target.value)}>
              {active.filter((m) => net(m.id) < 0).map((m) => <option key={m.id} value={m.id}>{m.display_name}{m.id === me.id ? ' (vous)' : ''}</option>)}
              {net(from) >= 0 && <option value={from}>{active.find((m) => m.id === from)?.display_name}</option>}
            </Select>}
          </Field>
          <Field label="À qui ?">
            {(id) => <Select id={id} value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choisir…</option>
              {active.filter((m) => m.id !== from && net(m.id) > 0).map((m) => <option key={m.id} value={m.id}>{m.display_name}{m.id === me.id ? ' (vous)' : ''}</option>)}
            </Select>}
          </Field>
        </div>
        <Field label="Montant" error={fieldError} hint={from && to ? `Au plus ${formatMoney(max, currency)} d’après les soldes actuels.` : undefined}>
          {(id, d) => <AmountInput id={id} describedBy={d} invalid={!!fieldError} currency={currency} value={amount} onChange={setAmount} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date">{(id) => <Input id={id} type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          <Field label="Note (facultatif)">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Ex. Wave, espèces" />}</Field>
        </div>
        {from && to && !allowed && <Alert tone="warning">Seuls le payeur et le bénéficiaire peuvent déclarer ce règlement.</Alert>}
        {allowed && <Alert tone="info">{autoConfirmed ? 'Vous êtes le bénéficiaire : le règlement sera confirmé immédiatement.' : 'Le bénéficiaire devra confirmer avoir reçu ce paiement.'}</Alert>}
        <ErrorAlert error={record.error} />
        {duplicate && (
          <Button variant="secondary" block onClick={(e) => submit(e as unknown as React.FormEvent, true)}>C’est un autre paiement : l’enregistrer quand même</Button>
        )}
        <Button type="submit" block loading={record.isPending} disabled={!allowed}>Déclarer</Button>
      </form>
    </Modal>
  );
}
