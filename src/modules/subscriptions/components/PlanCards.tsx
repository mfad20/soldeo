import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { Card, StatusBadge } from '@/components/ui';
import { formatMoney } from '@/lib/money';
import type { PublicPlan } from '@/types/database';

const INTERVAL = { month: 'mois', year: 'an' } as const;

export function PlanCards({ plans, action }: { plans: PublicPlan[]; action: (plan: PublicPlan) => ReactNode }) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {plans.map((p) => (
        <Card key={p.code} className={p.code === 'premium_yearly' ? 'ring-2 ring-brand-600' : ''}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-lg font-semibold">{p.name}</h3>
            {p.code === 'premium_yearly' && <StatusBadge tone="info">2 mois offerts</StatusBadge>}
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums">
            {p.price_amount === 0 ? 'Gratuit' : formatMoney(p.price_amount, p.currency)}
            {p.billing_interval && <span className="text-sm font-normal text-muted"> / {INTERVAL[p.billing_interval]}</span>}
          </p>
          <ul className="mt-4 space-y-2 text-sm">
            {p.features.map((f) => (
              <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-positive" aria-hidden />{f}</li>
            ))}
          </ul>
          <div className="mt-5">{action(p)}</div>
        </Card>
      ))}
    </div>
  );
}
