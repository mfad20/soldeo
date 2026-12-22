import { appEnv, type Env, HttpError } from '../_shared/env.ts';
import { corsHeaders, errorResponse, json, sha256 } from '../_shared/http.ts';
import type { Sql } from '../_shared/db.ts';
import type { GetUserId } from '../_shared/auth.ts';
import { getProvider } from '../_shared/payments/registry.ts';
import { ProviderUnavailableError } from '../_shared/payments/provider.ts';

export interface Ctx { env: Env; sql: Sql; getUserId: GetUserId; fetch?: typeof fetch }

/** Route : /payments-webhook/{prestataire}. */
export async function handler(req: Request, ctx: Ctx): Promise<Response> {
  const cors = corsHeaders(ctx.env, req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'SOLDEO_METHOD_NOT_ALLOWED');
    const name = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? '';
    if (name === 'mock') return await mockWebhook(req, ctx, cors);
    return await providerWebhook(name, req, ctx);
  } catch (err) {
    return errorResponse(err, cors);
  }
}

/**
 * Simulation (hors production uniquement) : l'utilisateur connecté choisit l'issue de SON paiement fictif.
 * Le passage par record_webhook_event / apply_payment_result est identique à un vrai prestataire.
 */
async function mockWebhook(req: Request, ctx: Ctx, cors: Record<string, string>): Promise<Response> {
  if (appEnv(ctx.env) === 'production') throw new HttpError(403, 'SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE');
  const userId = await ctx.getUserId(req);
  const raw = await req.text();
  let body: { reference?: unknown; outcome?: unknown };
  try { body = JSON.parse(raw || '{}'); } catch { throw new HttpError(400, 'SOLDEO_INVALID_JSON'); }
  const outcomes = ['succeeded', 'failed', 'mismatch'] as const;
  if (typeof body.reference !== 'string' || !outcomes.includes(body.outcome as never)) {
    throw new HttpError(400, 'SOLDEO_INVALID_INPUT');
  }
  const outcome = body.outcome as (typeof outcomes)[number];
  const [pay] = await ctx.sql`select id, amount, currency, provider_transaction_id from billing.payments
                               where internal_reference = ${body.reference} and user_id = ${userId}::uuid and provider = 'mock'`;
  if (!pay) throw new HttpError(404, 'SOLDEO_PAYMENT_NOT_FOUND');

  const [ev] = await ctx.sql`select billing.record_webhook_event('mock', ${`mock:${body.reference}:${outcome}`}, ${outcome},
    ${await sha256(raw)}, true, ${body.reference}) as r`;
  const r = ev!.r as { event_id: string | null; duplicate: boolean };
  if (r.duplicate) return json({ status: 'duplicate' }, 200, cors);

  const amount = outcome === 'mismatch' ? Number(pay.amount) - 1 : Number(pay.amount);
  const status = outcome === 'failed' ? 'failed' : 'succeeded';
  const [res] = await ctx.sql`select billing.apply_payment_result(${pay.id}::uuid, ${status}::billing.payment_status,
    ${amount}, ${pay.currency}, ${pay.provider_transaction_id}) as r`;
  await ctx.sql`select billing.finish_webhook_event(${r.event_id}::uuid, 'processed')`;
  return json(res!.r, 200, cors);
}

/**
 * Prestataire réel : journaliser, ignorer les doublons, puis RELIRE le paiement chez le prestataire
 * (verifyPayment) avant d'appliquer quoi que ce soit. Toujours 200 une fois l'événement enregistré,
 * pour que le prestataire ne réessaie pas indéfiniment ; la réconciliation rattrape les erreurs.
 */
async function providerWebhook(name: string, req: Request, ctx: Ctx): Promise<Response> {
  const provider = getProvider(ctx.env, name, ctx.fetch);
  const raw = await req.text();
  if (raw.length > 65_536) throw new HttpError(413, 'SOLDEO_PAYLOAD_TOO_LARGE');
  let notice;
  try {
    notice = await provider.parseWebhook(raw, req.headers);
  } catch (err) {
    if (err instanceof ProviderUnavailableError) throw new HttpError(503, 'SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE');
    throw err;
  }
  const [ev] = await ctx.sql`select billing.record_webhook_event(${name}, ${notice.eventId}, ${notice.eventType},
    ${await sha256(raw)}, ${notice.signatureValid}, ${notice.reference}) as r`;
  const r = ev!.r as { event_id: string | null; duplicate: boolean; payment_id: string | null };
  if (r.duplicate) return json({ status: 'duplicate' });
  if (!notice.signatureValid || !r.payment_id || !notice.reference) return json({ status: 'ignored' });

  try {
    const [pay] = await ctx.sql`select provider_transaction_id from billing.payments where id = ${r.payment_id}::uuid`;
    const verified = await provider.verifyPayment(notice.reference, pay?.provider_transaction_id ?? null);
    if (verified) {
      await ctx.sql`select billing.apply_payment_result(${r.payment_id}::uuid, ${verified.status}::billing.payment_status,
        ${verified.amount}, ${verified.currency}, ${verified.providerTransactionId})`;
    }
    await ctx.sql`select billing.finish_webhook_event(${r.event_id}::uuid, 'processed')`;
  } catch (err) {
    await ctx.sql`select billing.finish_webhook_event(${r.event_id}::uuid, 'error', ${(err as Error).name})`;
  }
  return json({ status: 'received' });
}
