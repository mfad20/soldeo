import { supabase } from '@/services/supabase/client';

export interface CheckoutSession { reference: string; checkout_url: string; provider: string; simulated: boolean }

/**
 * Démarre un paiement Premium. Seul le code du plan est envoyé : le montant est lu en base
 * par l'Edge Function, et aucune clé de prestataire n'existe côté navigateur.
 */
export async function startCheckout(planCode: string, idempotencyKey: string): Promise<CheckoutSession> {
  const { data, error } = await supabase.functions.invoke<CheckoutSession>('payments-create', {
    body: { plan_code: planCode, idempotency_key: idempotencyKey },
  });
  if (error) throw error;
  if (!data) throw new Error('Réponse vide du serveur de paiement');
  return data;
}

/** Paiement fictif (préproduction uniquement) : le serveur refuse cet appel en production. */
export async function completeMockPayment(reference: string, outcome: 'succeeded' | 'failed'): Promise<void> {
  const { error } = await supabase.functions.invoke('payments-webhook/mock', { body: { reference, outcome } });
  if (error) throw error;
}
