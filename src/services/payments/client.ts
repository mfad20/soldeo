import { invokeFunction } from '@/services/supabase/functions';

export interface CheckoutSession { reference: string; checkout_url: string; provider: string; simulated: boolean }

/**
 * Démarre un paiement Premium. Seul le code du plan est envoyé : le montant est lu en base
 * par l'Edge Function, et aucune clé de prestataire n'existe côté navigateur.
 */
export async function startCheckout(planCode: string, idempotencyKey: string): Promise<CheckoutSession> {
  const data = await invokeFunction<CheckoutSession | null>('payments-create', { plan_code: planCode, idempotency_key: idempotencyKey });
  if (!data) throw new Error('SOLDEO_INTERNAL');
  return data;
}

/** Paiement fictif (préproduction uniquement) : le serveur refuse cet appel en production. */
export async function completeMockPayment(reference: string, outcome: 'succeeded' | 'failed'): Promise<void> {
  await invokeFunction('payments-webhook/mock', { reference, outcome });
}
