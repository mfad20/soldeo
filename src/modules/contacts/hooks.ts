import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';

export function useContacts(includeArchived = false) {
  return useQuery({ queryKey: ['contacts', { includeArchived }], queryFn: () => api.listContacts(includeArchived) });
}

export function useSaveContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: string; display_name: string; phone_e164: string | null; note: string | null }) =>
      v.id ? api.updateContact(v.id, v).then(() => undefined) : api.createContact(v).then(() => undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['contacts'] }),
  });
}

export function useArchiveContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) => api.updateContact(id, { archived_at: archived ? new Date().toISOString() : null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['contacts'] }),
  });
}
