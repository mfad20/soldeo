import type { PaymentSummary } from './api';

export const PAYMENT_STATUS_LABEL: Record<PaymentSummary['status'], string> = {
  pending: 'En attente', processing: 'En cours', succeeded: 'Réussi', failed: 'Échoué',
  cancelled: 'Annulé', expired: 'Expiré', refunded: 'Remboursé',
};

export const PROVIDER_LABEL: Record<string, string> = {
  mock: 'Paiement fictif (test)', geniuspay: 'GeniusPay', cinetpay: 'CinetPay', wave: 'Wave', orange_money: 'Orange Money', mtn_momo: 'MTN MoMo',
};

export function limitText(v: number | null, unit: string) {
  return v === null ? `${unit} illimités` : `${v} ${unit} au maximum`;
}
