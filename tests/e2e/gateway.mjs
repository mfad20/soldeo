// Passerelle de test locale imitant l'API Supabase pour les tests de bout en bout :
//   /rest/v1/*      → PostgREST (vraie API, vraie RLS)
//   /auth/v1/*      → Auth minimal (lecture du jeton ; pas d'envoi de SMS)
//   /functions/v1/* → serveur Deno des Edge Functions (tests/e2e/functions-server.ts)
//   le reste        → l'application construite (dist/), avec repli SPA sur index.html
import { createServer, request } from 'node:http';
import { decode } from './jwt.mjs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const PORT = Number(process.env.GATEWAY_PORT ?? 4300);
const PGRST = Number(process.env.PGRST_PORT ?? 3001);
const FUNCS = Number(process.env.FUNCS_PORT ?? 4310);
const DIST = process.env.DIST ?? 'dist';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, prefer, accept-profile, content-profile, range, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'content-range, x-supabase-api-version',
};

function proxy(req, res, port, path) {
  const up = request({ host: '127.0.0.1', port, path, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${port}` } }, (r) => {
    res.writeHead(r.statusCode ?? 502, { ...r.headers, ...cors });
    r.pipe(res);
  });
  up.on('error', () => { res.writeHead(502, cors); res.end(); });
  req.pipe(up);
}

async function auth(req, res, path) {
  const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(body)); };
  const claims = decode((req.headers.authorization ?? '').replace(/^Bearer /, ''));
  if (path.startsWith('/user')) {
    if (!claims) return json(401, { msg: 'invalid JWT', code: 401 });
    return json(200, { id: claims.sub, aud: 'authenticated', role: 'authenticated', phone: claims.phone, app_metadata: {}, user_metadata: {} });
  }
  if (path.startsWith('/logout')) { res.writeHead(204, cors); return res.end(); }
  if (path.startsWith('/otp')) return json(400, { msg: 'Pas d’envoi de SMS dans le banc de test', code: 400 });
  return json(404, { msg: 'non simulé' });
}

async function serveStatic(res, urlPath) {
  let file = normalize(join(DIST, decodeURIComponent(urlPath)));
  if (!file.startsWith(normalize(DIST))) { res.writeHead(403); return res.end(); }
  try { if ((await stat(file)).isDirectory()) file = join(file, 'index.html'); } catch { file = join(DIST, 'index.html'); }
  const body = await readFile(file);
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(body);
}

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (url.pathname.startsWith('/rest/v1/')) return proxy(req, res, PGRST, req.url.replace('/rest/v1', ''));
  if (url.pathname.startsWith('/functions/v1/')) return proxy(req, res, FUNCS, req.url);
  if (url.pathname.startsWith('/auth/v1/')) return auth(req, res, url.pathname.replace('/auth/v1', ''));
  return serveStatic(res, url.pathname);
}).listen(PORT, () => console.log(`passerelle prête sur ${PORT}`));
