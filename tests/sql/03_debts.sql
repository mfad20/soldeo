-- Dettes personnelles : scénarios 2 à 5 et 12 du cahier des charges, idempotence,
-- contrepassation, remplacement, annulation, limites du plan gratuit.
begin;
set search_path = public, tap, extensions;
select no_plan();

select tests.create_user('2250701000001', 'Awa') as awa \gset
select tests.create_user('2250701000002', 'Yao') as yao \gset

select tests.as_user(:'awa');

-- Scénario 2 : prêt de 20 000 FCFA.
select (create_debt('lent', 20000, 'XOF', current_date - 10, 'debt-key-0001',
                    p_new_contact_name => 'Kouassi', p_new_contact_phone => '+2250707070707',
                    p_reason => 'Loyer', p_due_on => current_date + 20)).id as d1 \gset
select is((select remaining_amount from debt_balances where debt_id = :'d1'), 20000::bigint, 'Prêt de 20 000 créé');
select is((select display_status from debt_balances where debt_id = :'d1'), 'ongoing', 'Statut en cours');

-- Idempotence : même clé → même dette.
select is((create_debt('lent', 20000, 'XOF', current_date - 10, 'debt-key-0001', p_new_contact_name => 'Kouassi')).id,
          :'d1'::uuid, 'Un appel rejoué renvoie la dette déjà créée');
select is((select count(*)::int from debts), 1, 'Une seule dette après rejeu');
select is((select count(*)::int from contacts), 1, 'Contact créé une fois');

-- Scénarios 3 et 4 : remboursement de 5 000, restant 15 000.
select is((record_debt_repayment(:'d1', 5000, current_date, 'rep-key-0001') ->> 'remaining')::bigint, 15000::bigint,
          'Remboursement de 5 000 : restant 15 000');
select is((record_debt_repayment(:'d1', 5000, current_date, 'rep-key-0001') ->> 'replayed')::boolean, true,
          'Remboursement rejoué : aucun doublon');
select is((select remaining_amount from debt_balances where debt_id = :'d1'), 15000::bigint, 'Restant toujours 15 000');

-- Scénario 5 : refus au-delà du restant.
select throws_ok(format($$ select record_debt_repayment(%L, 15001, current_date, 'rep-key-0002') $$, :'d1'),
                 'P0001', 'SOLDEO_REPAYMENT_EXCEEDS_REMAINING', 'Remboursement de 15 001 refusé');
select throws_ok(format($$ select record_debt_repayment(%L, 0, current_date, 'rep-key-0003') $$, :'d1'),
                 'P0001', 'SOLDEO_INVALID_AMOUNT', 'Montant nul refusé');
select throws_ok(format($$ select record_debt_repayment(%L, 100, current_date + 1, 'rep-key-0004') $$, :'d1'),
                 'P0001', 'SOLDEO_INVALID_DATE', 'Date future refusée');
select throws_ok(format($$ select record_debt_repayment(%L, 100, current_date - 11, 'rep-key-0005') $$, :'d1'),
                 'P0001', 'SOLDEO_INVALID_DATE', 'Date antérieure à la dette refusée');

-- Contrepassation.
select (record_debt_repayment(:'d1', 3000, current_date, 'rep-key-0006') ->> 'repayment_id') as r2 \gset
select is((reverse_debt_repayment(:'r2', 'Saisie en double') ->> 'remaining')::bigint, 15000::bigint,
          'Contrepassation : restant rétabli');
select is((select status::text from debt_repayments where id = :'r2'), 'reversed', 'La ligne d''origine reste visible');
select throws_ok(format($$ select reverse_debt_repayment(%L, 'encore') $$, :'r2'),
                 'P0001', 'SOLDEO_REPAYMENT_ALREADY_REVERSED', 'Double contrepassation refusée');

-- Modification : montant figé dès qu'un remboursement valide existe.
select throws_ok(format($$ select update_debt_details(%L, 1, (select contact_id from debts where id = %L), 30000) $$, :'d1', :'d1'),
                 'P0001', 'SOLDEO_DEBT_HAS_REPAYMENTS', 'Montant non modifiable après remboursement');
select is((update_debt_details(:'d1', 1, (select contact_id from debts where id = :'d1'), 20000, 'Loyer de mars')).version,
          2, 'Motif modifié, version incrémentée');
select throws_ok(format($$ select update_debt_details(%L, 1, (select contact_id from debts where id = %L), 20000) $$, :'d1', :'d1'),
                 'P0001', 'SOLDEO_VERSION_CONFLICT', 'Version périmée refusée');

-- Remplacement (D6).
select throws_ok(format($$ select replace_debt(%L, 2, 4000, 'Erreur de saisie', 'debt-key-0002') $$, :'d1'),
                 'P0001', 'SOLDEO_AMOUNT_BELOW_REPAID', 'Nouveau montant < déjà remboursé refusé');
select (replace_debt(:'d1', 2, 25000, 'Erreur de saisie', 'debt-key-0002')).id as d2 \gset
select is((select lifecycle_status::text from debts where id = :'d1'), 'cancelled', 'Ancienne dette annulée');
select is((select remaining_amount from debt_balances where debt_id = :'d2'), 20000::bigint,
          'Nouvelle dette : 25 000 − 5 000 reportés');
select is((select replaces_debt_id from debts where id = :'d2'), :'d1'::uuid, 'Lien de remplacement');
select is((select count(*)::int from debt_balances where lifecycle_status = 'active'), 1, 'Une seule version active');
select throws_ok(format($$ select record_debt_repayment(%L, 100, current_date, 'rep-key-0007') $$, :'d1'),
                 'P0001', 'SOLDEO_DEBT_CANCELLED', 'Remboursement sur dette annulée refusé');

-- Remboursement total puis refus.
select is((record_debt_repayment(:'d2', 20000, current_date, 'rep-key-0008') ->> 'remaining')::bigint, 0::bigint, 'Dette soldée');
select is((select display_status from debt_balances where debt_id = :'d2'), 'repaid', 'Statut remboursée');
select throws_ok(format($$ select record_debt_repayment(%L, 1, current_date, 'rep-key-0009') $$, :'d2'),
                 'P0001', 'SOLDEO_DEBT_ALREADY_REPAID', 'Dette déjà soldée');

-- Statut « en retard » calculé à la lecture.
select (create_debt('borrowed', 7000, 'XOF', current_date - 30, 'debt-key-0003', p_new_contact_name => 'Fanta',
                    p_due_on => current_date - 1)).id as d3 \gset
select is((select display_status from debt_balances where debt_id = :'d3'), 'overdue', 'Statut en retard');
select throws_ok($$ select create_debt('lent', 1000, 'XOF', current_date, 'debt-key-0004', p_new_contact_name => 'X',
                                       p_due_on => current_date - 1) $$,
                 'P0001', 'SOLDEO_DUE_BEFORE_DATE', 'Échéance avant la date refusée');
select throws_ok($$ select create_debt('lent', 1000000000001, 'XOF', current_date, 'debt-key-0005', p_new_contact_name => 'X') $$,
                 'P0001', 'SOLDEO_INVALID_AMOUNT', 'Montant au-delà du plafond refusé');
select throws_ok($$ select create_debt('lent', 1000, 'EUR', current_date, 'debt-key-0006', p_new_contact_name => 'X') $$,
                 'P0001', 'SOLDEO_INVALID_CURRENCY', 'Devise inconnue refusée');
select throws_ok($$ select create_debt('lent', 1000, 'XOF', current_date, 'short') $$,
                 'P0001', 'SOLDEO_IDEMPOTENCY_KEY_REQUIRED', 'Clé d''idempotence obligatoire');

-- Annulation.
select is((cancel_debt(:'d3', 'Erreur')).lifecycle_status::text, 'cancelled', 'Annulation explicite');
select throws_ok(format($$ select cancel_debt(%L, 'x') $$, :'d2'), 'P0001', 'SOLDEO_REASON_REQUIRED', 'Motif obligatoire');

-- Écriture directe interdite.
select throws_ok($$ insert into debts (owner_id, direction, contact_id, counterparty_name, principal_amount, currency, occurred_on, idempotency_key)
                    select auth.uid(), 'lent', id, 'X', 1, 'XOF', current_date, 'direct-0001' from contacts limit 1 $$,
                 '42501', null, 'INSERT direct refusé');
select throws_ok($$ update debt_repayments set amount = 1 $$, '42501', null, 'UPDATE direct refusé');
select throws_ok($$ delete from debt_repayments $$, '42501', null, 'DELETE direct refusé');

-- Scénario 12 : un non-propriétaire ne voit ni ne modifie la dette.
select tests.as_postgres();
select id as awa_contact from contacts where owner_id = :'awa' limit 1 \gset
select tests.as_user(:'yao');
select is((select count(*)::int from debts), 0, 'Yao ne voit aucune dette d''Awa');
select is((select count(*)::int from debt_balances), 0, 'Ni via la vue des soldes');
select is((select count(*)::int from contacts), 0, 'Ni ses contacts');
select throws_ok(format($$ select record_debt_repayment(%L, 100, current_date, 'yao-key-0001') $$, :'d2'),
                 'P0001', 'SOLDEO_DEBT_NOT_FOUND', 'Remboursement par un tiers refusé');
select throws_ok(format($$ select cancel_debt(%L, 'Piratage') $$, :'d2'),
                 'P0001', 'SOLDEO_DEBT_NOT_FOUND', 'Annulation par un tiers refusée');
select throws_ok(format($$ select create_debt('lent', 100, 'XOF', current_date, 'yao-key-0002', p_contact_id => %L) $$,
                        :'awa_contact'),
                 'P0001', 'SOLDEO_CONTACT_NOT_FOUND', 'Contact d''autrui inutilisable');

-- Limite de l'offre gratuite : 10 dettes actives.
select tests.as_postgres();
select tests.as_user(:'yao');
select count(create_debt('lent', 100, 'XOF', current_date, 'limit-key-' || lpad(g::text, 4, '0'), p_new_contact_name => 'C' || g))
  from generate_series(1, 10) g;
select throws_ok($$ select create_debt('lent', 100, 'XOF', current_date, 'limit-key-0011', p_new_contact_name => 'C11') $$,
                 'P0001', 'SOLDEO_PLAN_LIMIT_DEBTS', '11e dette active refusée en gratuit');
select tests.as_postgres();
select tests.grant_premium(:'yao');
select tests.as_user(:'yao');
select lives_ok($$ select create_debt('lent', 100, 'XOF', current_date, 'limit-key-0011', p_new_contact_name => 'C11') $$,
                'Premium : limite levée');
select tests.as_postgres();

select * from finish();
rollback;
