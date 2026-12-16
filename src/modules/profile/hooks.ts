import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/modules/auth';
import * as api from './api';

export function useMyProfile() {
  const { session } = useSession();
  const uid = session?.user.id;
  return useQuery({ queryKey: ['profile', uid], queryFn: () => api.fetchMyProfile(uid!), enabled: !!uid });
}

export function useUpdateProfile() {
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Parameters<typeof api.updateMyProfile>[1]) => api.updateMyProfile(session!.user.id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });
}

export function usePreferences() {
  const { session } = useSession();
  const uid = session?.user.id;
  return useQuery({ queryKey: ['preferences', uid], queryFn: () => api.fetchPreferences(uid!), enabled: !!uid });
}

export function useUpdatePreferences() {
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Parameters<typeof api.updatePreferences>[1]) => api.updatePreferences(session!.user.id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['preferences'] }),
  });
}

/** Droits effectifs : seule source de vérité pour les limites et le Premium. */
export function useEntitlements() {
  const { session } = useSession();
  return useQuery({ queryKey: ['entitlements', session?.user.id], queryFn: api.fetchEntitlements, enabled: !!session });
}
