import { rpc } from '@/services/supabase/client';
import type { Entitlements, PublicPlan } from '@/types/database';

export interface PaymentSummary {
  id: string;
  internal_reference: string;
  provider: string;
  amount: number;
  currency: string;
  status: 'pending' | 'processing' | 'succeeded' | 'failed' | 'cancelled' | 'expired' | 'refunded';
  created_at?: string;
  paid_at: string | null;
  plan_name?: string;
  requires_review: boolean;
}

export interface BillingStatus {
  entitlements: Entitlements;
  subscriptions: { id: string; plan_code: string; plan_name: string; status: string; starts_at: string; expires_at: string }[];
  payments: PaymentSummary[];
}

export const getPublicPlans = () => rpc<PublicPlan[]>('get_public_plans');
export const getBillingStatus = () => rpc<BillingStatus>('get_my_billing_status');
export const getPayment = (reference: string) => rpc<PaymentSummary>('get_my_payment', { p_reference: reference });
