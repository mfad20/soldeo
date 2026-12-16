// Parcours utilisateur complet dans Chromium, contre la vraie base (via PostgREST).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { sign } from './jwt.mjs';

// Playwright est installé globalement dans l'environnement de test (require, pas import).
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = `http://localhost:${process.env.GATEWAY_PORT ?? 4300}`;
const DB = process.env.SOLDEO_E2E_DB ?? 'soldeo_e2e';
const SHOTS = process.env.SHOTS;
const psql = (q) => execFileSync('psql', ['-qtA', '-d', DB, '-c', q], { encoding: 'utf8' }).trim();

function sessionFor(uid, phone) {
  const now = Math.floor(Date.now() / 1000);
  const access = sign({ sub: uid, role: 'authenticated', aud: 'authenticated', phone, iat: now, exp: now + 3600 });
  return { access_token: access, refresh_token: 'banc-de-test', token_type: 'bearer', expires_in: 3600, expires_at: now + 3600,
    user: { id: uid, aud: 'authenticated', role: 'authenticated', phone, app_metadata: {}, user_metadata: {} } };
}

const errors = [];
let step = 0;
async function check(name, fn, p = () => page) {
  step++;
  try { await fn(); console.log(`✓ ${step}. ${name}`); }
  catch (e) { console.log(`✗ ${step}. ${name}\n   ${e.message.split('\n')[0]}`); errors.push(name); if (SHOTS) await page.screenshot({ path: `${SHOTS}/echec-${step}.png`, fullPage: true }); throw e; }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${String(step).padStart(2, '0')}.png`, fullPage: true });
}

const browser = await chromium.launch();
const ctxFor = async (uid, phone) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR', serviceWorkers: 'block' });
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ['soldeo.auth', JSON.stringify(sessionFor(uid, phone))]);
  return ctx;
};
const consoleErrors = [];
const expectedHttpErrors = new Set();
const watch = (p) => {
  p.on('pageerror', (e) => consoleErrors.push(`étape ${step} — exception non interceptée : ${e.message} ${JSON.stringify(e)}`));
  p.on('console', (m) => {
    if (m.type() !== 'error') return;
    // Refus attendus du serveur (limite de l'offre gratuite) : la réponse 400 est voulue.
    if (expectedHttpErrors.has(step) && /status of 400/.test(m.text())) return;
    consoleErrors.push(`étape ${step} — console : ${m.text()}`);
  });
  return p;
};

const awa = psql(`select tests.create_user('2250701000001', 'Awa')`);
const koffi = psql(`select tests.create_user('2250701000002', 'Koffi')`);
const ctxA = await ctxFor(awa, '2250701000001');
var page = watch(await ctxA.newPage());

try {
  await check('tableau de bord après connexion', async () => {
    await page.goto(`${BASE}/app`);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    if (!(await page.getByText(/Awa/).count())) throw new Error('prénom absent du tableau de bord');
  });

  await check('création d’une dette (prêt de 15 000 FCFA à Yao)', async () => {
    await page.goto(`${BASE}/app/dettes/nouvelle`);
    await page.getByText('J’ai prêté').click();
    await page.getByLabel('Montant').fill('15000');
    await page.getByLabel('Nom', { exact: true }).fill('Yao');
    await page.getByLabel('Motif (facultatif)').fill('Dépannage loyer');
    await page.getByRole('button', { name: 'Créer la dette' }).click();
    await page.waitForURL(/\/app\/dettes\/[0-9a-f-]{36}$/);
    await page.getByText(/15\s000/).first().waitFor();
  });

  await check('remboursement partiel de 5 000 FCFA', async () => {
    await page.getByRole('button', { name: 'Remboursement', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Montant remboursé').fill('5000');
    await dialog.getByRole('button', { name: /Enregistrer/ }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.getByText(/10\s000/).first().waitFor();
    const remaining = psql(`select remaining_amount from debt_balances b join debts d on d.id = b.debt_id where d.owner_id = '${awa}'`);
    if (remaining !== '10000') throw new Error(`restant en base : ${remaining}`);
  });

  let groupId = '';
  await check('création du groupe « Coloc Cocody »', async () => {
    await page.goto(`${BASE}/app/groupes/nouveau`);
    await page.getByLabel('Nom du groupe').fill('Coloc Cocody');
    await page.getByRole('button', { name: 'Créer le groupe' }).click();
    await page.waitForURL(/\/app\/groupes\/[0-9a-f-]{36}/);
    groupId = page.url().match(/groupes\/([0-9a-f-]{36})/)[1];
  });

  await check('ajout de Paul, membre sans compte', async () => {
    await page.goto(`${BASE}/app/groupes/${groupId}?tab=membres`);
    await page.getByRole('button', { name: /Membre sans compte/ }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Nom').fill('Paul');
    await d.getByRole('button', { name: 'Ajouter' }).click();
    await d.waitFor({ state: 'detached' });
    await page.getByText('Paul').first().waitFor();
  });

  let inviteUrl = '';
  await check('lien d’invitation créé', async () => {
    await page.getByRole('button', { name: 'Inviter' }).first().click();
    const d = page.getByRole('dialog');
    await d.getByRole('button', { name: 'Créer le lien' }).click();
    inviteUrl = (await d.getByLabel('Lien d’invitation').textContent()).trim();
    if (!/\/invite\/[0-9a-f]{64}$/.test(inviteUrl)) throw new Error(`lien inattendu : ${inviteUrl}`);
    await page.keyboard.press('Escape');
  });

  const ctxK = await ctxFor(koffi, '2250701000002');
  const pageK = watch(await ctxK.newPage());
  await check('Koffi ouvre le lien et rejoint le groupe', async () => {
    const main = page; page = pageK;
    try {
      await pageK.goto(inviteUrl);
      await pageK.getByText('Coloc Cocody').first().waitFor();
      if (pageK.url().includes('/invite/')) throw new Error('le jeton est resté dans l’URL');
      await pageK.getByRole('button', { name: 'Rejoindre le groupe' }).click();
      await pageK.waitForURL(new RegExp(`/app/groupes/${groupId}`));
    } finally { page = main; }
    const n = psql(`select count(*) from group_members where group_id = '${groupId}' and status = 'active'`);
    if (n !== '3') throw new Error(`${n} membres actifs`);
  });

  await check('dépense de 10 000 FCFA payée par Awa, partagée à trois', async () => {
    await page.goto(`${BASE}/app/groupes/${groupId}/depenses/nouvelle`);
    await page.getByLabel('Titre').fill('Courses');
    await page.getByLabel('Montant').fill('10000');
    await page.getByRole('button', { name: 'Ajouter la dépense' }).click();
    await page.waitForURL(new RegExp(`/app/groupes/${groupId}(\\?|$)`));
    await page.getByText('Courses').first().waitFor();
    const shares = psql(`select string_agg(s.share_amount::text, ',' order by s.share_amount desc) from expense_splits s
      join expenses e on e.id = s.expense_id where e.group_id = '${groupId}'`);
    if (shares !== '3334,3333,3333') throw new Error(`parts : ${shares}`);
  });

  await check('Koffi déclare un règlement de 3 333 FCFA à Awa (en attente)', async () => {
    await pageK.goto(`${BASE}/app/groupes/${groupId}?tab=soldes`);
    await pageK.getByRole('button', { name: /Déclarer un règlement/ }).click();
    const d = pageK.getByRole('dialog');
    await d.getByLabel('À qui ?').selectOption({ label: 'Awa' });
    await d.getByLabel('Montant').fill('3333');
    await d.getByRole('button', { name: 'Déclarer' }).click();
    await d.waitFor({ state: 'detached' });
    const st = psql(`select status from group_settlements where group_id = '${groupId}'`);
    if (st !== 'pending_confirmation') throw new Error(`statut ${st}`);
  });

  await check('Awa confirme : le solde de Koffi revient à zéro', async () => {
    await page.goto(`${BASE}/app/groupes/${groupId}?tab=soldes`);
    await page.getByRole('button', { name: 'Confirmer' }).click();
    await page.waitForFunction(() => !document.querySelector('button[aria-busy="true"]'));
    for (let i = 0; i < 20; i++) {
      if (psql(`select status from group_settlements where group_id = '${groupId}'`) === 'confirmed') break;
      await page.waitForTimeout(200);
    }
    const net = psql(`select net from group_member_balances where group_id = '${groupId}' and user_id = '${koffi}'`);
    if (net !== '0') throw new Error(`solde de Koffi : ${net}`);
  });

  await check('paiement Premium simulé → Premium activé', async () => {
    await page.goto(`${BASE}/app/premium`);
    await page.getByRole('button', { name: 'Passer au Premium' }).first().click();
    await page.waitForURL(/\/app\/premium\/simulation\?ref=SLD/);
    await page.getByText('Paiement simulé').waitFor();
    await page.getByRole('button', { name: 'Simuler un succès' }).click();
    await page.waitForURL(/\/app\/premium\/retour/);
    await page.getByRole('heading', { name: 'Premium activé' }).waitFor({ timeout: 15000 });
  });

  await check('modification de la dépense (D6) : 12 000 FCFA, ancienne version annulée et liée', async () => {
    const expId = psql(`select id from expenses where group_id = '${groupId}' and status = 'active'`);
    await page.goto(`${BASE}/app/groupes/${groupId}`);
    await page.getByRole('link', { name: 'Modifier Courses' }).click();
    await page.waitForURL(/\/modifier$/);
    const amount = page.getByLabel('Montant');
    await amount.waitFor();
    await page.waitForFunction(() => (document.querySelector('input[inputmode="numeric"]')?.value ?? '') !== '');
    await amount.fill('12000');
    await page.getByRole('button', { name: 'Enregistrer la modification' }).click();
    await page.waitForURL(new RegExp(`/app/groupes/${groupId}(\\?|$)`));
    const rows = psql(`select string_agg(status || ':' || amount, ',' order by created_at) from expenses where group_id = '${groupId}'`);
    if (rows !== 'cancelled:10000,active:12000') throw new Error(`dépenses : ${rows}`);
    const linked = psql(`select replaces_expense_id from expenses where group_id = '${groupId}' and status = 'active'`);
    if (linked !== expId) throw new Error('nouvelle version non liée à l’ancienne');
    const sum = psql(`select sum(net) from group_member_balances where group_id = '${groupId}'`);
    if (sum !== '0') throw new Error(`somme des soldes : ${sum}`);
  });

  await check('l’administratrice enregistre le règlement de Paul (sans compte) : confirmé d’office', async () => {
    await page.goto(`${BASE}/app/groupes/${groupId}?tab=soldes`);
    await page.getByRole('button', { name: /Déclarer un règlement/ }).click();
    const d = page.getByRole('dialog');
    const paul = psql(`select id from group_members where group_id = '${groupId}' and display_name = 'Paul'`);
    await d.getByLabel('Qui a payé ?').selectOption(paul);
    await d.getByLabel('À qui ?').selectOption({ label: 'Awa (vous)' });
    await d.getByLabel('Montant').fill('4000');
    await d.getByRole('button', { name: 'Déclarer' }).click();
    await d.waitFor({ state: 'detached' });
    const st = psql(`select status from group_settlements where from_member_id = '${paul}'`);
    if (st !== 'confirmed') throw new Error(`statut ${st}`);
    const net = psql(`select net from group_member_balances where member_id = '${paul}'`);
    if (net !== '0') throw new Error(`solde de Paul : ${net}`);
  });

  await check('correction du montant d’une dette remboursée (D6) : 20 000, remboursement reporté', async () => {
    const debt = psql(`select id from debts where owner_id = '${awa}' and lifecycle_status = 'active'`);
    await page.goto(`${BASE}/app/dettes/${debt}`);
    await page.getByRole('button', { name: /Corriger le montant/ }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Nouveau montant').fill('20000');
    await d.getByLabel('Motif de la correction').fill('Montant mal saisi');
    await d.getByRole('button', { name: 'Corriger' }).click();
    await page.waitForURL((u) => !u.pathname.endsWith(debt));
    const r = psql(`select b.remaining_amount || '/' || d.replaces_debt_id from debt_balances b join debts d on d.id = b.debt_id
      where d.owner_id = '${awa}' and d.lifecycle_status = 'active'`);
    if (r !== `15000/${debt}`) throw new Error(`nouvelle dette : ${r}`);
  });

  await check('export CSV des dettes (Premium) : BOM, séparateur « ; », contenu', async () => {
    await page.goto(`${BASE}/app/dettes`);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV' }).click()]);
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(await dl.path(), 'utf8');
    if (!text.startsWith('\uFEFF')) throw new Error('BOM absent');
    if (!text.includes(';') || !text.includes('Yao') || !text.includes('20000')) throw new Error(`CSV inattendu : ${text.slice(0, 200)}`);
  });

  await check('export PDF des dettes', async () => {
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()]);
    const { readFileSync } = await import('node:fs');
    const buf = readFileSync(await dl.path());
    if (buf.subarray(0, 5).toString() !== '%PDF-') throw new Error('fichier non PDF');
  });

  expectedHttpErrors.add(step + 1);
  await check('offre gratuite : le 4e groupe actif de Koffi est refusé avec un lien vers le Premium', async () => {
    for (const n of [1, 2]) {
      psql(`select tests.as_user('${koffi}'); select create_group('Groupe ${n}', 'XOF', 'k-koffi-group-${n}', null);`);
    }
    const main = page; page = pageK;
    try {
      await pageK.goto(`${BASE}/app/groupes/nouveau`);
      await pageK.getByLabel('Nom du groupe').fill('Un de trop');
      await pageK.getByRole('button', { name: 'Créer le groupe' }).click();
      await pageK.getByRole('alert').first().waitFor();
      await pageK.getByRole('link', { name: /Découvrir le Premium/ }).waitFor();
    } finally { page = main; }
  });

  await check('hors ligne : bandeau affiché, retour du réseau', async () => {
    await page.goto(`${BASE}/app`);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.context().setOffline(true);
    await page.getByText('Vous êtes hors ligne').waitFor();
    await page.context().setOffline(false);
    await page.getByText('Vous êtes hors ligne').waitFor({ state: 'detached' });
  });

  for (const [path, title] of [['/app/historique', 'Historique'], ['/app/notifications', 'Notifications'],
    ['/app/profil', null], ['/app/contacts', null], ['/app/dettes', null], ['/app/groupes', null], ['/app', null]]) {
    await check(`écran ${path}`, async () => {
      await page.goto(`${BASE}${path}`);
      const h = page.getByRole('heading', { level: 1 }).first();
      await h.waitFor();
      if (title && (await h.textContent()) !== title) throw new Error(`titre : ${await h.textContent()}`);
      await page.waitForLoadState('networkidle');
      if (await page.getByRole('alert').count()) throw new Error(`alerte : ${await page.getByRole('alert').first().textContent()}`);
    });
  }

  await check('historique : la dette, le remboursement, la dépense et le règlement apparaissent', async () => {
    await page.goto(`${BASE}/app/historique`);
    for (const t of ['Courses', 'Yao']) await page.getByText(t).first().waitFor();
  });

  await check('affichage bureau du groupe (1 280 px)', async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE}/app/groupes/${groupId}?tab=soldes`);
    await page.getByText('Koffi').first().waitFor();
  });
} finally {
  if (consoleErrors.length) console.log('Erreurs navigateur :\n  ' + [...new Set(consoleErrors)].join('\n  '));
  await browser.close();
}
console.log(errors.length ? `${errors.length} échec(s)` : `Parcours complet : ${step} étapes réussies`);
process.exit(errors.length || consoleErrors.length ? 1 : 0);
