import { Link } from 'react-router';
import { LoadingBlock, PageHeader, QueryError } from '@/components/ui';
import { PlanCards, usePublicPlans } from '@/modules/subscriptions';
import { PublicLayout } from '../components/PublicLayout';

export function PricingPage() {
  const { data, isLoading, error, refetch } = usePublicPlans();
  return (
    <PublicLayout>
      <PageHeader title="Tarifs" subtitle="Gratuit pour commencer. Premium payé par Mobile Money, sans renouvellement automatique." />
      {isLoading ? <LoadingBlock /> : error ? <QueryError error={error} onRetry={refetch} /> : (
        <PlanCards plans={data!} action={(p) => (
          <Link to="/connexion" className="block rounded-full bg-brand-700 px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-800">
            {p.price_amount === 0 ? 'Créer mon compte' : 'Commencer'}
          </Link>
        )} />
      )}
      <p className="mt-6 text-xs text-muted">Prix en francs CFA (XOF), toutes taxes comprises le cas échéant. Les tarifs sont susceptibles d’évoluer ; le prix payé reste celui affiché au moment du paiement.</p>
    </PublicLayout>
  );
}
