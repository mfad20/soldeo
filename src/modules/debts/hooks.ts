import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from './api';

/** Après une écriture financière : tout ce qui en dépend est relu sur le serveur. */
function useInvalidateDebts() {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ['debts'] }),
    qc.invalidateQueries({ queryKey: ['debt'] }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
    qc.invalidateQueries({ queryKey: ['history'] }),
    qc.invalidateQueries({ queryKey: ['entitlements'] }),
    qc.invalidateQueries({ queryKey: ['contacts'] }),
  ]);
}

export function useDebts(filters: api.DebtFilters) {
  return useQuery({ queryKey: ['debts', filters], queryFn: () => api.listDebts(filters) });
}

export function useDebt(id: string | undefined) {
  return useQuery({ queryKey: ['debt', id], queryFn: () => api.getDebt(id!), enabled: !!id });
}

export function useDebtReplacement(id: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ['debt', id, 'replacement'], queryFn: () => api.getReplacement(id!), enabled: !!id && enabled });
}

export function useRepayments(debtId: string | undefined) {
  return useQuery({ queryKey: ['debt', debtId, 'repayments'], queryFn: () => api.listRepayments(debtId!), enabled: !!debtId });
}

export function useCreateDebt() {
  const invalidate = useInvalidateDebts();
  return useMutation({ mutationFn: api.createDebt, onSuccess: invalidate });
}
export function useUpdateDebt() {
  const invalidate = useInvalidateDebts();
  return useMutation({ mutationFn: api.updateDebtDetails, onSuccess: invalidate });
}
export function useRecordRepayment() {
  const invalidate = useInvalidateDebts();
  return useMutation({ mutationFn: api.recordRepayment, onSuccess: invalidate });
}
export function useReverseRepayment() {
  const invalidate = useInvalidateDebts();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => api.reverseRepayment(id, reason), onSuccess: invalidate });
}
export function useReplaceDebt() {
  const invalidate = useInvalidateDebts();
  return useMutation({ mutationFn: api.replaceDebt, onSuccess: invalidate });
}
export function useCancelDebt() {
  const invalidate = useInvalidateDebts();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => api.cancelDebt(id, reason), onSuccess: invalidate });
}
