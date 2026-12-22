// Adaptateur GeniusPay : contrat de https://geniuspay.ci/docs/api, avec un faux serveur GeniusPay
// (aucun appel réseau) et, pour le parcours complet, la vraie base PostgreSQL.
import postgres from 'npm:postgres@3.4.7';
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'jsr:@std/assert@1';
import type { Env } from '../_shared/env.ts';
import { GENIUSPAY_BASE_URL, geniusPayProvider, geniusPaySignature } from '../_shared/payments/geniuspay.ts';
import { ProviderUnavailableError } from '../_shared/payments/provider.ts';
import { handler as createPayment } from '../payments-create/handler.ts';
import { handler as webhook } from '../payments-webhook/handler.ts';
import { handler as reconcile } from '../payments-reconcile/handler.ts';

const opts = { sanitizeOps: false, sanitizeResources: false };
const KEYS = { apiKey: 'pk_sandbox_test_public', apiSecret: 'sk_sandbox_test_secret', webhookSecret: 'whsec_test_0123456789' };
const NOW = 1_766_400_000_000; // horloge figée pour la fenêtre anti-rejeu

// Références GeniusPay uniques sur toute la suite, comme chez le vrai prestataire
// (la base refuse deux fois la même : contrainte unique prestataire + référence).
let seq = 0;

/** Faux GeniusPay : mémorise les requêtes et répond au format de la documentation. */
function fakeGeniusPay() {
  const requests: { method: string; url: string; headers: Headers; body: unknown }[] = [];
  const payments = new Map<string, Record<string, unknown>>();
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ method: init?.method ?? 'GET', url, headers: new Headers(init?.headers), body });
    const h = new Headers(init?.headers);
    if (!h.get('X-API-Key') || !h.get('X-API-Secret')) return reply(401, { success: false, error: { code: 'MISSING_API_KEY', message: 'x' } });
    if (init?.method === 'POST' && url === `${GENIUSPAY_BASE_URL}/payments`) {
      const reference = `MTX-${String(++seq).padStart(10, '0')}`;
      const p = { id: seq, reference, amount: body.amount, currency: body.currency ?? 'XOF', status: 'pending',
        checkout_url: `https://geniuspay.ci/checkout/${reference}`, payment_url: `https://geniuspay.ci/checkout/${reference}`,
        metadata: body.metadata ?? {}, environment: 'sandbox', expires_at: '2026-12-23T14:00:00.000000Z' };
      payments.set(reference, p);
      return reply(201, { success: true, data: p });
    }
    const m = url.match(/\/payments\/([^/?]+)$/);
    if ((init?.method ?? 'GET') === 'GET' && m) {
      const p = payments.get(decodeURIComponent(m[1]!));
      return p ? reply(200, { success: true, data: p }) : reply(404, { success: false, error: { code: 'TRANSACTION_NOT_FOUND', message: 'x' } });
    }
    return reply(404, { success: false, error: { code: 'NOT_FOUND', message: 'x' } });
  };
  return { fetch: fetchImpl, requests, payments };
}

async function signedWebhook(payload: unknown, opt: { secret?: string; ts?: number; env?: string; tamper?: boolean } = {}) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor((opt.ts ?? NOW) / 1000));
  const sig = await geniusPaySignature(opt.secret ?? KEYS.webhookSecret, ts, body);
  return new Request('https://fn.test/functions/v1/payments-webhook/geniuspay', {
    method: 'POST', body: opt.tamper ? body.replace('completed', 'complete!') : body,
    headers: { 'content-type': 'application/json', 'x-webhook-signature': sig, 'x-webhook-timestamp': ts,
      'x-webhook-event': (payload as { event: string }).event, 'x-webhook-environment': opt.env ?? 'sandbox',
      'user-agent': 'GeniusPay-Webhook/1.0' },
  });
}

// ------------------------------------------------------------------ adaptateur seul

Deno.test({ name: 'GeniusPay : une clé live hors production est refusée (et l’inverse)', ...opts, fn: () => {
  let threw = false;
  try { geniusPayProvider({ ...KEYS, apiSecret: 'sk_live_x', environment: 'sandbox' }); } catch (e) { threw = e instanceof ProviderUnavailableError; }
  assert(threw);
  threw = false;
  try { geniusPayProvider({ ...KEYS, environment: 'live' }); } catch (e) { threw = e instanceof ProviderUnavailableError; }
  assert(threw);
}});

Deno.test({ name: 'GeniusPay : création — en-têtes, page de checkout, référence Soldeo en metadata', ...opts, fn: async () => {
  const gp = fakeGeniusPay();
  const p = geniusPayProvider({ ...KEYS, environment: 'sandbox', fetch: gp.fetch });
  const r = await p.createCheckout({ reference: 'SLDABC', amount: 1000, currency: 'XOF', description: 'Soldeo Premium mensuel',
    returnUrl: 'https://app.test/app/premium/retour?ref=SLDABC', notifyUrl: 'https://x/functions/v1/payments-webhook/geniuspay' });
  const req = gp.requests[0]!;
  assertEquals([req.method, req.url], ['POST', 'https://geniuspay.ci/api/v1/merchant/payments']);
  assertEquals(req.headers.get('X-API-Key'), KEYS.apiKey);
  assertEquals(req.headers.get('X-API-Secret'), KEYS.apiSecret);
  assertEquals(req.body, { amount: 1000, currency: 'XOF', description: 'Soldeo Premium mensuel',
    success_url: 'https://app.test/app/premium/retour?ref=SLDABC', error_url: 'https://app.test/app/premium/retour?ref=SLDABC',
    metadata: { soldeo_reference: 'SLDABC' } });
  assert(!('payment_method' in (req.body as object)), 'sans payment_method : le client choisit sur la page GeniusPay');
  assertEquals(r.checkoutUrl, `https://geniuspay.ci/checkout/${r.providerTransactionId}`);
  assert(/^MTX-\d{10}$/.test(r.providerTransactionId ?? ''));
  assertEquals(r.simulated, false);
}});

Deno.test({ name: 'GeniusPay : une erreur de l’API ne divulgue pas les clés', ...opts, fn: async () => {
  const p = geniusPayProvider({ ...KEYS, environment: 'sandbox', fetch: async () =>
    new Response(JSON.stringify({ success: false, error: { code: 'VALIDATION_ERROR', message: 'amount' } }), { status: 422 }) });
  const err = await assertRejects(() => p.createCheckout({ reference: 'S', amount: 100, currency: 'XOF', description: 'd', returnUrl: 'u', notifyUrl: 'n' }),
    ProviderUnavailableError);
  assertStringIncludes(err.message, 'VALIDATION_ERROR');
  assert(!err.message.includes('sk_sandbox'));
}});

Deno.test({ name: 'GeniusPay : signature du webhook (HMAC-SHA256 de « timestamp.payload »), rejeu, environnement', ...opts, fn: async () => {
  const p = geniusPayProvider({ ...KEYS, environment: 'sandbox', now: () => NOW });
  const payload = { id: 'evt-1', event: 'payment.success', data: { reference: 'MTX-1', status: 'completed', metadata: { soldeo_reference: 'SLDX' } } };
  const parse = async (req: Request) => p.parseWebhook(await req.text(), req.headers);
  const ok = await parse(await signedWebhook(payload));
  assertEquals(ok, { signatureValid: true, eventId: 'evt-1', eventType: 'payment.success', reference: 'SLDX' });
  assertEquals((await parse(await signedWebhook(payload, { secret: 'whsec_autre' }))).signatureValid, false, 'mauvais secret');
  assertEquals((await parse(await signedWebhook(payload, { tamper: true }))).signatureValid, false, 'corps modifié');
  assertEquals((await parse(await signedWebhook(payload, { ts: NOW - 301_000 }))).signatureValid, false, 'plus de 5 minutes');
  assertEquals((await parse(await signedWebhook(payload, { env: 'live' }))).signatureValid, false, 'webhook live en sandbox');
}});

Deno.test({ name: 'GeniusPay : relecture du statut — correspondances et transaction étrangère', ...opts, fn: async () => {
  const gp = fakeGeniusPay();
  const p = geniusPayProvider({ ...KEYS, environment: 'sandbox', fetch: gp.fetch });
  const c = await p.createCheckout({ reference: 'SLD1', amount: 1000, currency: 'XOF', description: 'd', returnUrl: 'u', notifyUrl: 'n' });
  const tx = c.providerTransactionId!;
  assertEquals(await p.verifyPayment('SLD1', tx), null, 'pending : rien à appliquer');
  for (const [gpStatus, ours] of [['processing', 'processing'], ['completed', 'succeeded'], ['failed', 'failed'], ['cancelled', 'cancelled'],
    ['expired', 'expired'], ['refunded', 'refunded']]) {
    gp.payments.get(tx)!.status = gpStatus;
    assertEquals((await p.verifyPayment('SLD1', tx))?.status, ours);
  }
  gp.payments.get(tx)!.status = 'completed';
  gp.payments.get(tx)!.amount = '1000.00';
  assertEquals((await p.verifyPayment('SLD1', tx))?.amount, 1000);
  assertEquals((await p.verifyPayment('SLD-AUTRE', tx))?.amount, -1, 'metadata d’un autre paiement → écart forcé');
  assertEquals(await p.verifyPayment('SLD1', 'MTX-INCONNU'), null);
  assertEquals(gp.requests.at(-1)!.url, 'https://geniuspay.ci/api/v1/merchant/payments/MTX-INCONNU');
}});

// ------------------------------------------------------- parcours complet, vraie base

const sql = postgres(Deno.env.get('SOLDEO_FN_DB_URL') ?? 'postgres://postgres@127.0.0.1:54329/soldeo_fn', { max: 4, onnotice: () => {} });
const envOf = (v: Record<string, string>): Env => ({ get: (n) => v[n] });
const gpEnv = envOf({ APP_ENV: 'staging', PAYMENT_PROVIDER: 'geniuspay', APP_ORIGIN: 'https://app.test', CRON_SECRET: 'cron-secret-geniuspay-test-0123',
  GENIUSPAY_API_KEY: KEYS.apiKey, GENIUSPAY_API_SECRET: KEYS.apiSecret, GENIUSPAY_WEBHOOK_SECRET: KEYS.webhookSecret });
const getUserId = async (req: Request) => req.headers.get('x-test-user') ?? (() => { throw new Error('SOLDEO_NOT_AUTHENTICATED'); })();
let seqUser = 0;
async function newUser(): Promise<string> {
  seqUser++;
  const [r] = await sql`select tests.create_user(${`22505${String(Date.now() % 100000).padStart(5, '0')}${String(seqUser).padStart(3, '0')}`}, 'Awa') as id`;
  return r!.id as string;
}
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://fn.test/functions/v1/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });

async function start(gp: ReturnType<typeof fakeGeniusPay>, key: string) {
  const u = await newUser();
  const r = await createPayment(post('payments-create', { plan_code: 'premium_monthly', idempotency_key: key }, { 'x-test-user': u }),
    { env: gpEnv, sql, getUserId, fetch: gp.fetch });
  assertEquals(r.status, 200, await r.clone().text());
  const s = await r.json();
  const [pay] = await sql`select id, provider_transaction_id as tx, status from billing.payments where internal_reference = ${s.reference}`;
  return { u, s, tx: pay!.tx as string, payId: pay!.id as string };
}
const event = (tx: string, ref: string, status = 'completed', id = crypto.randomUUID()) => ({
  id, event: status === 'completed' ? 'payment.success' : 'payment.failed', timestamp: Math.floor(Date.now() / 1000),
  data: { object: 'transaction', reference: tx, amount: 1000, currency: 'XOF', status, metadata: { soldeo_reference: ref } }, environment: 'sandbox' });
const sendWebhook = async (gp: ReturnType<typeof fakeGeniusPay>, req: Request) => (await webhook(req, { env: gpEnv, sql, getUserId, fetch: gp.fetch })).json();
const nowSigned = (payload: unknown, o: Parameters<typeof signedWebhook>[1] = {}) => signedWebhook(payload, { ts: Date.now(), ...o });

Deno.test({ name: 'parcours GeniusPay : création → webhook signé → relecture → Premium activé ; doublon ignoré', ...opts, fn: async () => {
  const gp = fakeGeniusPay();
  const { u, s, tx } = await start(gp, 'k-gp-success-01');
  assertEquals(s.provider, 'geniuspay');
  assertEquals(s.simulated, false);
  assertEquals(s.checkout_url, `https://geniuspay.ci/checkout/${tx}`);
  assertEquals((gp.requests[0]!.body as { amount: number }).amount, 1000, 'montant lu en base');
  gp.payments.get(tx)!.status = 'completed';
  const ev = event(tx, s.reference);
  assertEquals((await sendWebhook(gp, await nowSigned(ev))).status, 'received');
  assertEquals((await sql`select status from billing.subscriptions where user_id = ${u}`)[0]?.status, 'active');
  assertEquals((await sendWebhook(gp, await nowSigned(ev))).status, 'duplicate');
  assertEquals((await sql`select count(*)::int as n from billing.subscriptions where user_id = ${u}`)[0]!.n, 1);
}});

Deno.test({ name: 'parcours GeniusPay : webhook falsifié ignoré ; « succès » non confirmé par l’API sans effet', ...opts, fn: async () => {
  const gp = fakeGeniusPay();
  const { u, s, tx, payId } = await start(gp, 'k-gp-forged-001');
  assertEquals((await sendWebhook(gp, await nowSigned(event(tx, s.reference), { secret: 'whsec_pirate' }))).status, 'ignored');
  // Signature valide, mais GeniusPay dit encore « pending » : on croit l'API, pas le webhook.
  assertEquals((await sendWebhook(gp, await nowSigned(event(tx, s.reference)))).status, 'received');
  assertEquals((await sql`select status from billing.payments where id = ${payId}`)[0]!.status, 'processing');
  assertEquals((await sql`select 1 from billing.subscriptions where user_id = ${u}`).length, 0);
}});

Deno.test({ name: 'parcours GeniusPay : montant différent chez GeniusPay → échoué, à vérifier', ...opts, fn: async () => {
  const gp = fakeGeniusPay();
  const { u, s, tx, payId } = await start(gp, 'k-gp-mismatch-1');
  Object.assign(gp.payments.get(tx)!, { status: 'completed', amount: 500 });
  await sendWebhook(gp, await nowSigned(event(tx, s.reference)));
  const [pay] = await sql`select status, requires_review from billing.payments where id = ${payId}`;
  assertEquals([pay!.status, pay!.requires_review], ['failed', true]);
  assertEquals((await sql`select 1 from billing.subscriptions where user_id = ${u}`).length, 0);
}});

Deno.test({ name: 'parcours GeniusPay : webhook perdu → la réconciliation active le Premium', ...opts, fn: async () => {
  const gp = fakeGeniusPay();
  const { u, tx, payId } = await start(gp, 'k-gp-reconcile1');
  gp.payments.get(tx)!.status = 'completed';
  await sql`update billing.payments set created_at = now() - interval '10 minutes' where id = ${payId}`;
  const r = await reconcile(post('payments-reconcile', {}, { 'x-cron-secret': 'cron-secret-geniuspay-test-0123' }), { env: gpEnv, sql, fetch: gp.fetch });
  const s = await r.json();
  assert(s.updated >= 1, JSON.stringify(s));
  assertEquals((await sql`select status from billing.subscriptions where user_id = ${u}`)[0]?.status, 'active');
}});

Deno.test({ name: 'GeniusPay en production : clé sandbox refusée, secrets absents refusés', ...opts, fn: async () => {
  const u = await newUser();
  const req = () => post('payments-create', { plan_code: 'premium_monthly', idempotency_key: 'k-gp-prod-0001' }, { 'x-test-user': u });
  const prod = envOf({ APP_ENV: 'production', PAYMENT_PROVIDER: 'geniuspay', GENIUSPAY_API_KEY: KEYS.apiKey,
    GENIUSPAY_API_SECRET: KEYS.apiSecret, GENIUSPAY_WEBHOOK_SECRET: KEYS.webhookSecret });
  const r = await createPayment(req(), { env: prod, sql, getUserId, fetch: fakeGeniusPay().fetch });
  assertEquals([r.status, (await r.json()).code], [503, 'SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE']);
  const none = await createPayment(req(), { env: envOf({ APP_ENV: 'production', PAYMENT_PROVIDER: 'geniuspay' }), sql, getUserId });
  assertEquals(none.status, 503);
}});

Deno.test({ name: 'fermeture', ...opts, fn: async () => { await sql.end(); } });
