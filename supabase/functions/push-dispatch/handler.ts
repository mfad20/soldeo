import { type Env, HttpError } from '../_shared/env.ts';
import { errorResponse, json, requireCronSecret } from '../_shared/http.ts';
import type { Sql } from '../_shared/db.ts';

export interface PushTarget { endpoint: string; p256dh: string; auth: string }
/** Renvoie le code HTTP du service push (201 attendu ; 404/410 = abonnement expiré). */
export type PushSender = (target: PushTarget, payload: string) => Promise<number>;

export interface Ctx { env: Env; sql: Sql; send: PushSender }

function urlFor(entityType: string | null, entityId: string | null): string {
  if (entityType === 'debt' && entityId) return `/app/dettes/${entityId}`;
  if (entityType === 'group' && entityId) return `/app/groupes/${entityId}`;
  return '/app/notifications';
}

/** pg_cron toutes les 5 minutes : envoie les notifications récentes aux appareils abonnés. */
export async function handler(req: Request, ctx: Ctx): Promise<Response> {
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'SOLDEO_METHOD_NOT_ALLOWED');
    requireCronSecret(ctx.env, req);
    const summary = { notifications: 0, sent: 0, expired: 0, failed: 0 };
    // Verrou par ligne : deux exécutions simultanées n'envoient pas deux fois la même notification.
    await ctx.sql.begin(async (tx) => {
      const rows = await tx`
        select n.id, n.user_id, n.title, n.body, n.entity_type, n.entity_id
          from public.notifications n
          join public.notification_preferences pr on pr.user_id = n.user_id
         where n.pushed_at is null and n.read_at is null and n.created_at > now() - interval '24 hours' and pr.web_push
         order by n.created_at limit 200
         for update of n skip locked`;
      for (const n of rows) {
        summary.notifications++;
        const subs = await tx`select endpoint, p256dh, auth from public.push_subscriptions where user_id = ${n.user_id}`;
        const payload = JSON.stringify({ title: n.title, body: n.body, url: urlFor(n.entity_type, n.entity_id), tag: n.id });
        for (const s of subs) {
          try {
            const status = await ctx.send({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, payload);
            if (status === 404 || status === 410) {
              summary.expired++;
              await tx`delete from public.push_subscriptions where endpoint = ${s.endpoint}`;
            } else if (status >= 200 && status < 300) summary.sent++;
            else summary.failed++;
          } catch {
            summary.failed++;
          }
        }
        await tx`update public.notifications set pushed_at = now() where id = ${n.id}`;
      }
    });
    return json(summary);
  } catch (err) {
    return errorResponse(err);
  }
}
