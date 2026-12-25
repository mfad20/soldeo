# Installation et tests en local

## Prérequis

- Node.js 22+ et npm
- PostgreSQL 16 ou 17 avec pgTAP (`postgresql-16-pgtap`) et `pg_prove`, pour les tests de la base
- Deno 2, pour les tests des Edge Functions
- Facultatif : PostgREST 12 (binaire) et Chromium/Playwright, pour les tests de bout en bout
- Facultatif : Supabase CLI et Docker, pour lancer la pile Supabase complète (`supabase start`)

## Frontend seul

```bash
npm install
cp .env.example .env.local
npm run dev
```

`.env.local` : `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (clé **publishable** uniquement),
`VITE_APP_ENV=development`, `VITE_VAPID_PUBLIC_KEY` (facultatif), `VITE_TURNSTILE_SITE_KEY` (facultatif).

## Avec la pile Supabase locale

```bash
supabase start
supabase db reset
supabase functions serve --env-file supabase/functions/.env
```

Connexion avec 07 00 00 00 01 et le code 123456 (numéros de test de `config.toml`).
`config.toml` est lu sans avertissement par la CLI Supabase 3.6 ; la pile complète n'a pas encore été lancée (pas de Docker dans l'environnement de développement).

## Préparer l'environnement en une commande (Linux)

`./scripts/dev-env.sh` installe PostgreSQL 16 + pgTAP, Deno, PostgREST et la CLI Supabase (dans `.tools/`),
lance PostgreSQL sur le port 54329 et affiche les variables à exporter.

## Tests de la base sans Docker

Les scripts créent une base de test, appliquent une simulation des rôles Supabase
(`tests/sql/_supabase_shim.sql`), toutes les migrations, puis lancent les tests.

```bash
export PGHOST=/chemin/du/socket PGPORT=5432 PGUSER=postgres
npm run test:db            # 212 tests pgTAP
npm run test:integration   # concurrence, propriétés, contrat frontend ↔ base
DENO=deno npm run test:functions
POSTGREST=/chemin/postgrest DENO=deno npm run test:e2e
```

`test:e2e` construit l'application, lance PostgREST, les Edge Functions et une passerelle locale, puis
déroule un parcours de 27 étapes dans Chromium (dont exports, modification de dépense, correction de dette, limite de l'offre gratuite, mode hors ligne). Variable `E2E_SHOTS=dossier` pour garder les captures.
