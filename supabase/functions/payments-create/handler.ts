import type { Env } from '../_shared/env.ts';
import { HttpError } from '../_shared/env.ts';
import { corsHeaders, errorResponse, json, readJson } from '../_shared/http.ts';
import type { Sql } from '../_shared/db.ts';
import type { GetUserId } from '../_shared/auth.ts';
import { activeProviderName, getProvider } from '../_shared/payments/registry.ts';
import { ProviderUnavailableError } from '../_shared/payments/provider.ts';

export interface Ctx { env: Env; sql: Sql; getUserId: GetUserId; fetch?: typeof fetch }

/**
 * Démarre un paiement Premium. Le navigateur n'envoie que le plan et une clé d'idempotence :
 * le montant et la devise sont lus en base par billing.create_payment_intent.
 */
export async function handler(req: Request, ctx: Ctx): Promise<Response> {
  const cors = corsHeaders(ctx.env, req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'SOLDEO_METHOD_NOT_ALLOWED');
    const userId = await ctx.getUserId(req);
    const body = await readJson<{ plan_code?: unknown; idempotency_key?: unknown }>(req);
    if (typeof body.plan_code !== 'string' || typeof body.idempotency_key !== 'string') {
      throw new HttpError(400, 'SOLDEO_INVALID_INPUT');
    }
    const providerName = activeProviderName(ctx.env);
    const provider = getProvider(ctx.env, providerName, ctx.fetch);

    const [pay] = await ctx.sql`
      select p.id, p.internal_reference, p.amount, p.currency, p.status, p.checkout_url, pl.name as plan_name
        from billing.create_payment_intent(${userId}::uuid, ${body.plan_code}, ${body.idempotency_key}, ${providerName}) p
        join billing.subscription_plans pl on pl.id = p.plan_id`;
    if (!pay) throw new HttpError(500, 'SOLDEO_INTERNAL');

    // Rejeu de la même clé : on renvoie la session déjà ouverte, sans en créer une seconde.
    if (pay.status === 'processing' && pay.checkout_url) {
      return json({ reference: pay.internal_reference, checkout_url: pay.checkout_url, provider: providerName,
        simulated: providerName === 'mock' }, 200, cors);
    }
    if (pay.status !== 'pending') throw new HttpError(409, 'SOLDEO_PAYMENT_INVALID_TRANSITION');

    const origin = ctx.env.get('APP_ORIGIN') ?? 'http://localhost:5173';
    const fnBase = `${ctx.env.get('SUPABASE_URL') ?? ''}/functions/v1`;
    let checkout;
    try {
      checkout = await provider.createCheckout({
        reference: pay.internal_reference,
        amount: Number(pay.amount),
        currency: pay.currency,
        description: `Soldeo ${pay.plan_name}`,
        returnUrl: `${origin}/app/premium/retour?ref=${encodeURIComponent(pay.internal_reference)}`,
        notifyUrl: `${fnBase}/payments-webhook/${providerName}`,
      });
    } catch (err) {
      if (err instanceof ProviderUnavailableError) throw new HttpError(503, 'SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE');
      throw err;
    }
    await ctx.sql`select 1 from billing.mark_payment_processing(${pay.id}::uuid, ${checkout.providerTransactionId},
      ${checkout.checkoutUrl}, ${checkout.expiresAt})`;
    return json({ reference: pay.internal_reference, checkout_url: checkout.checkoutUrl, provider: providerName,
      simulated: checkout.simulated }, 200, cors);
  } catch (err) {
    return errorResponse(err, cors);
  }
}
