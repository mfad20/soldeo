# Soldeo

Application web progressive (PWA) pour suivre ses **prêts et emprunts personnels** et les **dépenses partagées
de groupes** (colocation, tontine, voyage), en francs CFA, pour la Côte d'Ivoire.

- Frontend : React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query — `src/`
- Backend : Supabase (PostgreSQL, Auth par SMS, Edge Functions) — `supabase/`
- Règle centrale : **toute écriture financière passe par une fonction SQL** (verrou, clé d'idempotence,
  journal d'audit) ; la RLS n'autorise que la lecture ; les soldes ne sont jamais stockés, toujours recalculés.

## Démarrer

```bash
npm install
cp .env.example .env.local   # renseigner l'URL Supabase et la clé publishable
npm run dev
```

Installation complète (base locale, tests) : [docs/INSTALLATION.md](docs/INSTALLATION.md).

## Vérifications

| Commande | Ce qu'elle vérifie |
| --- | --- |
| `npm run typecheck` | Types TypeScript (strict) |
| `npm run lint` | ESLint, dont l'interdiction d'importer l'intérieur d'un autre module |
| `npm run test` | Tests unitaires (montants, téléphone, messages d'erreur, CSV) |
| `npm run test:db` | 212 tests pgTAP : RLS, fonctions financières, invariants |
| `npm run test:integration` | Concurrence, idempotence, propriétés (fast-check), contrat frontend ↔ base |
| `npm run test:functions` | Edge Functions (Deno) contre une vraie base |
| `npm run test:e2e` | Parcours complet dans Chromium (PostgREST + Edge Functions) |
| `npm run build && npm run check:secrets` | Build de production, aucun secret serveur dans le bundle |

## Documentation

- **Reprise du projet : [docs/PASSATION.md](docs/PASSATION.md)**
- [Architecture](docs/ARCHITECTURE.md) · [Décisions](docs/DECISIONS.md) · [Sécurité et RLS](docs/RLS.md)
- [Paiements](docs/PAIEMENTS.md) · [SMS](docs/SMS.md) · [Déploiement](docs/DEPLOIEMENT.md)
- [Guide utilisateur](docs/GUIDE_UTILISATEUR.md)

## État

Voir la section « État des fonctionnalités » de [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#état-des-fonctionnalités).
En bref : le cœur (dettes, groupes, dépenses, règlements, historique, exports, Premium simulé) est
opérationnel et testé localement ; l'envoi réel de SMS et le paiement Mobile Money réel sont **en attente d'accès**.
