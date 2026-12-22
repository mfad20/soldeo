# Paiements Premium

## État

| Intégration | Statut | Ce qui manque |
| --- | --- | --- |
| Prestataire fictif (`mock`) | **Simulée** — opérationnelle hors production | — |
| **GeniusPay** (Wave, Orange Money, MTN, Moov, cartes) — prestataire retenu | **Codée et testée contre un faux serveur conforme à la documentation** ; **pas encore testée en sandbox** | Clés sandbox (`pk_sandbox_…`, `sk_sandbox_…`) et secret webhook (`whsec_…`) |
| CinetPay — D8 initial, remplacé par GeniusPay | Abandonné (non codé) | — |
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

## GeniusPay

Source unique : la documentation officielle https://geniuspay.ci/docs/api (lue le 22/12/2026). Code :
`supabase/functions/_shared/payments/geniuspay.ts`.

| Étape | Appel GeniusPay | Garde-fou Soldeo |
| --- | --- | --- |
| Création | `POST /api/v1/merchant/payments` sans `payment_method` (page de checkout hébergée : Wave, Orange, MTN, Moov, carte), `metadata.soldeo_reference`, `success_url` / `error_url` vers `/app/premium/retour` | Montant lu en base ; environnement de la réponse vérifié |
| Notification | Webhook signé `X-Webhook-Signature` = HMAC-SHA256(`timestamp.payload`, `whsec_…`) | Signature, fenêtre de 5 minutes, `X-Webhook-Environment`, doublon (`id` de l'événement) |
| Vérification | `GET /api/v1/merchant/payments/{reference MTX-…}` (référence enregistrée chez nous, jamais celle du webhook) | Montant, devise, référence et `metadata.soldeo_reference` doivent correspondre, sinon « échoué, à vérifier » |
| Rattrapage | Même `GET`, par `payments-reconcile` toutes les 10 minutes | — |

Correspondance des statuts : `pending` → aucun changement, `processing` → en cours, `completed` → réussi,
`failed`, `cancelled`, `expired`, `refunded` → identiques.

Garde-fou de clés : hors production, seules les clés `sk_sandbox_…` sont acceptées ; en production, seules
les clés `sk_live_…`. Une erreur de l'API n'est jamais journalisée avec les clés ni le corps de la requête.

### Mise en service

1. Dans GeniusPay (mode sandbox) : Paramètres → API, récupérer `pk_sandbox_…` et `sk_sandbox_…`.
2. Créer le webhook (tableau de bord, ou `POST /api/v1/merchant/webhooks`) vers
   `https://<ref>.supabase.co/functions/v1/payments-webhook/geniuspay`, événements `payment.success`,
   `payment.failed`, `payment.cancelled`, `payment.expired`, `payment.refunded`. Garder le secret `whsec_…`
   (affiché une seule fois).
3. `supabase secrets set PAYMENT_PROVIDER=geniuspay GENIUSPAY_API_KEY=… GENIUSPAY_API_SECRET=… GENIUSPAY_WEBHOOK_SECRET=…`
4. Faire un paiement sandbox de bout en bout et le « Tester un webhook » de GeniusPay, puis passer le statut à
   « testée en sandbox ». Montant minimum GeniusPay : 200 XOF (nos offres : 1 000 et 10 000).

### Points à confirmer en sandbox

- La signature est vérifiée sur le corps brut reçu. La documentation la décrit sur « json_payload » ; si
  GeniusPay signait une autre sérialisation que le corps envoyé, la vérification échouerait (les
  événements seraient alors ignorés, jamais acceptés à tort), et la réconciliation activerait quand même
  le Premium dans les 10 minutes.
- La page « Statuts » ne cite pas `expired`, que la fiche de l'API mentionne : les deux sont gérés.

## Brancher un autre prestataire

1. Implémenter `PaymentProvider` (`_shared/payments/provider.ts`), sur le modèle de `geniuspay.ts`,
   à partir de la documentation officielle : `createCheckout`, `parseWebhook` (vérification de la
   signature de notification), `verifyPayment` (relecture du statut côté serveur).
2. Le référencer dans `registry.ts` à la place de l'adaptateur en attente.
3. `supabase secrets set PAYMENT_PROVIDER=<nom> …` (noms selon la documentation).
4. Ajouter des tests Deno avec des réponses enregistrées en sandbox, puis un paiement réel de bout en
   bout en sandbox avant de passer le statut à « testée en sandbox ».

## Tests

`supabase/functions/tests/functions.test.ts` (Deno, base réelle) et `tests/sql/07_billing.sql`
couvrent : idempotence, refus du fictif en production, doublon de webhook, écart de montant,
transitions interdites, secret de réconciliation, paiements concurrents (`tests/integration`).
