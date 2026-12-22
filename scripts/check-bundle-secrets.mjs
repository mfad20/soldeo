#!/usr/bin/env node
// Vérifie qu'aucun secret serveur n'a fuité dans le bundle publié (dist/).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST = process.argv[2] ?? 'dist';
const PATTERNS = [
  [/service_role/i, 'mention de la clé service_role'],
  [/sb_secret_[A-Za-z0-9_-]{8,}/, 'clé secrète Supabase (sb_secret_…)'],
  [/eyJhbGciOi[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS/, 'JWT service_role'],
  [/SUPABASE_DB_URL|postgres(ql)?:\/\/[^"'\s]+@/i, 'chaîne de connexion PostgreSQL'],
  [/CINETPAY_(API_KEY|SECRET_KEY)|WAVE_(API_KEY|WEBHOOK_SECRET)|ORANGE_MONEY_(CLIENT_SECRET|MERCHANT_KEY)/, 'nom de secret de paiement'],
  [/GENIUSPAY_(API_SECRET|WEBHOOK_SECRET)|\bsk_(live|sandbox)_[A-Za-z0-9]{6,}|\bwhsec_[A-Za-z0-9+/=]{8,}/, 'secret GeniusPay'],
  [/VAPID_PRIVATE_KEY|SMS_API_KEY|CRON_SECRET|SEND_SMS_HOOK_SECRET/, 'nom de secret serveur'],
  [/-----BEGIN (RSA |EC )?PRIVATE KEY-----/, 'clé privée'],
];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(js|mjs|css|html|json|webmanifest|txt|map)$/.test(name)) yield p;
  }
}

let found = 0;
try { statSync(DIST); } catch { console.error(`Dossier ${DIST} absent : lancez npm run build.`); process.exit(2); }
for (const file of walk(DIST)) {
  const text = readFileSync(file, 'utf8');
  for (const [re, label] of PATTERNS) {
    if (re.test(text)) { console.error(`✗ ${file} : ${label}`); found++; }
  }
}
if (found) { console.error(`${found} fuite(s) potentielle(s).`); process.exit(1); }
console.log('✓ Aucun secret serveur détecté dans le bundle.');
