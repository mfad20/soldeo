/**
 * Adaptateur GeniusPay — écrit d'après la documentation officielle uniquement :
 * https://geniuspay.ci/docs/api (consultée le 22/12/2026). Aucun autre endpoint n'est utilisé.
 *
 *  - Base : https://geniuspay.ci/api/v1/merchant ; en-têtes X-API-Key (pk_…) et X-API-Secret (sk_…).
 *    Le mode (sandbox ou live) est celui des clés ; l'URL est la même.
 *  - POST /payments sans payment_method → page de checkout hébergée (checkout_url, expire après 24 h).
 *  - GET /payments/{reference} → statut : pending, processing, completed, failed, expired
 *    (et cancelled, refunded d'après la page « Statuts »).
 *  - Webhook : X-Webhook-Signature = HMAC-SHA256(timestamp + "." + json_payload, secret whsec_…),
 *    X-Webhook-Timestamp à moins de 5 minutes, X-Webhook-Environment = sandbox | live.
 */
import { type PaymentProvider, ProviderUnavailableError, type VerifiedStatus } from './provider.ts';

export const GENIUSPAY_BASE_URL = 'https://geniuspay.ci/api/v1/merchant';
const REPLAY_WINDOW_SECONDS = 300;

export interface GeniusPayConfig {
  apiKey: string;
  apiSecret: string;
  webhookSecret: string;
  /** Environnement attendu : « live » en production, « sandbox » ailleurs. */
  environment: 'sandbox' | 'live';
  fetch?: typeof fetch;
  now?: () => number;
}

interface GpPayment {
  reference: string;
  amount: number | string;
  currency?: string;
  status: string;
  checkout_url?: string;
  payment_url?: string;
  expires_at?: string | null;
  environment?: string;
  metadata?: Record<string, unknown> | null;
}

const STATUS: Record<string, VerifiedStatus | null> = {
  pending: null, // rien de nouveau : le paiement reste « en cours » chez nous
  processing: 'processing',
  completed: 'succeeded',
  failed: 'failed',
  cancelled: 'cancelled',
  expired: 'expired',
  refunded: 'refunded',
};

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function geniusPaySignature(secret: string, timestamp: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${body}`)));
}

function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** Montant FCFA entier ; toute autre valeur force un écart (paiement « à vérifier »). */
function toFcfa(v: unknown): number {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return Number.isSafeInteger(n) && n > 0 ? n : -1;
}

export function geniusPayProvider(cfg: GeniusPayConfig): PaymentProvider {
  const doFetch = cfg.fetch ?? fetch;
  const now = cfg.now ?? (() => Date.now());
  const keyEnv = cfg.apiSecret.startsWith('sk_live_') ? 'live' : cfg.apiSecret.startsWith('sk_sandbox_') ? 'sandbox' : null;
  // Garde-fou : jamais de clé live hors production, jamais de clé sandbox en production.
  if (keyEnv !== cfg.environment) {
    throw new ProviderUnavailableError('geniuspay', `clé ${keyEnv ?? 'inconnue'} alors que l'environnement attendu est ${cfg.environment}`);
  }

  async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<GpPayment | null> {
    let res: Response;
    try {
      res = await doFetch(`${GENIUSPAY_BASE_URL}${path}`, {
        method,
        headers: {
          'X-API-Key': cfg.apiKey,
          'X-API-Secret': cfg.apiSecret,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ProviderUnavailableError('geniuspay', 'réseau');
    }
    const json = await res.json().catch(() => null) as { success?: boolean; data?: GpPayment; error?: { code?: string } } | null;
    if (res.status === 404 && json?.error?.code === 'TRANSACTION_NOT_FOUND') return null;
    if (!res.ok || !json?.success || !json.data) {
      // Code d'erreur GeniusPay seulement (MISSING_API_KEY, VALIDATION_ERROR…) : jamais les clés ni le corps.
      throw new ProviderUnavailableError('geniuspay', `HTTP ${res.status} ${json?.error?.code ?? ''}`.trim());
    }
    return json.data;
  }

  return {
    name: 'geniuspay',

    async createCheckout(input) {
      const data = await call('POST', '/payments', {
        amount: input.amount,
        currency: input.currency,
        description: input.description,
        success_url: input.returnUrl,
        error_url: input.returnUrl,
        // Notre référence voyage dans les metadata, renvoyées telles quelles par l'API et les webhooks.
        metadata: { soldeo_reference: input.reference },
      });
      const url = data?.checkout_url ?? data?.payment_url;
      if (!data?.reference || !url) throw new ProviderUnavailableError('geniuspay', 'réponse incomplète');
      if (data.environment && data.environment !== cfg.environment) {
        throw new ProviderUnavailableError('geniuspay', `environnement ${data.environment} inattendu`);
      }
      return {
        checkoutUrl: url,
        providerTransactionId: data.reference,
        expiresAt: data.expires_at ? new Date(data.expires_at) : null,
        simulated: false,
      };
    },

    async parseWebhook(rawBody, headers) {
      const signature = headers.get('x-webhook-signature') ?? '';
      const timestamp = headers.get('x-webhook-timestamp') ?? '';
      const environment = headers.get('x-webhook-environment');
      let payload: { id?: string; event?: string; data?: { metadata?: { soldeo_reference?: unknown } } } = {};
      try { payload = JSON.parse(rawBody); } catch { /* signature invalide ci-dessous */ }
      const fresh = /^\d+$/.test(timestamp) && Math.abs(now() / 1000 - Number(timestamp)) <= REPLAY_WINDOW_SECONDS;
      const expected = await geniusPaySignature(cfg.webhookSecret, timestamp, rawBody);
      const signatureValid = fresh && signature.length > 0 && safeEqual(expected, signature.toLowerCase())
        && environment === cfg.environment;
      const ref = payload.data?.metadata?.soldeo_reference;
      return {
        signatureValid,
        eventId: typeof payload.id === 'string' ? payload.id : null,
        eventType: typeof payload.event === 'string' ? payload.event : headers.get('x-webhook-event'),
        reference: typeof ref === 'string' ? ref : null,
      };
    },

    // Relecture côté serveur par la référence GeniusPay enregistrée chez nous (jamais celle du webhook).
    async verifyPayment(reference, providerTransactionId) {
      if (!providerTransactionId) return null;
      const data = await call('GET', `/payments/${encodeURIComponent(providerTransactionId)}`);
      if (!data) return null;
      const status = STATUS[data.status];
      if (status === undefined) throw new ProviderUnavailableError('geniuspay', `statut inconnu ${data.status}`);
      if (status === null) return null;
      const belongs = data.reference === providerTransactionId && data.metadata?.soldeo_reference === reference
        && (!data.environment || data.environment === cfg.environment);
      return {
        status,
        // Si la transaction ne correspond pas à notre paiement, on force un écart : « échoué, à vérifier ».
        amount: belongs ? toFcfa(data.amount) : -1,
        currency: data.currency ?? 'XOF',
        providerTransactionId: data.reference,
      };
    },
  };
}
