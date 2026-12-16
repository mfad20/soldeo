import { appEnv, type Env, HttpError } from './env.ts';

export function corsHeaders(env: Env, req: Request): Record<string, string> {
  const allowed = (env.get('APP_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get('origin') ?? '';
  const allow = allowed.includes(origin) ? origin : (appEnv(env) !== 'production' && !allowed.length ? origin : '');
  return {
    ...(allow ? { 'Access-Control-Allow-Origin': allow, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

/** Erreur SQL Soldeo (RAISE … 'SOLDEO_…') → réponse HTTP 4xx stable ; le reste → 500 sans détail. */
export function errorResponse(err: unknown, headers: Record<string, string> = {}): Response {
  if (err instanceof HttpError) return json({ code: err.code, message: err.code }, err.status, headers);
  const msg = (err as { message?: string })?.message ?? '';
  if (/^SOLDEO_[A-Z_]+$/.test(msg)) {
    const status = /NOT_AUTHENTICATED/.test(msg) ? 401 : /FORBIDDEN/.test(msg) ? 403 : /NOT_FOUND/.test(msg) ? 404 : 409;
    return json({ code: msg, message: msg }, status, headers);
  }
  // Journal sans données personnelles ni secrets : seulement le type d'erreur.
  console.error('Erreur interne', (err as Error)?.name ?? 'inconnue');
  return json({ code: 'SOLDEO_INTERNAL', message: 'SOLDEO_INTERNAL' }, 500, headers);
}

export async function readJson<T>(req: Request, maxBytes = 16_384): Promise<T> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, 'SOLDEO_PAYLOAD_TOO_LARGE');
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, 'SOLDEO_INVALID_JSON');
  }
}

/** Comparaison en temps constant (secrets partagés : cron, webhooks). */
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function requireCronSecret(env: Env, req: Request) {
  const expected = env.get('CRON_SECRET');
  const got = req.headers.get('x-cron-secret') ?? '';
  if (!expected || !safeEqual(got, expected)) throw new HttpError(401, 'SOLDEO_NOT_AUTHENTICATED');
}

export async function sha256(data: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data)));
}
