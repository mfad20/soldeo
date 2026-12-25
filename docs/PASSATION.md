# Passation du projet Soldeo

Document de reprise pour une nouvelle session Claude (ou un développeur). État au 25/12/2026.
À lire avec : `README.md`, `docs/ARCHITECTURE.md` (état de chaque fonctionnalité), `docs/DECISIONS.md`.

## 1. Le projet

PWA de suivi des **dettes personnelles** et des **dépenses partagées de groupes** en FCFA, pour la
Côte d'Ivoire. Point de départ : le document « Soldeo — Audit technique et architecture du MVP »
(fourni par le porteur du projet ; **à joindre à nouveau** dans la nouvelle conversation, il n'est pas
dans le dépôt). Les recommandations de l'audit (D1–D11, résolutions des contradictions) sont appliquées,
sauf D8 modifiée : **GeniusPay** remplace CinetPay (choix du porteur du projet, 22/12/2026).

Dépôt GitHub : https://github.com/mfad20/soldeo (public, branche `main`).

## 2. Règles de travail (issues de l'audit, à conserver)

- Un commit par étape cohérente ; le message dit ce qui est testé (et ce qui ne l'est pas).
- Toute décision de sécurité, de paiement ou de calcul est consignée dans `docs/DECISIONS.md`.
- Aucune fonctionnalité n'est dite terminée sans test qui passe ; rien de simulé n'est présenté comme
  réel. Statuts : opérationnelle, testée en sandbox, simulée, en attente d'accès.
- **Aucun endpoint de prestataire codé sans sa documentation officielle.**
- Ne jamais demander ni accepter dans la conversation la clé `service_role`, une clé secrète de paiement,
  de SMS ou un secret webhook : ils se configurent côté serveur (`supabase secrets set`) ou par un
  formulaire sécurisé de la session.
- Aucune création de compte ni saisie d'identifiants à la place du porteur du projet.
- Le porteur du projet pousse lui-même sur GitHub (voir § 6).

## 3. Historique des commits

- `0ee89e0` Base de données : migrations 0001-0021, RLS, fonctions financières
- `0b9db87` Outillage frontend, utilitaires (montants, téléphone, erreurs) et tests de concurrence
- `ccff75c` Frontend PWA : écrans dettes, groupes, dépenses, règlements, historique, notifications, Premium
- `4e33e24` Edge Functions (paiements, SMS, push, suppression de compte) et test de contrat frontend/base
- `9b4dd62` Tests de bout en bout : application construite, PostgREST, Edge Functions et Chromium
- `1f02bbd` Documentation : architecture, décisions, sécurité, paiements, SMS, installation, déploiement, guide
- `ea0d9f6` config.toml validé par la CLI Supabase ; export PDF testé
- `0571f40` Formulaires : refus du serveur sans exception non interceptée ; parcours e2e étendu à 27 étapes
- `4f14a99` Paiement Premium par GeniusPay (checkout hébergé, webhook signé, vérification serveur)

## 4. État

| Domaine | État |
| --- | --- |
| Base de données (21 migrations, RLS, fonctions financières, cron) | Opérationnelle — 212 tests pgTAP |
| Frontend PWA (tous les écrans de l'audit) | Opérationnel — parcours Chromium de 27 étapes |
| Edge Functions (paiements, webhook, réconciliation, SMS, push, suppression de compte) | Codées — 21 tests Deno sur vraie base |
| Paiement fictif (hors production) | Simulé, opérationnel |
| Paiement **GeniusPay** | Codé d'après https://geniuspay.ci/docs/api, testé contre un faux serveur ; **pas encore testé en sandbox** |
| SMS de connexion | **En attente** : aucun fournisseur choisi → personne ne peut se connecter hors numéros de test |
| Projet Supabase / hébergement | **Rien n'est déployé** ; migrations jamais appliquées sur un vrai Supabase |
| CGU / confidentialité | Brouillons à faire valider par un juriste |

Détail par fonctionnalité et preuve de test : `docs/ARCHITECTURE.md`, section « État des fonctionnalités ».

## 5. Reste à faire, par priorité

1. **Préproduction Supabase** : créer le projet (porteur), `supabase link`, `supabase db push`,
   secrets, déploiement des 6 fonctions, Vault (`project_url`, `cron_secret`), pg_cron/pg_net.
   Guide : `docs/DEPLOIEMENT.md`. Premier vrai test des migrations sur Supabase (17).
2. **Fournisseur SMS** couvrant Orange/MTN/Moov CI : obtenir sa documentation officielle, implémenter
   `SmsSender` dans `supabase/functions/send-sms-hook/`, activer le hook Send SMS. Voir `docs/SMS.md`.
3. **GeniusPay sandbox** : clés `pk_sandbox_…`/`sk_sandbox_…` et webhook (URL
   `https://<ref>.supabase.co/functions/v1/payments-webhook/geniuspay`, événements payment.success,
   payment.failed, payment.cancelled, payment.expired, payment.refunded ; secret `whsec_…` affiché une
   seule fois). Confirmer le calcul de signature (voir `docs/PAIEMENTS.md`, « Points à confirmer »).
   Mis en pause par le porteur du projet le 25/12/2026.
4. Hébergement frontend (Vercel Pro avant commercialisation, D11), essai sur vrais téléphones.
5. Décisions ouvertes : palette (DT-07), prix annuel 10 000 FCFA (DT-08), textes légaux.

## 6. GitHub

L'application GitHub de Claude n'a jamais obtenu l'accès en écriture au dépôt : le porteur du projet
pousse lui-même. Méthode utilisée : Claude crée un fichier `git bundle`, le porteur le télécharge dans
`Téléchargements` puis, dans PowerShell :

```
cd ~/Downloads/soldeo
git pull ../<fichier>.bundle main
git push
```

Si la nouvelle session est ouverte directement sur le dépôt `mfad20/soldeo` (accès GitHub du nouveau
compte configuré), elle peut pousser elle-même.

## 7. Environnement de développement (session cloud Linux, sans Docker)

```
./scripts/dev-env.sh          # PostgreSQL 16 + pgTAP, Deno, PostgREST, CLI Supabase, npm install
export PGHOST=/var/lib/soldeo-pg PGPORT=54329 PGUSER=postgres
export DENO=$PWD/.tools/node_modules/.bin/deno POSTGREST=$PWD/.tools/postgrest
npm run check                 # typecheck, lint, unitaires, pgTAP, intégration, build, secrets
npm run test:functions        # Edge Functions (Deno) sur vraie base
npm run test:e2e              # parcours Chromium (E2E_SHOTS=dossier pour les captures)
```

Pièges connus :
- Au redémarrage du conteneur, PostgreSQL s'arrête : relancer `./scripts/dev-env.sh`.
- Le cluster doit être dans un dossier accessible à l'utilisateur `postgres` (pas sous `/tmp/claude-…`).
- Supabase est **simulé** pour les tests : `tests/sql/_supabase_shim.sql` (rôles, `auth.uid()`).
  Le banc e2e utilise le vrai PostgREST mais un Auth simulé (jeton HS256 local).
- Playwright est installé globalement : `createRequire(...)('playwright')`, pas `import`.
- `supabase/functions/deno.json` impose `nodeModulesDir: "none"` (sinon Deno cherche les paquets npm
  dans le `node_modules` du frontend).
- L'avertissement réseau sur `dl.deno.land` pendant les tests est sans effet.
- Pour relire la documentation GeniusPay, l'hôte `geniuspay.ci` doit être autorisé dans le réseau de
  l'environnement cloud de la nouvelle session.

## 8. Conventions du code

- Écritures financières **uniquement** par fonctions SQL (`SECURITY DEFINER`, `search_path = ''`,
  verrou, clé d'idempotence, audit, erreurs `SOLDEO_*`). Lecture par RLS. Soldes jamais stockés.
- Chaque code `SOLDEO_*` levé (SQL ou Edge Function) doit avoir son message dans `src/lib/errors.ts`
  (un test unitaire le vérifie).
- `tests/integration/contract.test.ts` vérifie que chaque `rpc()` du frontend correspond à une vraie
  fonction et à ses paramètres : le lancer après toute modification d'API.
- Modules frontend : import entre modules par `index.ts` uniquement, écrans chargés par `routes.ts`.
- Mutations : `await settled(m.mutateAsync(...))`, jamais `await m.mutateAsync()` nu (règle ESLint).
- Prestataires de paiement : interface `PaymentProvider` (`supabase/functions/_shared/payments/`),
  rien n'est cru du navigateur ni du webhook sans relecture serveur.

## 9. Message de reprise pour la nouvelle conversation

> Je reprends le projet Soldeo. Le code est sur https://github.com/mfad20/soldeo (ou dans le fichier
> bundle joint). Lis d'abord `docs/PASSATION.md`, puis `docs/ARCHITECTURE.md` et `docs/DECISIONS.md`.
> Je joins aussi le document d'audit initial. Lance `./scripts/dev-env.sh` puis tous les tests pour
> vérifier que tout passe, puis on continue avec [la mise en préproduction Supabase / le fournisseur SMS].
