import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';

function useInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ['group'] }),
    qc.invalidateQueries({ queryKey: ['groups'] }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
    qc.invalidateQueries({ queryKey: ['history'] }),
  ]);
}

export function useExpenses(groupId: string | undefined) {
  return useQuery({ queryKey: ['group', groupId, 'expenses'], queryFn: () => api.listExpenses(groupId!), enabled: !!groupId });
}
export function useExpense(id: string | undefined) {
  return useQuery({ queryKey: ['group', 'expense', id], queryFn: () => api.getExpense(id!), enabled: !!id });
}
export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: api.listCategories, staleTime: Infinity });
}
export function useCreateExpense() {
  const inv = useInvalidate();
  return useMutation({ mutationFn: ({ groupId, input }: { groupId: string; input: api.ExpenseInput }) => api.createExpense(groupId, input), onSuccess: inv });
}
export function useReplaceExpense() {
  const inv = useInvalidate();
  return useMutation({ mutationFn: ({ id, version, input }: { id: string; version: number; input: api.ExpenseInput }) => api.replaceExpense(id, version, input), onSuccess: inv });
}
export function useCancelExpense() {
  const inv = useInvalidate();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => api.cancelExpense(id, reason), onSuccess: inv });
}
