import { useState } from 'react';
import { ArrowRight, Check, HandCoins, X } from 'lucide-react';
import { Button, Card, CardTitle, EmptyState, ErrorAlert, MoneyAmount, SettlementStatusBadge } from '@/components/ui';
import { ReasonDialog } from '@/components/shared';
import { formatDate } from '@/lib/dates';
import type { GroupMember, MemberBalance } from '@/types/database';
import { useCancelSettlement, useConfirmSettlement, useRejectSettlement, useSettlements, useSuggestions } from '../hooks';
import { SettlementDialog } from './SettlementDialog';

interface Props { groupId: string; currency: string; members: GroupMember[]; balances: MemberBalance[]; me: GroupMember; isAdmin: boolean; archived: boolean }

export function SettlementsPanel({ groupId, currency, members, balances, me, isAdmin, archived }: Props) {
  const { data: settlements } = useSettlements(groupId);
  const { data: suggestions } = useSuggestions(groupId);
  const confirm = useConfirmSettlement();
  const reject = useRejectSettlement();
  const cancel = useCancelSettlement();
  const [dialog, setDialog] = useState<{ open: boolean; preset: { from: string; to: string; amount: number } | null }>({ open: false, preset: null });
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);

  const name = (id: string) => (id === me.id ? 'Vous' : members.find((m) => m.id === id)?.display_name ?? '—');
  const isPlaceholder = (id: string) => members.find((m) => m.id === id)?.user_id === null;
  const canAct = (id: string) => id === me.id || (isAdmin && isPlaceholder(id));
  const pending = (settlements ?? []).filter((s) => s.status === 'pending_confirmation');
  const toConfirm = pending.filter((s) => canAct(s.to_member_id));
  const allSettled = balances.every((b) => b.net === 0);

  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Soldes</CardTitle>
          {!archived && !allSettled && <Button size="sm" onClick={() => setDialog({ open: true, preset: null })}><HandCoins className="size-4" aria-hidden /> Déclarer un règlement</Button>}
        </div>
        <ul className="divide-y divide-line">
          {balances.map((b) => (
            <li key={b.member_id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-medium">{b.member_id === me.id ? `${b.display_name} (vous)` : b.display_name}</p>
                <p className="text-xs text-muted">{b.net > 0 ? 'doit recevoir' : b.net < 0 ? 'doit rembourser' : 'à l’équilibre'}{b.status !== 'active' ? ' · a quitté le groupe' : ''}</p>
              </div>
              <MoneyAmount amount={b.net} currency={currency} signed tone="auto" />
            </li>
          ))}
        </ul>
      </Card>

      {toConfirm.length > 0 && (
        <Card className="space-y-3 border border-warning/30">
          <CardTitle>À confirmer</CardTitle>
          {toConfirm.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3">
              <p className="flex-1 text-sm">{name(s.from_member_id)} déclare avoir versé <MoneyAmount amount={s.amount} currency={currency} /> à {name(s.to_member_id).toLowerCase() === 'vous' ? 'vous' : name(s.to_member_id)} le {formatDate(s.settled_on)}{s.note ? ` (${s.note})` : ''}.</p>
              <Button size="sm" loading={confirm.isPending && confirm.variables === s.id} onClick={() => confirm.mutate(s.id)}><Check className="size-4" aria-hidden /> Confirmer</Button>
              <Button size="sm" variant="secondary" onClick={() => setRejectId(s.id)}><X className="size-4" aria-hidden /> Refuser</Button>
            </div>
          ))}
          <ErrorAlert error={confirm.error} />
        </Card>
      )}

      <Card>
        <CardTitle className="mb-1">Remboursements proposés</CardTitle>
        <p className="mb-3 text-sm text-muted">Le moins de virements possible pour que tout le monde soit quitte. Rien n’est exécuté automatiquement.</p>
        {allSettled ? <p className="text-sm text-positive">Tout le monde est à l’équilibre.</p> : (
          <ul className="space-y-2">
            {(suggestions ?? []).map((s) => (
              <li key={`${s.from_member_id}-${s.to_member_id}`} className="flex flex-wrap items-center gap-2 rounded-xl bg-canvas px-3 py-2.5">
                <span className="font-medium">{name(s.from_member_id)}</span>
                <ArrowRight className="size-4 text-muted" aria-label="verse à" />
                <span className="font-medium">{name(s.to_member_id)}</span>
                <MoneyAmount amount={s.amount} currency={currency} className="ml-auto" />
                {!archived && (canAct(s.from_member_id) || canAct(s.to_member_id)) && (
                  <Button size="sm" variant="ghost" onClick={() => setDialog({ open: true, preset: { from: s.from_member_id, to: s.to_member_id, amount: s.amount } })}>Déclarer</Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <section>
        <h3 className="mb-2 font-semibold">Historique des règlements</h3>
        {!settlements?.length ? <EmptyState title="Aucun règlement">Les remboursements entre membres apparaîtront ici.</EmptyState> : (
          <Card className="divide-y divide-line p-0 sm:p-0">
            {settlements.map((s) => {
              const cancellable = !archived && ((s.status === 'pending_confirmation' && (s.recorded_by_member_id === me.id || isAdmin))
                || (s.status === 'confirmed' && (canAct(s.to_member_id) || isAdmin)));
              return (
                <div key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{name(s.from_member_id)} → {name(s.to_member_id)}</p>
                    <p className="text-xs text-muted">{formatDate(s.settled_on)}{s.note ? ` · ${s.note}` : ''}{s.rejection_reason ? ` · refusé : ${s.rejection_reason}` : ''}{s.cancel_reason ? ` · annulé : ${s.cancel_reason}` : ''}</p>
                  </div>
                  <SettlementStatusBadge status={s.status} />
                  <MoneyAmount amount={s.amount} currency={currency} className={s.status === 'confirmed' || s.status === 'pending_confirmation' ? '' : 'text-muted line-through'} />
                  {cancellable && <Button size="sm" variant="ghost" onClick={() => setCancelId(s.id)}>Annuler</Button>}
                </div>
              );
            })}
          </Card>
        )}
      </section>

      <SettlementDialog open={dialog.open} onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))} preset={dialog.preset}
        groupId={groupId} currency={currency} members={members} balances={balances} me={me} isAdmin={isAdmin} />
      <ReasonDialog open={!!rejectId} onOpenChange={(o) => !o && setRejectId(null)} title="Refuser le règlement" confirmLabel="Refuser"
        description="Le payeur sera prévenu que vous n’avez pas reçu ce paiement." onConfirm={(reason) => reject.mutateAsync({ id: rejectId!, reason })} />
      <ReasonDialog open={!!cancelId} onOpenChange={(o) => !o && setCancelId(null)} title="Annuler le règlement" confirmLabel="Annuler le règlement"
        description="Les soldes seront recalculés sans ce règlement." onConfirm={(reason) => cancel.mutateAsync({ id: cancelId!, reason })} />
    </div>
  );
}
