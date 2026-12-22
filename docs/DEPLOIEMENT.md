# Déploiement

Rien n'a encore été déployé : aucun projet Supabase ni hébergement n'a été créé. Les étapes ci-dessous
sont à faire par le titulaire des comptes. **Ne jamais coller la clé `service_role` dans une conversation,
un ticket ou le frontend** : elle se configure côté serveur uniquement.

## 1. Projet Supabase (préproduction d'abord)

```bash
supabase link --project-ref <ref-du-projet>
supabase db push
```

Dans le tableau de bord Supabase :
- Authentication → Providers : téléphone activé, e-mail désactivé.
- Authentication → Hooks → Send SMS : URL de `send-sms-hook`, secret généré (à copier dans
  `SEND_SMS_HOOK_SECRET`). Fournisseur SMS : voir SMS.md.
- Authentication → URL Configuration : URL du site.
- Database → Extensions : `pg_cron` et `pg_net` (les tâches planifiées sont créées par la migration 0019
  si les extensions sont présentes ; relancer la migration ou créer les tâches après activation).
- Vault : secrets `project_url` (`https://<ref>.supabase.co`) et `cron_secret` (même valeur que `CRON_SECRET`).

## 2. Edge Functions

```bash
supabase secrets set APP_ENV=staging APP_ORIGIN=https://<domaine> APP_ORIGINS=https://<domaine> \
  PAYMENT_PROVIDER=geniuspay GENIUSPAY_API_KEY=<pk_sandbox_…> GENIUSPAY_API_SECRET=<sk_sandbox_…> \
  GENIUSPAY_WEBHOOK_SECRET=<whsec_…> CRON_SECRET=<aléatoire> SEND_SMS_HOOK_SECRET=<v1,whsec_…> \
  VAPID_SUBJECT=mailto:<contact> VAPID_PUBLIC_KEY=<…> VAPID_PRIVATE_KEY=<…>
supabase functions deploy payments-create payments-webhook payments-reconcile push-dispatch send-sms-hook account-delete
```

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` et `SUPABASE_DB_URL` sont fournis par Supabase.
En production : `APP_ENV=production` et les clés GeniusPay live (le fictif et les clés sandbox y sont refusés). Webhook GeniusPay : voir PAIEMENTS.md.
Clés VAPID : `npx web-push generate-vapid-keys`.

## 3. Frontend (Vercel)

Variables : `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_APP_ENV`, `VITE_VAPID_PUBLIC_KEY`,
`VITE_TURNSTILE_SITE_KEY` (facultatif). Build : `npm run build`, sortie `dist`. `vercel.json` fournit
la réécriture SPA et les en-têtes de sécurité (CSP limitée à Supabase et Cloudflare Turnstile).
D11 : passer sur Vercel Pro avant toute commercialisation.

## 4. Avant l'ouverture

- `npm run check` vert ; `npm run check:secrets` après le build de production.
- Faire valider CGU et politique de confidentialité par un juriste (brouillons actuels).
- Paiement réel testé en sandbox, puis un paiement réel de faible montant.
