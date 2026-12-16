import { useState } from 'react';
import { Link } from 'react-router';
import { Ban, Pencil, Receipt } from 'lucide-react';
import { Button, Card, EmptyState, LoadingBlock, MoneyAmount, QueryError, StatusBadge } from '@/components/ui';
import { ReasonDialog } from '@/components/shared';
import { formatDate } from '@/lib/dates';
import type { GroupMember } from '@/types/database';
import { useCancelExpense, useCategories, useExpenses } from '../hooks';

interface Props { groupId: string; currency: string; members: GroupMember[]; me: GroupMember | null; isAdmin: boolean; archived: boolean }

export function ExpenseList({ groupId, currency, members, me, isAdmin, archived }: Props) {
  const { data, isLoading, error, refetch } = useExpenses(groupId);
  const { data: categories } = useCategories();
  const cancel = useCancelExpense();
  const [showCancelled, setShowCancelled] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const name = (id: string) => members.find((m) => m.id === id)?.display_name ?? '—';
  const label = (code: string) => categories?.find((c) => c.code === code)?.label_fr ?? code;

  if (isLoading) return <LoadingBlock />;
  if (error) return <QueryError error={error} onRetry={refetch} />;
  const list = (data ?? []).filter((e) => showCancelled || e.status === 'active');
  const cancelledCount = (data ?? []).filter((e) => e.status === 'cancelled').length;

  return (
    <div className="space-y-3">
      {cancelledCount > 0 && (
        <label className="inline-flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" className="accent-brand-700" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} />
          Afficher les dépenses annulées ou remplacées ({cancelledCount})
        </label>
      )}
      {!list.length ? (
        <EmptyState icon={<Receipt className="size-8" />} title="Aucune dépense"
          action={!archived && <Link to={`/app/groupes/${groupId}/depenses/nouvelle`} className="font-semibold text-brand-700 hover:underline">Ajouter la première dépense</Link>}>
          Les dépenses partagées et leur répartition apparaîtront ici.
        </EmptyState>
      ) : (
        <Card className="divide-y divide-line p-0 sm:p-0">
          {list.map((e) => {
            const myShare = e.expense_splits.find((s) => s.member_id === me?.id)?.share_amount ?? 0;
            const canEdit = !archived && e.status === 'active' && (isAdmin || e.created_by_member_id === me?.id);
            return (
              <div key={e.id} className={`flex items-start gap-3 px-4 py-3 ${e.status === 'cancelled' ? 'opacity-60' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{e.title} {e.status === 'cancelled' && <StatusBadge>{e.cancel_reason === 'Modifiée' ? 'Remplacée' : 'Annulée'}</StatusBadge>}</p>
                  <p className="text-sm text-muted">
                    Payé par {e.paid_by_member_id === me?.id ? 'vous' : name(e.paid_by_member_id)} · {formatDate(e.expense_date)} · {label(e.category)}
                    {' · '}{e.split_method === 'equal' ? `partagé entre ${e.expense_splits.length}` : 'parts personnalisées'}
                  </p>
                  {me && myShare > 0 && e.status === 'active' && <p className="text-sm">Votre part : <MoneyAmount amount={myShare} currency={currency} /></p>}
                </div>
                <MoneyAmount amount={e.amount} currency={currency} className={e.status === 'cancelled' ? 'line-through' : ''} />
                {canEdit && (
                  <div className="flex">
                    <Link to={`/app/groupes/${groupId}/depenses/${e.id}/modifier`} aria-label={`Modifier ${e.title}`} className="rounded-xl p-2 text-brand-700 hover:bg-brand-50">
                      <Pencil className="size-4" aria-hidden />
                    </Link>
                    <Button size="sm" variant="ghost" aria-label={`Annuler ${e.title}`} onClick={() => setCancelId(e.id)}><Ban className="size-4" aria-hidden /></Button>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}
      <ReasonDialog open={!!cancelId} onOpenChange={(o) => !o && setCancelId(null)} title="Annuler la dépense" confirmLabel="Annuler la dépense"
        description="La dépense restera visible, barrée, et ne comptera plus dans les soldes. Les participants seront prévenus."
        onConfirm={(reason) => cancel.mutateAsync({ id: cancelId!, reason })} />
    </div>
  );
}
