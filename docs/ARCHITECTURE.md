# Architecture

## Vue d'ensemble

```
Navigateur (PWA React)  ──clé publishable──►  Supabase
  │  lecture : tables/vues (RLS)                ├─ PostgREST : schéma public uniquement
  │  écriture : rpc('fonction', …)              ├─ PostgreSQL : public (RLS), app_private, billing
  │  paiement / suppression : Edge Functions    ├─ Auth : OTP par SMS (+225), hook send-sms-hook
  │                                             └─ Edge Functions (Deno) : paiements, push, compte
  └─ service worker : coque seule en cache      pg_cron : rappels, expirations, réconciliation
```

## Base de données (`supabase/migrations`)

| Migration | Contenu |
| --- | --- |
| 0001–0003 | Extensions, schémas et droits, données de référence (devises, pays, catégories) |
| 0004–0006 | Profils, journal d'audit append-only, utilitaires RLS (`require_uid`, verrous, idempotence) |
| 0007–0009 | Contacts, dettes, remboursements et leurs fonctions |
| 0010–0011 | Groupes, membres (dont membres sans compte), invitations |
| 0012–0013 | Dépenses et parts, répartition égale (D5) ou personnalisée |
| 0014–0015 | Règlements (D3, D4), soldes, suggestions de remboursement |
| 0016 | Notifications, préférences, abonnements push, rappels d'échéance |
| 0017–0018 | Offres, paiements, abonnements (schéma `billing`, non exposé) |
| 0019 | Tâches pg_cron, stockage (avatars) |
| 0020 | Tableau de bord, historique, exports |
| 0021 | Suppression de compte |

Contrat commun des fonctions d'écriture : `SECURITY DEFINER`, `search_path = ''`, utilisateur exigé
(`app_private.require_uid()`), verrou avant toute lecture de montant, clé d'idempotence (8 à 100
caractères), ligne d'audit, notification des personnes concernées, erreurs `SOLDEO_*` stables
(traduites en français par `src/lib/errors.ts`).

Montants : `bigint` en FCFA entiers (domaine `money_amount`, 1 à 10¹²). Aucun nombre à virgule.

Solde d'un membre = payé − parts + règlements versés − règlements reçus, sur les dépenses actives et
les règlements confirmés. La somme des soldes d'un groupe vaut toujours 0 (vérifiée par
`get_group_balances` et par les tests de propriétés).

## Frontend (`src`)

- `modules/<domaine>/` : `api.ts` (appels Supabase), `hooks.ts` (TanStack Query), `components/`, `pages/`.
  Un module n'importe un autre que par son `index.ts` ; le routeur charge les écrans par `routes.ts`
  (chargement différé). Règle imposée par ESLint.
- `components/ui` (primitives accessibles), `components/shared`, `components/layout`.
- `lib/` : montants (`money.ts`), téléphone (`phone.ts`), dates, erreurs, idempotence.
- `services/` : client Supabase, appel des Edge Functions, exports CSV/PDF.
- `sw.ts` : service worker. Seuls les fichiers de l'application sont mis en cache ; les appels
  `/rest`, `/auth`, `/functions` passent toujours par le réseau. Hors ligne : bandeau, aucune écriture.

## Edge Functions (`supabase/functions`)

Chaque fonction expose `handler(req, ctx)` (testable) ; `index.ts` ne fait que brancher `Deno.serve`.

| Fonction | Rôle | Appelée par |
| --- | --- | --- |
| `payments-create` | Ouvre un paiement Premium (montant lu en base) | Application, utilisateur connecté |
| `payments-webhook/{prestataire}` | Notification du prestataire → vérification → application | Prestataire ; `/mock` : utilisateur, hors production |
| `payments-reconcile` | Relit les paiements « en cours » | pg_cron, en-tête `x-cron-secret` |
| `send-sms-hook` | Envoi des codes OTP (+225 uniquement) | Supabase Auth (signature Standard Webhooks) |
| `push-dispatch` | Notifications web push | pg_cron |
| `account-delete` | Suppression du compte | Application |

## État des fonctionnalités

Statuts : **opérationnelle** (fonctionne et testée de bout en bout en local), **testée en sandbox**
(validée chez le prestataire en mode test), **simulée** (fonctionne avec un substitut signalé comme tel),
**en attente d'accès** (code d'intégration absent ou incomplet faute de documentation ou d'identifiants).

| Fonctionnalité | Statut | Preuve |
| --- | --- | --- |
| Dettes : création, remboursements, contrepassation, correction de montant (D6), annulation | Opérationnelle | pgTAP 03, intégration, e2e |
| Contacts | Opérationnelle | pgTAP 03, e2e |
| Groupes, membres sans compte (D1), rôles, départ | Opérationnelle | pgTAP 04, e2e |
| Invitations à usage unique, 7 jours (D7) | Opérationnelle | pgTAP 04, intégration (double acceptation), e2e |
| Dépenses égales (D5) et personnalisées, modification par remplacement (D6) | Opérationnelle | pgTAP 05, propriétés, e2e |
| Règlements avec confirmation (D3) et plafond (D4), suggestions, règlement saisi par l'administrateur pour un membre sans compte | Opérationnelle | pgTAP 06, intégration, e2e |
| Tableau de bord, historique (90 jours en gratuit), exports CSV/PDF (Premium) | Opérationnelle | pgTAP 07 (export réservé au Premium) et 08, unitaires CSV et PDF, e2e (téléchargement CSV et PDF) |
| Limites de l'offre gratuite (D10) | Opérationnelle | pgTAP 03 et 04, intégration (créations parallèles), e2e (4e groupe refusé) |
| Notifications dans l'application, rappels d'échéance | Opérationnelle | pgTAP 08, e2e |
| Suppression de compte | Opérationnelle | pgTAP 09, test Deno |
| Paiement Premium | **Simulée** (prestataire fictif, refusé en production) | Tests Deno, e2e |
| Paiement GeniusPay (Wave, Orange Money, MTN, Moov, carte) | **Codé, testé contre un faux serveur conforme à la documentation ; pas encore testé en sandbox** (clés sandbox nécessaires) | 11 tests Deno, dont 5 sur la vraie base |
| Connexion par SMS | **En attente d'accès** (fournisseur SMS non choisi) ; codes de test en local | Test Deno du hook ; e2e avec jeton simulé |
| Notifications web push | Code prêt, **non testé** contre un vrai service push | Test Deno avec envoi simulé |
| CAPTCHA (Turnstile) | Optionnel, **non testé** (clé absente) | — |
| Projet Supabase de préproduction | **En attente d'accès** : migrations jamais appliquées sur Supabase réel | Tests sur PostgreSQL 16 avec une simulation des rôles Supabase |

## Ce qui reste simulé dans les tests

- Supabase n'a pas été lancé (pas de Docker) : PostgreSQL 16 + un fichier de simulation des rôles
  `anon`/`authenticated`/`service_role` et de `auth.uid()` (`tests/sql/_supabase_shim.sql`).
- Le banc e2e utilise le vrai PostgREST, mais Auth est remplacé par un jeton signé localement.
