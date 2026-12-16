import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Alert, Button, Card, ErrorAlert, Field, Input, LoadingBlock, MoneyAmount, PageHeader, Select, Textarea } from '@/components/ui';
import { AmountInput, BackLink } from '@/components/shared';
import { useIdempotencyKey } from '@/lib/idempotency';
import { formatAmountTyping, formatMoney, parseAmountInput, previewEqualSplit } from '@/lib/money';
import { todayIso } from '@/lib/dates';
import { useGroup, useMyMembership } from '@/modules/groups';
import type { SplitMethod } from '@/types/database';
import { useCategories, useCreateExpense, useExpense, useReplaceExpense } from '../hooks';
import { settled } from '@/lib/settled';

export function ExpenseFormPage() {
  const { groupId, expenseId } = useParams();
  const editing = !!expenseId;
  const navigate = useNavigate();
  const [key, renewKey] = useIdempotencyKey();
  const { data: group } = useGroup(groupId);
  const { me, isAdmin, members } = useMyMembership(groupId);
  const { data: categories } = useCategories();
  const { data: existing, isLoading: loadingExisting } = useExpense(expenseId);
  const create = useCreateExpense();
  const replace = useReplaceExpense();
  const mutation = editing ? replace : create;

  const active = useMemo(() => (members.data ?? []).filter((m) => m.status === 'active'), [members.data]);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState('');
  const [date, setDate] = useState(todayIso());
  const [category, setCategory] = useState('other');
  const [method, setMethod] = useState<SplitMethod>('equal');
  const [participants, setParticipants] = useState<string[]>([]);
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    if (initialized || !active.length || !me) return;
    if (editing) {
      if (!existing) return;
      setTitle(existing.title); setAmount(formatAmountTyping(String(existing.amount))); setPaidBy(existing.paid_by_member_id);
      setDate(existing.expense_date); setCategory(existing.category); setMethod(existing.split_method); setDescription(existing.description ?? '');
      setParticipants(existing.expense_splits.map((s) => s.member_id));
      setCustom(Object.fromEntries(existing.expense_splits.map((s) => [s.member_id, formatAmountTyping(String(s.share_amount))])));
    } else {
      setPaidBy(me.id);
      setParticipants(active.map((m) => m.id));
    }
    setInitialized(true);
  }, [active, me, editing, existing, initialized]);

  const parsedAmount = parseAmountInput(amount);
  const total = parsedAmount.ok ? parsedAmount.value : 0;
  // Ordre d'entrée dans le groupe, comme le serveur.
  const orderedParticipants = active.filter((m) => participants.includes(m.id));
  const equalPreview = previewEqualSplit(total, orderedParticipants.length);
  const customParsed = active.map((m) => ({ m, raw: custom[m.id] ?? '' }))
    .filter((x) => x.raw.trim() !== '')
    .map((x) => ({ member_id: x.m.id, value: Number(x.raw.replace(/\s/g, '')), raw: x.raw }));
  const customSum = customParsed.reduce((s, x) => s + (Number.isFinite(x.value) ? x.value : 0), 0);
  const remaining = total - customSum;

  if (!group || members.isLoading || (editing && loadingExisting)) return <LoadingBlock />;
  if (!me) return <Alert tone="warning">Vous ne faites plus partie de ce groupe.</Alert>;
  if (group.archived_at) return <Alert tone="warning">Ce groupe est archivé.</Alert>;
  if (editing && existing && (existing.status !== 'active' || (!isAdmin && existing.created_by_member_id !== me.id))) {
    return <Alert tone="warning">Cette dépense ne peut pas être modifiée.</Alert>;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = 'Le titre est obligatoire.';
    if (!parsedAmount.ok) next.amount = parsedAmount.error;
    if (date > todayIso()) next.date = 'La date ne peut pas être dans le futur.';
    if (method === 'equal' && orderedParticipants.length === 0) next.participants = 'Choisissez au moins un participant.';
    if (method === 'custom') {
      if (customParsed.some((x) => !/^\d[\d\s]*$/.test(x.raw.trim()))) next.participants = 'Chaque part doit être un nombre entier de FCFA.';
      else if (customSum !== total) next.participants = `La somme des parts (${formatMoney(customSum, group!.currency)}) doit être égale au montant.`;
      else if (!customParsed.some((x) => x.value > 0)) next.participants = 'Au moins une part doit être positive.';
    }
    setErrors(next);
    if (Object.keys(next).length) return;

    const input = {
      title: title.trim(), amount: total, paidBy, date, method, category, description: description.trim() || null, idempotencyKey: key,
      participants: orderedParticipants.map((m) => m.id),
      customShares: customParsed.map((x) => ({ member_id: x.member_id, amount: x.value })),
    };
    const r = await settled(editing && existing
      ? replace.mutateAsync({ id: existing.id, version: existing.version, input })
      : create.mutateAsync({ groupId: groupId!, input }));
    if (!r.ok) return;
    renewKey();
    navigate(`/app/groupes/${groupId}`, { replace: true });
  }

  return (
    <>
      <PageHeader title={editing ? 'Modifier la dépense' : 'Nouvelle dépense'} subtitle={group.name}
        back={<BackLink to={`/app/groupes/${groupId}`} label={group.name} />} />
      {editing && <Alert tone="info" className="mb-4 max-w-2xl">La modification annule l’ancienne version et en crée une nouvelle, liée à elle. Les soldes sont recalculés et les participants prévenus.</Alert>}
      <Card className="max-w-2xl">
        <form onSubmit={submit} className="space-y-5" noValidate>
          <Field label="Titre" error={errors.title}>
            {(id, d) => <Input id={id} aria-describedby={d} invalid={!!errors.title} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Ex. courses, taxi, loyer" />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Montant" error={errors.amount}>
              {(id, d) => <AmountInput id={id} describedBy={d} invalid={!!errors.amount} currency={group.currency} value={amount} onChange={setAmount} />}
            </Field>
            <Field label="Payé par">
              {(id) => <Select id={id} value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
                {active.map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? `${m.display_name} (vous)` : m.display_name}</option>)}
              </Select>}
            </Field>
            <Field label="Date" error={errors.date}>
              {(id, d) => <Input id={id} aria-describedby={d} type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />}
            </Field>
            <Field label="Catégorie">
              {(id) => <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
                {categories?.map((c) => <option key={c.code} value={c.code}>{c.label_fr}</option>)}
              </Select>}
            </Field>
          </div>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Répartition</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['equal', 'custom'] as const).map((m) => (
                <label key={m} className="cursor-pointer rounded-xl border border-line p-3 text-center text-sm font-semibold has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-700">
                  <input type="radio" name="method" className="sr-only" checked={method === m} onChange={() => setMethod(m)} />
                  {m === 'equal' ? 'Parts égales' : 'Parts personnalisées'}
                </label>
              ))}
            </div>
            <div className="divide-y divide-line rounded-xl border border-line">
              {active.map((m) => {
                const idx = orderedParticipants.findIndex((p) => p.id === m.id);
                return (
                  <div key={m.id} className="flex items-center gap-3 px-3 py-2.5">
                    {method === 'equal' ? (
                      <label className="flex flex-1 items-center gap-3">
                        <input type="checkbox" className="size-5 accent-brand-700" checked={participants.includes(m.id)}
                          onChange={(e) => setParticipants((p) => (e.target.checked ? [...p, m.id] : p.filter((x) => x !== m.id)))} />
                        <span className="flex-1">{m.display_name}{m.user_id === null && <span className="text-muted"> · non inscrit</span>}</span>
                        {idx >= 0 && total > 0 && <MoneyAmount amount={equalPreview[idx] ?? 0} currency={group.currency} className="text-sm" />}
                      </label>
                    ) : (
                      <>
                        <span className="flex-1">{m.display_name}</span>
                        <div className="w-40">
                          <AmountInput currency={group.currency} value={custom[m.id] ?? ''} onChange={(v) => setCustom((c) => ({ ...c, [m.id]: v }))} placeholder="0" />
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            {method === 'custom' && total > 0 && (
              <p className={`text-sm ${remaining === 0 ? 'text-positive' : 'text-warning'}`} role="status">
                {remaining === 0 ? 'Répartition complète.' : remaining > 0 ? `Reste à répartir : ${formatMoney(remaining, group.currency)}` : `Dépassement : ${formatMoney(-remaining, group.currency)}`}
              </p>
            )}
            {method === 'equal' && total > 0 && orderedParticipants.length > 0 && total % orderedParticipants.length !== 0 && (
              <p className="text-sm text-muted">Les FCFA restants sont attribués un par un aux premiers membres entrés dans le groupe.</p>
            )}
            {errors.participants && <p role="alert" className="text-sm text-negative">{errors.participants}</p>}
            <p className="text-xs text-muted">Aperçu indicatif : le serveur recalcule la répartition et fait foi.</p>
          </fieldset>

          <Field label="Description (facultatif)">
            {(id) => <Textarea id={id} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} />}
          </Field>
          <ErrorAlert error={mutation.error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => navigate(-1)}>Annuler</Button>
            <Button type="submit" loading={mutation.isPending}>{editing ? 'Enregistrer la modification' : 'Ajouter la dépense'}</Button>
          </div>
        </form>
      </Card>
    </>
  );
}
