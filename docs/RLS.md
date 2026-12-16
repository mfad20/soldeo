# Sécurité, RLS et droits

## Principes

1. Le navigateur ne détient que la **clé publishable**. La clé `service_role`, les clés de paiement,
   de SMS et VAPID privée n'existent que dans les secrets des Edge Functions. `npm run check:secrets`
   vérifie le bundle après chaque build.
2. Schémas : `public` (exposé, RLS active sur chaque table), `app_private` et `billing` (non exposés,
   aucun droit pour `anon`/`authenticated`).
3. Lecture : RLS. Écriture : fonctions SQL `SECURITY DEFINER` avec `search_path = ''` (DT-02).
4. Privilèges par défaut révoqués : une nouvelle table ou fonction n'est accessible qu'après un
   `grant` explicite.

## Qui voit quoi

| Donnée | Lecture autorisée |
| --- | --- |
| Profil (dont le téléphone) | Soi-même uniquement ; dans un groupe, les autres ne voient que le nom affiché du membre (`group_members.display_name`) |
| Contacts, dettes, remboursements | Leur propriétaire uniquement (D2) |
| Groupes, membres, dépenses, parts, règlements | Membres actifs du groupe |
| Invitations | Administrateurs du groupe ; l'empreinte du jeton n'est jamais lisible |
| Notifications, préférences, abonnements push | Leur destinataire |
| Paiements, abonnements | Via `get_my_billing_status` / `get_my_payment` uniquement, ses propres lignes |
| Offres et prix | Tout le monde (`get_public_plans`, y compris `anon`) |
| Journal d'audit | Personne par l'API ; il est en ajout seul (mise à jour et suppression bloquées par déclencheur) |

## Tests

- `tests/sql/01_security.sql` : RLS active partout, aucun droit d'écriture directe, aucune fonction
  sensible exécutable par `anon`, `search_path` fixé sur toutes les fonctions `SECURITY DEFINER`.
- Chaque fichier pgTAP vérifie aussi qu'un utilisateur ne lit ni ne modifie les données d'un autre.
- `tests/integration/contract.test.ts` : chaque table lue par le frontend a la RLS active.
