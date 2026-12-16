import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';

function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ['group'] }),
    qc.invalidateQueries({ queryKey: ['groups'] }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
    qc.invalidateQueries({ queryKey: ['history'] }),
    qc.invalidateQueries({ queryKey: ['notifications'] }),
  ]);
}

export const useSettlements = (groupId: string | undefined) =>
  useQuery({ queryKey: ['group', groupId, 'settlements'], queryFn: () => api.listSettlements(groupId!), enabled: !!groupId });
export const useSuggestions = (groupId: string | undefined) =>
  useQuery({ queryKey: ['group', groupId, 'suggestions'], queryFn: () => api.suggestSettlements(groupId!), enabled: !!groupId });

export function useRecordSettlement() { const inv = useInvalidate(); return useMutation({ mutationFn: api.recordSettlement, onSuccess: inv }); }
export function useConfirmSettlement() { const inv = useInvalidate(); return useMutation({ mutationFn: api.confirmSettlement, onSuccess: inv }); }
export function useRejectSettlement() {
  const inv = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => api.rejectSettlement(id, reason), onSuccess: inv });
}
export function useCancelSettlement() {
  const inv = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => api.cancelSettlement(id, reason), onSuccess: inv });
}
