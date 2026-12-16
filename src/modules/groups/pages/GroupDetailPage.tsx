import { Link, useParams, useSearchParams } from 'react-router';
import { Plus, Settings } from 'lucide-react';
import { Alert, Card, EmptyState, LoadingBlock, MoneyAmount, PageHeader, QueryError } from '@/components/ui';
import { BackLink } from '@/components/shared';
import { cn } from '@/lib/cn';
import { ExpenseList } from '@/modules/expenses';
import { SettlementsPanel } from '@/modules/settlements';
import { useBalances, useGroup, useMyMembership } from '../hooks';
import { MembersPanel } from '../components/MembersPanel';

const TABS = [
  { id: 'depenses', label: 'Dépenses' },
  { id: 'soldes', label: 'Soldes et règlements' },
  { id: 'membres', label: 'Membres' },
] as const;

export function GroupDetailPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab')! : 'depenses';
  const { data: group, isLoading, error, refetch } = useGroup(id);
  const { me, isAdmin, members } = useMyMembership(id);
  const { data: balances } = useBalances(group && me ? id : undefined);

  if (isLoading || members.isLoading) return <LoadingBlock />;
  if (error) return <QueryError error={error} onRetry={refetch} />;
  if (!group || !me) {
    return <EmptyState title="Groupe introuvable" action={<Link to="/app/groupes" className="font-semibold text-brand-700">Retour aux groupes</Link>}>
      Vous n’êtes pas (ou plus) membre de ce groupe.</EmptyState>;
  }
  const archived = !!group.archived_at;
  const myNet = balances?.find((b) => b.member_id === me.id)?.net ?? 0;

  return (
    <>
      <PageHeader back={<BackLink to="/app/groupes" label="Groupes" />} title={group.name} subtitle={group.description ?? `Devise : ${group.currency}`}
        actions={<>
          {isAdmin && !archived && <Link to={`/app/groupes/${group.id}/parametres`} aria-label="Paramètres du groupe" className="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-surface hover:bg-canvas"><Settings className="size-4" aria-hidden /></Link>}
          {!archived && <Link to={`/app/groupes/${group.id}/depenses/nouvelle`} className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-600"><Plus className="size-4" aria-hidden /> Dépense</Link>}
        </>} />
      {archived && <Alert tone="info" className="mb-4">Groupe archivé : consultation seule.</Alert>}

      <Card className="mb-4 flex items-center justify-between">
        <span className="text-sm text-muted">{myNet > 0 ? 'On vous doit dans ce groupe' : myNet < 0 ? 'Vous devez dans ce groupe' : 'Vous êtes à l’équilibre'}</span>
        <MoneyAmount amount={Math.abs(myNet)} currency={group.currency} tone={myNet > 0 ? 'positive' : myNet < 0 ? 'negative' : 'neutral'} className="text-xl" />
      </Card>

      <div role="tablist" aria-label="Sections du groupe" className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-surface p-1 shadow-card">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} id={`tab-${t.id}`} aria-controls={`panel-${t.id}`}
            onClick={() => setParams({ tab: t.id }, { replace: true })}
            className={cn('flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold', tab === t.id ? 'bg-brand-700 text-white' : 'text-muted hover:text-ink')}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'depenses' && <ExpenseList groupId={group.id} currency={group.currency} members={members.data ?? []} me={me} isAdmin={isAdmin} archived={archived} />}
        {tab === 'soldes' && (balances ? <SettlementsPanel groupId={group.id} currency={group.currency} members={members.data ?? []} balances={balances} me={me} isAdmin={isAdmin} archived={archived} /> : <LoadingBlock />)}
        {tab === 'membres' && <MembersPanel group={group} members={members.data ?? []} balances={balances ?? []} me={me} isAdmin={isAdmin} />}
      </div>
    </>
  );
}
