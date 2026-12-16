import { Suspense } from 'react';
import { Outlet } from 'react-router';
import { AppShell } from '@/components/layout';
import { LoadingBlock } from '@/components/ui';
import { useUnreadCount } from '@/modules/notifications';
import { TestModeBanner } from '@/modules/subscriptions';
import { OfflineBanner } from './OfflineBanner';

export function AppLayout() {
  const { data: unread = 0 } = useUnreadCount();
  return (
    <AppShell unread={unread} banner={<><TestModeBanner /><OfflineBanner /></>}>
      <Suspense fallback={<LoadingBlock />}><Outlet /></Suspense>
    </AppShell>
  );
}
