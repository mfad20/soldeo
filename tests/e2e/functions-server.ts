// Sert les Edge Functions pour le banc de test, avec une vérification de jeton HS256 locale
// (en production : supabaseUserVerifier, qui interroge Supabase Auth).
import postgres from 'npm:postgres@3.4.7';
import { HttpError } from '../../supabase/functions/_shared/env.ts';
import { handler as create } from '../../supabase/functions/payments-create/handler.ts';
import { handler as webhook } from '../../supabase/functions/payments-webhook/handler.ts';
import { handler as accountDelete } from '../../supabase/functions/account-delete/handler.ts';

const vars: Record<string, string> = {
  APP_ENV: 'development', APP_ORIGIN: Deno.env.get('APP_ORIGIN') ?? 'http://localhost:4300', PAYMENT_PROVIDER: 'mock',
};
const env = { get: (n: string) => vars[n] };
const sql = postgres(Deno.env.get('SOLDEO_FN_DB_URL')!, { max: 4, onnotice: () => {} });
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(Deno.env.get('JWT_SECRET')!),
  { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);

async function getUserId(req: Request): Promise<string> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const [h, p, s] = token.split('.');
  const b64 = (x: string) => Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((x.length + 3) % 4)), (c) => c.charCodeAt(0));
  if (!h || !p || !s || !(await crypto.subtle.verify('HMAC', key, b64(s), new TextEncoder().encode(`${h}.${p}`)))) {
    throw new HttpError(401, 'SOLDEO_NOT_AUTHENTICATED');
  }
  const claims = JSON.parse(new TextDecoder().decode(b64(p)));
  if (claims.role !== 'authenticated') throw new HttpError(401, 'SOLDEO_NOT_AUTHENTICATED');
  return claims.sub;
}

Deno.serve({ port: Number(Deno.env.get('FUNCS_PORT') ?? 4310) }, async (req) => {
  const name = new URL(req.url).pathname.replace('/functions/v1/', '').split('/')[0];
  const ctx = { env, sql, getUserId };
  if (name === 'payments-create') return create(req, ctx);
  if (name === 'payments-webhook') return webhook(req, ctx);
  if (name === 'account-delete') return accountDelete(req, { ...ctx, deleteAuthUser: async (id) => { await sql`delete from auth.users where id = ${id}`; } });
  return new Response('not found', { status: 404 });
});
