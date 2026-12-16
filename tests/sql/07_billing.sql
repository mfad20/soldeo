-- Paiements et abonnements : machine d'états, rejeu, écart de montant, activation unique.
begin;
set search_path = public, tap, extensions;
select no_plan();

select tests.create_user('2250701000041', 'Awa') as awa \gset

select tests.as_user(:'awa');
select is(get_my_entitlements() ->> 'plan_code', 'free', 'Plan gratuit par défaut');
select is((get_my_entitlements() -> 'limits' ->> 'active_debts')::int, 10, 'Limite de 10 dettes actives');
select throws_ok($$ select export_debts() $$, 'P0001', 'SOLDEO_PLAN_EXPORT_PREMIUM', 'Export réservé au Premium');
select tests.as_postgres();

-- Rôle serveur : création de l'intention (montant lu en base).
set local role service_role;
select (billing.create_payment_intent(:'awa', 'premium_monthly', 'pay-key-0001', 'mock')).* \gset pay_
select is(:'pay_amount'::bigint, 1000::bigint, 'Montant lu dans le plan');
select is((billing.create_payment_intent(:'awa', 'premium_monthly', 'pay-key-0001', 'mock')).id, :'pay_id'::uuid,
          'Intention idempotente');
select throws_ok($$ select billing.create_payment_intent(gen_random_uuid(), 'premium_monthly', 'pay-key-0002', 'mock') $$,
                 'P0001', 'SOLDEO_PROFILE_NOT_FOUND', 'Utilisateur inconnu refusé');
select throws_ok(format($$ select billing.create_payment_intent(%L, 'free', 'pay-key-0003', 'mock') $$, :'awa'),
                 'P0001', 'SOLDEO_PLAN_NOT_FOUND', 'Le plan gratuit ne se paie pas');

select is((billing.mark_payment_processing(:'pay_id', 'MOCK-TX-1', 'https://pay.example/1')).status::text, 'processing', 'Paiement en cours');

-- Écart de montant : échec, revue manuelle, aucun abonnement.
select (billing.create_payment_intent(:'awa', 'premium_monthly', 'pay-key-0004', 'mock')).id as pay2 \gset
select billing.mark_payment_processing(:'pay2', 'MOCK-TX-2', 'https://pay.example/2');
select is((billing.apply_payment_result(:'pay2', 'succeeded', 500, 'XOF', 'MOCK-TX-2') ->> 'requires_review')::boolean, true,
          'Montant différent : revue manuelle');
select is((select count(*)::int from billing.subscriptions where payment_id = :'pay2'), 0, 'Aucun abonnement sur écart');

-- Succès vérifié : activation ; webhook en double sans effet.
select is((billing.apply_payment_result(:'pay_id', 'succeeded', 1000, 'XOF', 'MOCK-TX-1') ->> 'changed')::boolean, true, 'Succès appliqué');
select is((billing.apply_payment_result(:'pay_id', 'succeeded', 1000, 'XOF', 'MOCK-TX-1') ->> 'changed')::boolean, false, 'Rejeu sans effet');
select is((billing.apply_payment_result(:'pay_id', 'failed', 1000, 'XOF', 'MOCK-TX-1') ->> 'reason'), 'transition_not_allowed',
          'Un état final ne revient pas en arrière');
select is((select count(*)::int from billing.subscriptions where payment_id = :'pay_id'), 1, 'Une seule activation');

-- Deuxième paiement : la période démarre à la fin de la première.
select (billing.create_payment_intent(:'awa', 'premium_monthly', 'pay-key-0005', 'mock')).id as pay3 \gset
select billing.apply_payment_result(:'pay3', 'succeeded', 1000, 'XOF', 'MOCK-TX-3');
select is((select starts_at from billing.subscriptions where payment_id = :'pay3'),
          (select expires_at from billing.subscriptions where payment_id = :'pay_id'), 'Prolongation à la suite');

-- Webhooks : événement unique.
select is((billing.record_webhook_event('mock', 'evt-1', 'payment', '\x01', true, :'pay_internal_reference') ->> 'duplicate')::boolean,
          false, 'Premier webhook enregistré');
select is((billing.record_webhook_event('mock', 'evt-1', 'payment', '\x01', true, :'pay_internal_reference') ->> 'duplicate')::boolean,
          true, 'Webhook en double détecté');
reset role;

select tests.as_user(:'awa');
select is(get_my_entitlements() ->> 'plan_code', 'premium_monthly', 'Premium actif');
select lives_ok($$ select export_debts() $$, 'Export autorisé en Premium');
select is(jsonb_array_length(get_my_billing_status() -> 'payments'), 3, 'Historique des paiements visible');
select is(get_my_payment(:'pay_internal_reference') ->> 'status', 'succeeded', 'Page de retour : statut lu sur le serveur');
select throws_ok($$ select * from billing.payments $$, '42501', null, 'Table des paiements inaccessible');
select tests.as_postgres();

select * from finish();
rollback;
