/** Statuts que le prestataire peut confirmer après vérification serveur à serveur. */
export type VerifiedStatus = 'processing' | 'succeeded' | 'failed' | 'cancelled' | 'expired' | 'refunded';

export interface CheckoutInput {
  reference: string;
  amount: number;
  currency: string;
  description: string;
  returnUrl: string;
  notifyUrl: string;
}

export interface CheckoutResult {
  checkoutUrl: string;
  providerTransactionId: string | null;
  expiresAt: Date | null;
  simulated: boolean;
}

export interface VerifiedPayment {
  status: VerifiedStatus;
  amount: number;
  currency: string;
  providerTransactionId: string | null;
}

export interface WebhookNotice {
  signatureValid: boolean;
  eventId: string | null;
  eventType: string | null;
  reference: string | null;
}

/**
 * Adaptateur de prestataire. Le contenu d'un webhook n'est jamais cru tel quel :
 * il sert seulement à savoir quel paiement relire avec verifyPayment().
 */
export interface PaymentProvider {
  readonly name: string;
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  parseWebhook(rawBody: string, headers: Headers): Promise<WebhookNotice>;
  verifyPayment(reference: string, providerTransactionId: string | null): Promise<VerifiedPayment | null>;
}

export class ProviderUnavailableError extends Error {
  constructor(readonly provider: string, reason: string) {
    super(`${provider} : ${reason}`);
  }
}
