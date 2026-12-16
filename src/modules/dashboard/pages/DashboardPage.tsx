import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, HandCoins, Plus, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, Card, CardTitle, DebtStatusBadge, EmptyState, LoadingBlock, MoneyAmount, PageHeader, QueryError } from '@/components/ui';
import { rpc } from '@/services/supabase/client';
import { formatDate, formatMonth } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { useMyProfile } from '@/modules/profile';

interface Summary {
  debts_by_currency: { currency: string; lent_outstanding: number; borrowed_outstanding: number; lent_count: number; borrowed_count: number; overdue_count: number; due_soon_count: number }[];
  groups_by_currency: { currency: string; position: number; to_receive: number; to_pay: number; groups_count: number }[];
  monthly: { month: string; currency: string; lent: number; borrowed: number; repaid: number }[];
  upcoming: { debt_id: string; direction: 'lent' | 'borrowed'; counterparty_name: string; remaining_amount: number; currency: string; due_on: string; display_status: string }[];
  pending_settlements: number;
}

/** Tous les totaux viennent du serveur (get_dashboard_summary), par devise : jamais additionnés ici. */
export function DashboardPage() {
  const { data: profile } = useMyProfile();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['dashboard'], queryFn: () => rpc<Summary>('get_dashboard_summary') });

  if (isLoading) return <LoadingBlock />;
  if (error) return <QueryError error={error} onRetry={refetch} />;
  if (!data) return null;

  const empty = !data.debts_by_currency.length && !data.groups_by_currency.length;
  const chartCurrency = data.debts_by_currency[0]?.currency;
  const chart = data.monthly.filter((m) => m.currency === chartCurrency).map((m) => ({ ...m, label: formatMonth(m.month) }));
  const overdue = data.debts_by_currency.reduce((n, d) => n + d.overdue_count, 0);

  return (
    <>
      <PageHeader title={`Bonjour${profile?.first_name ? ` ${profile.first_name}` : ''}`} subtitle="Où en sont vos comptes."
        actions={<>
          <Link to="/app/dettes/nouvelle" className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-600"><Plus className="size-4" aria-hidden /> Dette</Link>
          <Link to="/app/groupes/nouveau" className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:bg-canvas"><Users className="size-4" aria-hidden /> Groupe</Link>
        </>} />

      {(overdue > 0 || data.pending_settlements > 0) && (
        <div className="mb-4 space-y-2">
          {overdue > 0 && <Alert tone="error"><Link to="/app/dettes" className="font-semibold underline">{overdue} dette{overdue > 1 ? 's' : ''} en retard</Link> : l’échéance prévue est dépassée.</Alert>}
          {data.pending_settlements > 0 && <Alert tone="warning"><Link to="/app/groupes" className="font-semibold underline">{data.pending_settlements} règlement{data.pending_settlements > 1 ? 's' : ''} à confirmer</Link> dans vos groupes.</Alert>}
        </div>
      )}

      {empty ? (
        <EmptyState icon={<HandCoins className="size-8" />} title="Bienvenue sur Soldeo"
          action={<div className="flex flex-wrap justify-center gap-4 text-sm font-semibold text-brand-700">
            <Link to="/app/dettes/nouvelle" className="hover:underline">Noter un prêt ou un emprunt</Link>
            <Link to="/app/groupes/nouveau" className="hover:underline">Créer un groupe</Link>
          </div>}>
          Aucune opération pour l’instant. Vos totaux apparaîtront ici dès votre première saisie.
        </EmptyState>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.debts_by_currency.map((d) => (
              <Card key={`lent-${d.currency}`}>
                <p className="text-sm text-muted">On me doit ({d.currency})</p>
                <MoneyAmount amount={d.lent_outstanding} currency={d.currency} tone={d.lent_outstanding > 0 ? 'positive' : 'neutral'} className="text-2xl" />
                <p className="mt-1 text-xs text-muted">{d.lent_count} prêt{d.lent_count > 1 ? 's' : ''} en cours</p>
              </Card>
            ))}
            {data.debts_by_currency.map((d) => (
              <Card key={`borrowed-${d.currency}`}>
                <p className="text-sm text-muted">Je dois ({d.currency})</p>
                <MoneyAmount amount={d.borrowed_outstanding} currency={d.currency} tone={d.borrowed_outstanding > 0 ? 'negative' : 'neutral'} className="text-2xl" />
                <p className="mt-1 text-xs text-muted">{d.borrowed_count} emprunt{d.borrowed_count > 1 ? 's' : ''} en cours{d.due_soon_count ? ` · ${d.due_soon_count} échéance(s) sous 7 jours` : ''}</p>
              </Card>
            ))}
            {data.groups_by_currency.map((g) => (
              <Card key={`grp-${g.currency}`}>
                <p className="text-sm text-muted">Position dans mes groupes ({g.currency})</p>
                <MoneyAmount amount={g.position} currency={g.currency} signed tone="auto" className="text-2xl" />
                <p className="mt-1 text-xs text-muted">{g.groups_count} groupe{g.groups_count > 1 ? 's' : ''} · à recevoir {formatMoney(g.to_receive, g.currency)} · à payer {formatMoney(g.to_pay, g.currency)}</p>
              </Card>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            {chartCurrency && (
              <Card className="lg:col-span-3">
                <CardTitle className="mb-3">Six derniers mois ({chartCurrency})</CardTitle>
                <div className="h-64" role="img" aria-label={`Graphique des prêts, emprunts et remboursements par mois, en ${chartCurrency}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chart} margin={{ left: 0, right: 8, top: 8 }}>
                      <CartesianGrid vertical={false} stroke="#e2e6e1" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
                      <YAxis tickLine={false} axisLine={false} fontSize={11} width={56}
                        tickFormatter={(v: number) => new Intl.NumberFormat('fr-CI', { notation: 'compact' }).format(v)} />
                      <Tooltip formatter={(v) => formatMoney(Number(v), chartCurrency)} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="lent" name="Prêté" fill="#16806b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="borrowed" name="Emprunté" fill="#e8833a" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="repaid" name="Remboursé" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            )}
            <Card className="lg:col-span-2">
              <CardTitle className="mb-3">Prochaines échéances</CardTitle>
              {!data.upcoming.length ? <p className="text-sm text-muted">Aucune échéance prévue.</p> : (
                <ul className="divide-y divide-line">
                  {data.upcoming.map((u) => (
                    <li key={u.debt_id}>
                      <Link to={`/app/dettes/${u.debt_id}`} className="flex items-center gap-3 py-2.5 hover:text-brand-700">
                        {u.display_status === 'overdue' && <AlertTriangle className="size-4 text-negative" aria-hidden />}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{u.counterparty_name}</p>
                          <p className="text-xs text-muted">{formatDate(u.due_on)} · {u.direction === 'lent' ? 'vous doit' : 'à rembourser'}</p>
                        </div>
                        <div className="text-right">
                          <MoneyAmount amount={u.remaining_amount} currency={u.currency} className="text-sm" />
                          <div><DebtStatusBadge status={u.display_status} /></div>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <Link to="/app/historique" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">Tout l’historique <ArrowRight className="size-4" aria-hidden /></Link>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
