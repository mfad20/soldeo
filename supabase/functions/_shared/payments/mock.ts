import type { PaymentProvider } from './provider.ts';

/**
 * Prestataire fictif, pour le développement et la préproduction.
 * Refusé en production (voir registry.ts). La « page de paiement » est l'écran
 * /app/premium/simulation de l'application, signalé comme simulation.
 */
export function mockProvider(appOrigin: string): PaymentProvider {
  return {
    name: 'mock',
    async createCheckout(input) {
      return {
        checkoutUrl: `${appOrigin}/app/premium/simulation?ref=${encodeURIComponent(input.reference)}`,
        providerTransactionId: `MOCK-${input.reference}`,
        expiresAt: new Date(Date.now() + 30 * 60_000),
        simulated: true,
      };
    },
    // Le webhook fictif est traité à part (payments-webhook/mock, authentifié par l'utilisateur).
    async parseWebhook() {
      return { signatureValid: false, eventId: null, eventType: null, reference: null };
    },
    // Aucun état externe : la réconciliation laisse expirer les paiements fictifs abandonnés.
    async verifyPayment() {
      return null;
    },
  };
}
