# Paiements Premium

## État

| Intégration | Statut | Ce qui manque |
| --- | --- | --- |
| Prestataire fictif (`mock`) | **Simulée** — opérationnelle hors production | — |
| CinetPay (Wave, Orange Money, MTN, Moov) — D8 | **En attente d'accès** | Documentation officielle (inaccessible depuis l'environnement de développement), compte marchand sandbox : `site_id`, `apikey`, secret de vérification des notifications |
| Wave en direct | **En attente d'accès** | Contrat Wave Business, clé API Checkout |
| Orange Money en direct | **En attente d'accès** | Contrat Orange Money Web Payment Côte d'Ivoire |

Aucun endpoint de prestataire n'a été codé sans sa documentation officielle. Les adaptateurs réels
(`supabase/functions/_shared/payments/pending.ts`) répondent « indisponible » (HTTP 503,
`SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE`), et l'application affiche « Le paiement Mobile Money est
momentanément indisponible ».

## Déroulement

1. L'application appelle `payments-create` avec `{ plan_code, idempotency_key }`.
2. `billing.create_payment_intent` crée le paiement (`pending`), montant et devise **lus en base**,
   référence interne `SLD…`, expiration 30 minutes. Même clé → même paiement.
3. L'adaptateur ouvre la session chez le prestataire ; le paiement passe `processing` avec l'URL.
4. L'utilisateur paie sur la page du prestataire, puis revient sur `/app/premium/retour?ref=…`, qui
   **lit le statut en base** toutes les 3 secondes (3 minutes au plus).
5. Le prestataire notifie `payments-webhook/{prestataire}` : l'événement est journalisé
   (`payment_webhook_events`, doublons ignorés), puis le paiement est **relu chez le prestataire**
   (`verifyPayment`) avant `billing.apply_payment_result`.
6. Succès vérifié, montant et devise identiques → `activate_subscription` (une seule fois par
   paiement ; la nouvelle période commence à la fin de la période en cours). Écart → `failed` +
   `requires_review`, aucun abonnement.
7. `payments-reconcile` (pg_cron, toutes les 10 minutes) relit les paiements restés `processing`.
   `run_subscription_maintenance` (toutes les heures) expire les paiements abandonnés et les
   abonnements échus, et envoie les rappels J-7 et J-1 (D9).

États : `pending → processing → succeeded | failed | cancelled | expired`, puis `succeeded → refunded`.
Un état final ne revient jamais en arrière (testé : un échec reçu après un succès est ignoré).

## Brancher CinetPay (quand l'accès sera disponible)

1. Implémenter `PaymentProvider` (`_shared/payments/provider.ts`) dans `_shared/payments/cinetpay.ts`
   à partir de la documentation officielle : `createCheckout`, `parseWebhook` (vérification de la
   signature de notification), `verifyPayment` (relecture du statut côté serveur).
2. Le référencer dans `registry.ts` à la place de l'adaptateur en attente.
3. `supabase secrets set PAYMENT_PROVIDER=cinetpay CINETPAY_…` (noms selon la documentation).
4. Ajouter des tests Deno avec des réponses enregistrées en sandbox, puis un paiement réel de bout en
   bout en sandbox avant de passer le statut à « testée en sandbox ».

## Tests

`supabase/functions/tests/functions.test.ts` (Deno, base réelle) et `tests/sql/07_billing.sql`
couvrent : idempotence, refus du fictif en production, doublon de webhook, écart de montant,
transitions interdites, secret de réconciliation, paiements concurrents (`tests/integration`).
