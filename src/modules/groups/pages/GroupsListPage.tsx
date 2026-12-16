import { useState } from 'react';
import { Link } from 'react-router';
import { Plus, Users } from 'lucide-react';
import { Card, EmptyState, LoadingBlock, MoneyAmount, PageHeader, QueryError, StatusBadge } from '@/components/ui';
import { useMyGroups } from '../hooks';

export function GroupsListPage() {
  const [archived, setArchived] = useState(false);
  const { data, isLoading, error, refetch } = useMyGroups(archived);
  return (
    <>
      <PageHeader title="Groupes" subtitle="Colocation, voyage, tontine, événement : partagez les dépenses."
        actions={<Link to="/app/groupes/nouveau" className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-600">
          <Plus className="size-4" aria-hidden /> Nouveau groupe</Link>} />
      <label className="mb-4 inline-flex items-center gap-2 text-sm text-muted">
        <input type="checkbox" className="accent-brand-700" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Afficher les groupes archivés
      </label>
      {isLoading ? <LoadingBlock /> : error ? <QueryError error={error} onRetry={refetch} /> : !data?.length ? (
        <EmptyState icon={<Users className="size-8" />} title="Aucun groupe"
          action={<Link to="/app/groupes/nouveau" className="font-semibold text-brand-700 hover:underline">Créer un groupe</Link>}>
          Créez un groupe puis invitez vos proches par un lien WhatsApp.
        </EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.map((g) => (
            <Link key={g.id} to={`/app/groupes/${g.id}`}>
              <Card className="h-full transition-shadow hover:shadow-md">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{g.name}</p>
                    <p className="text-sm text-muted">{g.member_count} membre{g.member_count > 1 ? 's' : ''} · {g.currency}</p>
                  </div>
                  {g.archived_at && <StatusBadge>Archivé</StatusBadge>}
                </div>
                <div className="mt-4">
                  <p className="text-xs text-muted">{g.my_net > 0 ? 'On vous doit' : g.my_net < 0 ? 'Vous devez' : 'Vous êtes à l’équilibre'}</p>
                  <MoneyAmount amount={Math.abs(g.my_net)} currency={g.currency} tone={g.my_net > 0 ? 'positive' : g.my_net < 0 ? 'negative' : 'neutral'} className="text-xl" />
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
