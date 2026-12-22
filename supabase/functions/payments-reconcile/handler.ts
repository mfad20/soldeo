import { type Env, HttpError } from '../_shared/env.ts';
import { errorResponse, json, requireCronSecret } from '../_shared/http.ts';
import type { Sql } from '../_shared/db.ts';
import { getProvider } from '../_shared/payments/registry.ts';
import { ProviderUnavailableError } from '../_shared/payments/provider.ts';

export interface Ctx { env: Env; sql: Sql; fetch?: typeof fetch }

/** Appelée par pg_cron (en-tête x-cron-secret) : relit les paiements « en cours » chez le prestataire. */
export async function handler(req: Request, ctx: Ctx): Promise<Response> {
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'SOLDEO_METHOD_NOT_ALLOWED');
    requireCronSecret(ctx.env, req);
    const rows = await ctx.sql`select id, provider, internal_reference, provider_transaction_id
                                 from billing.payments_to_reconcile(100)`;
    const summary = { checked: 0, updated: 0, unavailable: 0, errors: 0 };
    for (const p of rows) {
      summary.checked++;
      try {
        const provider = getProvider(ctx.env, p.provider, ctx.fetch);
        const v = await provider.verifyPayment(p.internal_reference, p.provider_transaction_id);
        if (!v) { await ctx.sql`update billing.payments set last_checked_at = now() where id = ${p.id}`; continue; }
        const [r] = await ctx.sql`select billing.apply_payment_result(${p.id}::uuid, ${v.status}::billing.payment_status,
          ${v.amount}, ${v.currency}, ${v.providerTransactionId}) as r`;
        if ((r!.r as { changed: boolean }).changed) summary.updated++;
      } catch (err) {
        if (err instanceof ProviderUnavailableError || err instanceof HttpError) summary.unavailable++;
        else summary.errors++;
        await ctx.sql`update billing.payments set last_checked_at = now() where id = ${p.id}`;
      }
    }
    return json(summary);
  } catch (err) {
    return errorResponse(err);
  }
}
