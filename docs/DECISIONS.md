# Décisions

Les décisions D1 à D11 de l'audit sont appliquées avec la résolution recommandée (aucune autre
consigne reçue). Les décisions techniques prises pendant le développement sont numérotées DT-xx.
Toute décision sur la sécurité, les paiements ou les calculs est consignée ici.

## Décisions de l'audit (appliquées)

| N° | Sujet | Appliqué | Où |
| --- | --- | --- | --- |
| D1 | Membres sans compte | Membres « non inscrits » (nom seul), rattachables par invitation ; parts et règlements visent un membre | 0010, 0011 (`add_placeholder_member`, `accept_invitation` avec `claim_member_id`) |
| D2 | Dette entre inscrits | Registre privé du créateur ; la contrepartie est un contact. Liaison entre comptes reportée en V1.1 | 0007–0009 |
| D3 | Validation d'un règlement | Déclaré par le payeur : en attente de confirmation du bénéficiaire. Déclaré par le bénéficiaire : confirmé d'office. Seuls les règlements confirmés comptent | 0015 |
| D4 | Plafond d'un règlement | Refus au-delà de la dette nette du payeur ou de la créance nette du bénéficiaire, revérifié à la confirmation | 0015 |
| D5 | Arrondi | FCFA restants attribués un par un, par date d'entrée puis identifiant du membre (10 000 / 3 = 3 334 + 3 333 + 3 333) | 0013 `compute_equal_split` |
| D6 | Modifier une opération remboursée | Annulation + nouvelle opération liée, dans une transaction (`replace_debt`, `replace_expense`) | 0009, 0013 |
| D7 | Lien d'invitation | Usage unique, 7 jours ; un lien par personne | 0011 |
| D8 | Prestataire de paiement | **Modifiée par le porteur du projet (22/12/2026) : GeniusPay** à la place de CinetPay ; un seul adaptateur réel | `supabase/functions/_shared/payments/geniuspay.ts` |
| D9 | Renouvellement | Périodes prépayées, pas de prélèvement ; `auto_renew = false` ; rappels J-7 et J-1 | 0017, 0018 `run_subscription_maintenance` |
| D10 | Offre gratuite | 10 dettes actives, 3 groupes actifs, 90 jours d'historique, pas d'export ; valeurs en base | 0017 `subscription_plans.limits` |
| D11 | Hébergement | Vercel : passer en offre Pro avant toute commercialisation (Hobby interdit l'usage commercial) | `vercel.json`, DEPLOIEMENT.md |

## Décisions techniques

**DT-01 — Données de référence dans les migrations.** Devises, pays, catégories et offres sont insérés
par les migrations et non par `seed.sql`, car `supabase db push` n'exécute pas le seed : la production
en a besoin.

**DT-02 — Écritures uniquement par fonctions SQL.** Les rôles `anon` et `authenticated` n'ont aucun
droit d'écriture direct sur les tables financières. Exceptions limitées par colonnes : profil
(prénom, nom, avatar, devise), contacts, préférences de notification, `read_at` des notifications,
abonnements push. Raison : verrou, idempotence et audit ne peuvent pas être garantis par la RLS seule.

**DT-03 — Soldes jamais stockés.** Restant d'une dette et solde d'un membre sont calculés à la lecture
(vues `debt_balances`, `group_member_balances`). Pas de dérive possible entre un total et ses lignes.

**DT-04 — Verrous.** Avant de lire un montant : `SELECT … FOR UPDATE` sur la dette, ou verrou
consultatif par groupe (`app_private.lock_group`). Deux remboursements simultanés ne peuvent pas
dépasser le restant (test d'intégration).

**DT-05 — Membre sans compte et règlements.** Un administrateur peut déclarer ou confirmer un
règlement au nom d'un membre sans compte (personne d'autre ne peut le faire pour lui).

**DT-06 — Départ d'un groupe.** Un membre ne peut quitter ou être retiré que si son solde est nul et
qu'aucun règlement le concernant n'est en attente. Le dernier administrateur ne peut pas partir sans
en nommer un autre (contrainte différée). À la suppression d'un compte, l'administration est transmise
au membre inscrit le plus ancien.

**DT-07 — Palette.** La palette de la spécification (section 1.1) n'a pas été fournie : `src/styles/tokens.css`
contient une proposition (vert `#0E5E4F`, orange `#E8833A`), à remplacer à cet endroit seulement.

**DT-08 — Prix.** Premium mensuel 1 000 FCFA. Premium annuel 10 000 FCFA (« 2 mois offerts ») :
**hypothèse à valider**. Les prix sont des données (`billing.subscription_plans`), modifiables sans code.

**DT-09 — Paiement : rien n'est cru du navigateur.** Le navigateur n'envoie que le code du plan et une
clé d'idempotence. Le montant est lu en base. Un statut n'est appliqué qu'après vérification serveur à
serveur ; un écart de montant, de devise ou d'identifiant de transaction passe le paiement en
« échoué, à vérifier » sans activer d'abonnement. Un état final ne revient jamais en arrière. La page de
retour lit le statut en base et n'utilise jamais les paramètres de l'URL comme preuve.

**DT-10 — Prestataire fictif.** Utilisable hors production uniquement (refusé par `payments-create` et
`payments-webhook` quand `APP_ENV=production`, et `APP_ENV` absent est traité comme la production).
L'écran de simulation affiche « Paiement simulé — environnement de test ».

**DT-11 — Vérification du jeton dans les Edge Functions.** `verify_jwt = false` dans `config.toml` ;
chaque fonction appelée par l'utilisateur vérifie le jeton auprès de Supabase Auth (`auth.getUser`),
ce qui couvre aussi les sessions révoquées. Les fonctions appelées par pg_cron exigent `x-cron-secret`,
comparé en temps constant ; le hook SMS vérifie la signature Standard Webhooks.

**DT-12 — Hors ligne : lecture seule.** Aucune écriture n'est mise en file d'attente hors ligne : une
opération financière rejouée plus tard sans que l'utilisateur la voie serait source d'erreurs. Le service
worker ne met en cache aucune donnée.

**DT-13 — Jeton d'invitation.** 32 octets aléatoires, seule l'empreinte SHA-256 est stockée ; le jeton
n'est affiché qu'une fois. À l'ouverture du lien, il est retiré de l'URL et gardé en `sessionStorage`
le temps de la connexion.

**DT-14 — Exports.** CSV séparé par `;` avec BOM UTF-8 (Excel en français) ; toute cellule commençant
par `= + - @` est préfixée d'une apostrophe (injection de formules).

**DT-15 — Ce qui n'est pas codé faute de documentation accessible.** La documentation de CinetPay
n'était pas accessible depuis l'environnement de développement. Aucun endpoint de prestataire n'a été
écrit de mémoire.

**DT-16 — GeniusPay.** Choix du porteur du projet. Mode checkout hébergé (sans `payment_method`) : le
client choisit Wave, Orange Money, MTN, Moov ou carte chez GeniusPay, et Soldeo ne traite aucune donnée
de paiement. Notre référence `SLD…` passe dans `metadata` ; la référence GeniusPay `MTX-…` est enregistrée
comme identifiant de transaction et sert seule à la vérification. Clés sandbox et live jamais mélangées
(refus explicite). Voir PAIEMENTS.md.
