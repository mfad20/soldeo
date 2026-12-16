import { useState } from 'react';
import { Link } from 'react-router';
import { HandCoins, Plus } from 'lucide-react';
import { Card, EmptyState, LoadingBlock, PageHeader, QueryError, Select } from '@/components/ui';
import { SearchBox } from '@/components/shared';
import { useEntitlements } from '@/modules/profile';
import type { DebtDirection } from '@/types/database';
import { useDebts } from '../hooks';
import { DebtRow } from '../components/DebtRow';
import { DebtExportButtons } from '../components/ExportButtons';

export function DebtsListPage() {
  const [direction, setDirection] = useState<DebtDirection | 'all'>('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const { data, isLoading, error, refetch } = useDebts({ direction, status, search });
  const { data: ent } = useEntitlements();

  return (
    <>
      <PageHeader title="Mes dettes" subtitle="Prêts et emprunts personnels, visibles par vous seul."
        actions={<>
          <DebtExportButtons premium={!!ent?.limits.exports} />
          <Link to="/app/dettes/nouvelle" className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-600">
            <Plus className="size-4" aria-hidden /> Nouvelle
          </Link>
        </>} />

      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <SearchBox value={search} onChange={setSearch} placeholder="Contact ou motif" />
        <Select aria-label="Sens" value={direction} onChange={(e) => setDirection(e.target.value as DebtDirection | 'all')}>
          <option value="all">Prêts et emprunts</option>
          <option value="lent">Prêts (on me doit)</option>
          <option value="borrowed">Emprunts (je dois)</option>
        </Select>
        <Select aria-label="Statut" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">Tous statuts actifs</option>
          <option value="ongoing">En cours</option>
          <option value="overdue">En retard</option>
          <option value="repaid">Remboursées</option>
          <option value="cancelled">Annulées</option>
        </Select>
      </div>

      {isLoading ? <LoadingBlock /> : error ? <QueryError error={error} onRetry={refetch} /> : !data?.length ? (
        <EmptyState icon={<HandCoins className="size-8" />} title={search || direction !== 'all' || status !== 'all' ? 'Aucun résultat' : 'Aucune dette enregistrée'}
          action={<Link to="/app/dettes/nouvelle" className="font-semibold text-brand-700 hover:underline">Enregistrer un prêt ou un emprunt</Link>}>
          Notez ce que vous avez prêté ou emprunté pour ne plus rien oublier.
        </EmptyState>
      ) : (
        <Card className="divide-y divide-line overflow-hidden p-0 sm:p-0">
          {data.map((d) => <DebtRow key={d.debt_id} d={d} />)}
        </Card>
      )}
    </>
  );
}
