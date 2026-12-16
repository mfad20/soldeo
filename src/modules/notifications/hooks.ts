import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/modules/auth';
import * as api from './api';

export function useNotifications() {
  return useQuery({ queryKey: ['notifications', 'list'], queryFn: api.listNotifications });
}

/** Compteur relu chaque minute (pas de temps réel dans le MVP). */
export function useUnreadCount() {
  const { session } = useSession();
  return useQuery({ queryKey: ['notifications', 'unread'], queryFn: api.countUnread, enabled: !!session, refetchInterval: 60_000 });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.markRead, onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
}

export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: api.markAllRead, onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
}
