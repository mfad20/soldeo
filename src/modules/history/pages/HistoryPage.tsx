import { useState } from 'react';
import { Link } from 'react-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { Alert, Button, Card, EmptyState, Field, Input, LoadingBlock, MoneyAmount, PageHeader, QueryError, Select, StatusBadge } from '@/components/ui';
import { SearchBox } from '@/components/shared';
import { rpc } from '@/services/supabase/client';
import { formatDate, todayIso } from '@/lib/dates';
import { useEntitlements } from '@/modules/profile';
import type { HistoryEntry } from '@/types/database';

const PAGE = 30;
const KIND_LABEL: Record<HistoryEntry['kind'], string> = { debt: 'Dette', repayment: 'Remboursement', expense: 'Dépense', settlement: 'Règlement' };

function describe(e: HistoryEntry): { text: string; tone: 'positive' | 'negative' | 'neutral' } {
  switch (e.kind) {
    case 'debt': return e.direction === 'lent' ? { text: 'Prêt accordé', tone: 'positive' } : { text: 'Emprunt', tone: 'negative' };
    case 'repayment': return { text: e.direction === 'lent' ? 'Remboursement reçu' : 'Remboursement versé', tone: 'neutral' };
    case 'expense': return { text: e.direction === 'paid' ? 'Dépense payée par vous' : 'Dépense partagée', tone: 'neutral' };
    case 'settlement': return { text: e.direction === 'out' ? 'Règlement versé' : e.direction === 'in' ? 'Règlement reçu' : 'Règlement entre membres', tone: 'neutral' };
  }
}

function link(e: HistoryEntry): string {
  if (e.kind === 'debt') return `/app/dettes/${e.entity_id}`;
  if (e.kind === 'repayment') return `/app/dettes/${e.parent_id}`;
  if (e.kind === 'expense') return `/app/groupes/${e.group_id}`;
  return `/app/groupes/${e.group_id}?tab=soldes`;
}

const inactive = (e: HistoryEntry) => ['cancelled', 'reversed', 'rejected'].includes(e.status);

export function HistoryPage() {
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const { data: ent } = useEntitlements();
  const q = useInfiniteQuery({
    queryKey: ['history', { kind, search, from, to }],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => rpc<HistoryEntry[]>('get_history', {
      p_from: from || null, p_to: to || null, p_kind: kind || null, p_search: search || null, p_limit: PAGE, p_offset: pageParam,
    }),
    getNextPageParam: (last, pages) => (last.length === PAGE ? pages.length * PAGE : undefined),
  });
  const rows = q.data?.pages.flat() ?? [];

  return (
    <>
      <PageHeader title="Historique" subtitle="Toutes vos opérations : dettes, remboursements, dépenses et règlements." />
      {ent && ent.limits.history_days !== null && (
        <Alert tone="info" className="mb-4">Offre gratuite : historique des {ent.limits.history_days} derniers jours. <Link to="/app/premium" className="font-semibold underline">Historique complet avec le Premium</Link></Alert>
      )}
      <div className="mb-4 grid gap-3 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <SearchBox value={search} onChange={setSearch} placeholder="Nom, titre, groupe" />
        <Select aria-label="Type d’opération" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Tous les types</option>
          <option value="debt">Dettes</option>
          <option value="repayment">Remboursements</option>
          <option value="expense">Dépenses</option>
          <option value="settlement">Règlements</option>
        </Select>
        <Field label="Du" className="[&>label]:sr-only">{(id) => <Input id={id} type="date" aria-label="Date de début" max={to || todayIso()} value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <Field label="Au" className="[&>label]:sr-only">{(id) => <Input id={id} type="date" aria-label="Date de fin" min={from} max={todayIso()} value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
      </div>
      {q.isLoading ? <LoadingBlock /> : q.error ? <QueryError error={q.error} onRetry={q.refetch} /> : !rows.length ? (
        <EmptyState icon={<Clock className="size-8" />} title="Aucune opération">Rien ne correspond à ces critères.</EmptyState>
      ) : (
        <>
          <Card className="divide-y divide-line p-0 sm:p-0">
            {rows.map((e) => {
              const d = describe(e);
              return (
                <Link key={`${e.kind}-${e.entity_id}`} to={link(e)} className={`flex items-center gap-3 px-4 py-3 hover:bg-canvas ${inactive(e) ? 'opacity-60' : ''}`}>
                  <div className="w-20 shrink-0 text-xs text-muted">{formatDate(e.occurred_on)}</div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{e.title}</p>
                    <p className="truncate text-xs text-muted">{d.text}{e.group_name ? ` · ${e.group_name}` : ''}</p>
                  </div>
                  <StatusBadge className="hidden sm:inline-flex">{KIND_LABEL[e.kind]}</StatusBadge>
                  {inactive(e) && <StatusBadge>{e.status === 'reversed' ? 'Contrepassé' : e.status === 'rejected' ? 'Refusé' : 'Annulé'}</StatusBadge>}
                  <MoneyAmount amount={e.amount} currency={e.currency} tone={inactive(e) ? 'neutral' : d.tone} className={inactive(e) ? 'line-through' : ''} />
                </Link>
              );
            })}
          </Card>
          {q.hasNextPage && <div className="mt-4 text-center"><Button variant="secondary" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Voir plus</Button></div>}
        </>
      )}
    </>
  );
}
