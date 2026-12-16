import { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as api from './api';

export const usePublicPlans = () => useQuery({ queryKey: ['plans'], queryFn: api.getPublicPlans, staleTime: 3_600_000 });
export const useBillingStatus = () => useQuery({ queryKey: ['billing', 'status'], queryFn: api.getBillingStatus });

const FINAL = ['succeeded', 'failed', 'cancelled', 'expired', 'refunded'];

/** Relit le statut d'un paiement toutes les 3 s pendant 3 minutes au plus, tant qu'il n'est pas final. */
export function usePaymentStatus(reference: string | null) {
  const started = useRef<number | null>(null);
  return useQuery({
    queryKey: ['billing', 'payment', reference],
    queryFn: () => api.getPayment(reference!),
    enabled: !!reference,
    refetchInterval: (q) => {
      const status = q.state.data?.status;
      if (status && FINAL.includes(status)) return false;
      started.current ??= Date.now();
      return Date.now() - started.current < 180_000 ? 3000 : false;
    },
  });
}
export { FINAL as FINAL_PAYMENT_STATUSES };
