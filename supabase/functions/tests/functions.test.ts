// Tests des Edge Functions contre une vraie base PostgreSQL (migrations Soldeo appliquées).
// Lancer : npm run test:functions (recrée la base soldeo_fn).
import postgres from 'npm:postgres@3.4.7';
import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { assert, assertEquals, assertMatch, assertStringIncludes } from 'jsr:@std/assert@1';
import type { Env } from '../_shared/env.ts';
import { handler as createPayment } from '../payments-create/handler.ts';
import { handler as webhook } from '../payments-webhook/handler.ts';
import { handler as reconcile } from '../payments-reconcile/handler.ts';
import { handler as smsHook } from '../send-sms-hook/handler.ts';
import { handler as pushDispatch, type PushTarget } from '../push-dispatch/handler.ts';
import { handler as accountDelete } from '../account-delete/handler.ts';

const sql = postgres(Deno.env.get('SOLDEO_FN_DB_URL') ?? 'postgres://postgres@127.0.0.1:54329/soldeo_fn', {
  max: 4, onnotice: () => {},
});

function envOf(vars: Record<string, string>): Env {
  return { get: (n) => vars[n] };
}
const devEnv = envOf({ APP_ENV: 'development', CRON_SECRET: 'cron-secret-de-test-0123456789', APP_ORIGIN: 'https://app.test' });
const prodEnv = envOf({ APP_ENV: 'production', CRON_SECRET: 'x' });

// Authentification simulée : en production, supabaseUserVerifier() valide le jeton auprès de Supabase Auth.
const getUserId = async (req: Request) => {
  const id = req.headers.get('x-test-user');
  if (!id) throw Object.assign(new Error('SOLDEO_NOT_AUTHENTICATED'));
  return id;
};

let seq = 0;
async function newUser(first = 'Awa'): Promise<string> {
  seq++;
  const phone = `22507${String(Date.now() % 100000).padStart(5, '0')}${String(seq).padStart(3, '0')}`.slice(0, 13);
  const [r] = await sql`select tests.create_user(${phone}, ${first}) as id`;
  return r!.id as string;
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://fn.test/functions/v1/${path}`, {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...headers },
  });

const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: 'payments-create : validation, session fictive, rejeu idempotent', ...opts, fn: async () => {
  const u = await newUser();
  const ctx = { env: devEnv, sql, getUserId };
  assertEquals((await createPayment(post('payments-create', { plan_code: 'premium_monthly' }), ctx)).status, 401);
  const bad = await createPayment(post('payments-create', { plan_code: 'premium_monthly' }, { 'x-test-user': u }), ctx);
  assertEquals(bad.status, 400);
  const unknown = await createPayment(post('payments-create', { plan_code: 'gold', idempotency_key: 'k-unknown-plan-1' }, { 'x-test-user': u }), ctx);
  assertEquals((await unknown.json()).code, 'SOLDEO_PLAN_NOT_FOUND');

  const body = { plan_code: 'premium_monthly', idempotency_key: 'k-create-0001' };
  const r1 = await createPayment(post('payments-create', body, { 'x-test-user': u }), ctx);
  assertEquals(r1.status, 200);
  const s1 = await r1.json();
  assertEquals(s1.simulated, true);
  assertMatch(s1.reference, /^SLD[0-9A-F]{18}$/);
  assertStringIncludes(s1.checkout_url, 'https://app.test/app/premium/simulation?ref=');
  const r2 = await createPayment(post('payments-create', body, { 'x-test-user': u }), ctx);
  assertEquals((await r2.json()).reference, s1.reference);
  const rows = await sql`select status, amount, currency from billing.payments where user_id = ${u}`;
  assertEquals(rows.length, 1);
  assertEquals(rows[0]!.status, 'processing');
  assertEquals(Number(rows[0]!.amount), 1000);
}});

Deno.test({ name: 'payments-create : en production, pas de prestataire fictif ni par défaut', ...opts, fn: async () => {
  const u = await newUser();
  const req = () => post('payments-create', { plan_code: 'premium_monthly', idempotency_key: 'k-prod-0001' }, { 'x-test-user': u });
  assertEquals((await createPayment(req(), { env: prodEnv, sql, getUserId })).status, 503);
  const forced = envOf({ APP_ENV: 'production', PAYMENT_PROVIDER: 'mock' });
  const r = await createPayment(req(), { env: forced, sql, getUserId });
  assertEquals(r.status, 403);
  const cinet = envOf({ APP_ENV: 'production', PAYMENT_PROVIDER: 'cinetpay' });
  const c = await createPayment(req(), { env: cinet, sql, getUserId });
  assertEquals(c.status, 503, 'CinetPay en attente d’accès');
  assertEquals((await c.json()).code, 'SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE');
}});

async function startMock(u: string, key: string): Promise<string> {
  const r = await createPayment(post('payments-create', { plan_code: 'premium_monthly', idempotency_key: key }, { 'x-test-user': u }),
    { env: devEnv, sql, getUserId });
  return (await r.json()).reference;
}

Deno.test({ name: 'webhook fictif : succès → Premium, doublon sans effet, paiement d’autrui refusé', ...opts, fn: async () => {
  const u = await newUser();
  const other = await newUser('Koffi');
  const ref = await startMock(u, 'k-mock-success-1');
  const ctx = { env: devEnv, sql, getUserId };
  assertEquals((await webhook(post('payments-webhook/mock', { reference: ref, outcome: 'succeeded' }, { 'x-test-user': other }), ctx)).status, 404);
  const r = await webhook(post('payments-webhook/mock', { reference: ref, outcome: 'succeeded' }, { 'x-test-user': u }), ctx);
  assertEquals(r.status, 200);
  assertEquals((await r.json()).status, 'succeeded');
  const again = await webhook(post('payments-webhook/mock', { reference: ref, outcome: 'succeeded' }, { 'x-test-user': u }), ctx);
  assertEquals((await again.json()).status, 'duplicate');
  const subs = await sql`select status, expires_at from billing.subscriptions where user_id = ${u}`;
  assertEquals(subs.length, 1);
  assertEquals(subs[0]!.status, 'active');
  // Un échec arrivant après le succès ne revient pas en arrière.
  const late = await webhook(post('payments-webhook/mock', { reference: ref, outcome: 'failed' }, { 'x-test-user': u }), ctx);
  assertEquals((await late.json()).reason, 'transition_not_allowed');
  const [pay] = await sql`select status from billing.payments where internal_reference = ${ref}`;
  assertEquals(pay!.status, 'succeeded');
}});

Deno.test({ name: 'webhook fictif : montant différent → échec à vérifier, pas d’abonnement', ...opts, fn: async () => {
  const u = await newUser();
  const ref = await startMock(u, 'k-mock-mismatch');
  const r = await webhook(post('payments-webhook/mock', { reference: ref, outcome: 'mismatch' }, { 'x-test-user': u }),
    { env: devEnv, sql, getUserId });
  assertEquals((await r.json()).requires_review, true);
  const [pay] = await sql`select status, requires_review from billing.payments where internal_reference = ${ref}`;
  assertEquals(pay!.status, 'failed');
  assertEquals(pay!.requires_review, true);
  assertEquals((await sql`select 1 from billing.subscriptions where user_id = ${u}`).length, 0);
}});

Deno.test({ name: 'webhook : fictif refusé en production, prestataires réels en attente d’accès', ...opts, fn: async () => {
  const u = await newUser();
  assertEquals((await webhook(post('payments-webhook/mock', { reference: 'x', outcome: 'succeeded' }, { 'x-test-user': u }),
    { env: prodEnv, sql, getUserId })).status, 403);
  const c = await webhook(post('payments-webhook/cinetpay', 'cpm_trans_id=1'), { env: prodEnv, sql, getUserId });
  assertEquals(c.status, 503);
  assertEquals((await webhook(post('payments-webhook/inconnu', '{}'), { env: prodEnv, sql, getUserId })).status, 400);
}});

Deno.test({ name: 'payments-reconcile : secret obligatoire, paiements fictifs laissés en attente', ...opts, fn: async () => {
  const ctx = { env: devEnv, sql };
  assertEquals((await reconcile(post('payments-reconcile', {}), ctx)).status, 401);
  assertEquals((await reconcile(post('payments-reconcile', {}, { 'x-cron-secret': 'mauvais' }), ctx)).status, 401);
  const u = await newUser();
  const ref = await startMock(u, 'k-reconcile-01');
  await sql`update billing.payments set created_at = now() - interval '10 minutes' where internal_reference = ${ref}`;
  const r = await reconcile(post('payments-reconcile', {}, { 'x-cron-secret': 'cron-secret-de-test-0123456789' }), ctx);
  assertEquals(r.status, 200);
  const s = await r.json();
  assert(s.checked >= 1);
  assertEquals(s.errors, 0);
  const [pay] = await sql`select status, last_checked_at from billing.payments where internal_reference = ${ref}`;
  assertEquals(pay!.status, 'processing');
  assert(pay!.last_checked_at);
}});

const HOOK_SECRET = 'v1,whsec_' + btoa('secret-de-test-pour-le-hook-sms-0123');
function signedSms(payload: unknown, secret = HOOK_SECRET): Request {
  const body = JSON.stringify(payload);
  const id = `msg_${crypto.randomUUID()}`;
  const ts = new Date();
  const sig = new Webhook(secret.replace(/^v1,whsec_/, '')).sign(id, ts, body);
  return new Request('https://fn.test/functions/v1/send-sms-hook', { method: 'POST', body, headers: {
    'content-type': 'application/json', 'webhook-id': id, 'webhook-timestamp': String(Math.floor(ts.getTime() / 1000)), 'webhook-signature': sig,
  } });
}

Deno.test({ name: 'send-sms-hook : signature, +225 seulement, code jamais journalisé', ...opts, fn: async () => {
  const env = envOf({ APP_ENV: 'development', SEND_SMS_HOOK_SECRET: HOOK_SECRET });
  const sent: { phone: string; text: string }[] = [];
  const sender = { name: 'test', send: async (phone: string, text: string) => { sent.push({ phone, text }); } };
  const logs: string[] = [];
  const orig = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = (...a: unknown[]) => { logs.push(a.join(' ')); };
  try {
    const ok = await smsHook(signedSms({ user: { phone: '2250701020304' }, sms: { otp: '482913' } }), { env, sender });
    assertEquals(ok.status, 200);
    assertEquals(sent[0]?.phone, '+2250701020304');
    assertStringIncludes(sent[0]!.text, '482913');
    const foreign = await smsHook(signedSms({ user: { phone: '33612345678' }, sms: { otp: '111111' } }), { env, sender });
    assertEquals(foreign.status, 400);
    const forged = await smsHook(signedSms({ user: { phone: '2250701020304' }, sms: { otp: '222222' } },
      'v1,whsec_' + btoa('un-autre-secret-0123456789')), { env, sender });
    assertEquals(forged.status, 401);
    const none = await smsHook(signedSms({ user: { phone: '2250701020304' }, sms: { otp: '333333' } }), { env, sender: null });
    assertEquals(none.status, 503);
    assertEquals((await none.json()).error.http_code, 503);
  } finally {
    Object.assign(console, orig);
  }
  assertEquals(sent.length, 1);
  for (const l of logs) {
    for (const code of ['482913', '111111', '222222', '333333']) assert(!l.includes(code), `code présent dans le journal : ${l}`);
    assert(!l.includes('0701020304'), 'numéro complet journalisé');
  }
}});

Deno.test({ name: 'push-dispatch : envoi unique, abonnements expirés supprimés', ...opts, fn: async () => {
  const u = await newUser();
  await sql`update public.notification_preferences set web_push = true where user_id = ${u}`;
  await sql`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
    (${u}, 'https://push.test/ok', 'p', 'a'), (${u}, 'https://push.test/gone', 'p', 'a')`;
  await sql`insert into public.notifications (user_id, type, title, body, entity_type, entity_id, dedupe_key)
    values (${u}, 'debt.due_soon', 'Échéance demain', 'Koffi vous doit 5 000 FCFA', 'debt', gen_random_uuid(), ${'t-' + u})`;
  const calls: { t: PushTarget; payload: string }[] = [];
  const send = async (t: PushTarget, payload: string) => { calls.push({ t, payload }); return t.endpoint.endsWith('gone') ? 410 : 201; };
  const ctx = { env: devEnv, sql, send };
  assertEquals((await pushDispatch(post('push-dispatch', {}), ctx)).status, 401);
  const r = await pushDispatch(post('push-dispatch', {}, { 'x-cron-secret': 'cron-secret-de-test-0123456789' }), ctx);
  const s = await r.json();
  assertEquals([s.sent, s.expired], [1, 1]);
  const mine = calls.filter((c) => c.t.endpoint.startsWith('https://push.test/'));
  assertEquals(mine.length, 2);
  const payload = JSON.parse(mine[0]!.payload);
  assertMatch(payload.url, /^\/app\/dettes\//);
  assertEquals((await sql`select endpoint from public.push_subscriptions where user_id = ${u}`).map((x) => x.endpoint), ['https://push.test/ok']);
  calls.length = 0;
  await pushDispatch(post('push-dispatch', {}, { 'x-cron-secret': 'cron-secret-de-test-0123456789' }), ctx);
  assertEquals(calls.filter((c) => c.t.endpoint.startsWith('https://push.test/')).length, 0, 'pas de second envoi');
}});

Deno.test({ name: 'account-delete : confirmation exigée, données privées effacées, compte Auth supprimé', ...opts, fn: async () => {
  const u = await newUser();
  await sql.begin(async (tx) => {
    await tx`select tests.as_user(${u})`;
    await tx`select public.create_debt(p_direction => 'lent', p_amount => 5000, p_currency => 'XOF',
      p_occurred_on => current_date, p_idempotency_key => 'k-del-debt-0001', p_new_contact_name => 'Koffi')`;
  });
  const deleted: string[] = [];
  const ctx = { env: devEnv, sql, getUserId, deleteAuthUser: async (id: string) => {
    deleted.push(id);
    await sql`delete from auth.users where id = ${id}`;
  } };
  assertEquals((await accountDelete(post('account-delete', {}, { 'x-test-user': u }), ctx)).status, 400);
  const r = await accountDelete(post('account-delete', { confirm: 'SUPPRIMER' }, { 'x-test-user': u }), ctx);
  assertEquals(r.status, 200, await r.clone().text());
  assertEquals((await r.json()).deleted_debts, 1);
  assertEquals(deleted, [u]);
  assertEquals((await sql`select 1 from public.debts where owner_id = ${u}`).length, 0);
  assertEquals((await sql`select 1 from public.profiles where id = ${u}`).length, 0);
}});

Deno.test({ name: 'fermeture', ...opts, fn: async () => { await sql.end(); } });
