import { useNavigate } from 'react-router';
import { Bell, CheckCheck } from 'lucide-react';
import { Button, Card, EmptyState, LoadingBlock, PageHeader, QueryError } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import type { AppNotification } from '@/types/database';
import { useMarkAllRead, useMarkRead, useNotifications } from '../hooks';

function target(n: AppNotification): string | null {
  if (n.entity_type === 'debt' && n.entity_id) return `/app/dettes/${n.entity_id}`;
  if (n.entity_type === 'group' && n.entity_id) return `/app/groupes/${n.entity_id}`;
  if (n.type.startsWith('settlement.') || n.type.startsWith('expense.')) return '/app/groupes';
  if (n.type.startsWith('billing.')) return '/app/premium';
  return null;
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useNotifications();
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const unread = data?.filter((n) => !n.read_at).length ?? 0;

  return (
    <>
      <PageHeader title="Notifications" actions={unread > 0 && <Button variant="secondary" loading={markAll.isPending} onClick={() => markAll.mutate()}><CheckCheck className="size-4" aria-hidden /> Tout marquer comme lu</Button>} />
      {isLoading ? <LoadingBlock /> : error ? <QueryError error={error} onRetry={refetch} /> : !data?.length ? (
        <EmptyState icon={<Bell className="size-8" />} title="Aucune notification">Rappels d’échéance et activité de vos groupes apparaîtront ici.</EmptyState>
      ) : (
        <Card className="divide-y divide-line p-0 sm:p-0">
          {data.map((n) => (
            <button key={n.id} type="button" className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-canvas"
              onClick={() => { if (!n.read_at) markRead.mutate(n.id); const t = target(n); if (t) navigate(t); }}>
              <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-accent-600'}`} aria-label={n.read_at ? undefined : 'Non lue'} />
              <div className="min-w-0 flex-1">
                <p className={n.read_at ? 'font-medium' : 'font-semibold'}>{n.title}</p>
                <p className="text-sm text-muted">{n.body}</p>
                <p className="mt-0.5 text-xs text-muted">{formatDateTime(n.created_at)}</p>
              </div>
            </button>
          ))}
        </Card>
      )}
    </>
  );
}
