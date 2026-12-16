import { Link } from 'react-router';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { DebtStatusBadge, MoneyAmount } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import type { DebtBalance } from '@/types/database';

export function DebtRow({ d }: { d: DebtBalance }) {
  const lent = d.direction === 'lent';
  const Icon = lent ? ArrowUpRight : ArrowDownLeft;
  return (
    <Link to={`/app/dettes/${d.debt_id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-canvas">
      <span className={`grid size-10 shrink-0 place-items-center rounded-full ${lent ? 'bg-positive-bg text-positive' : 'bg-negative-bg text-negative'}`} aria-hidden>
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{d.counterparty_name}</p>
        <p className="truncate text-sm text-muted">
          {lent ? 'Prêt' : 'Emprunt'}{d.reason ? ` · ${d.reason}` : ''}{d.due_on ? ` · échéance ${formatDate(d.due_on)}` : ''}
        </p>
      </div>
      <div className="text-right">
        <MoneyAmount amount={d.remaining_amount} currency={d.currency} tone={d.display_status === 'cancelled' ? 'neutral' : lent ? 'positive' : 'negative'} />
        <div className="mt-0.5"><DebtStatusBadge status={d.display_status} /></div>
      </div>
    </Link>
  );
}
