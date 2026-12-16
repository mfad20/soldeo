import { type PaymentProvider, ProviderUnavailableError } from './provider.ts';

/**
 * Prestataires réels : NON IMPLÉMENTÉS, statut « en attente d'accès ».
 * Aucun endpoint n'est codé sans la documentation officielle et un accès sandbox
 * (identifiants marchand, clé de signature des notifications). Voir docs/PAIEMENTS.md.
 */
function pendingProvider(name: string, missing: string): PaymentProvider {
  const fail = (): never => {
    throw new ProviderUnavailableError(name, `en attente d'accès (${missing})`);
  };
  return { name, createCheckout: async () => fail(), parseWebhook: async () => fail(), verifyPayment: async () => fail() };
}

export const cinetpay = pendingProvider('cinetpay', 'documentation officielle CinetPay et identifiants sandbox : site_id, apikey, secret de notification');
export const wave = pendingProvider('wave', 'contrat Wave Business et clé API Checkout');
export const orangeMoney = pendingProvider('orange_money', 'contrat Orange Money Web Payment Côte d’Ivoire');
