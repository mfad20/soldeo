-- Dépenses : scénarios 6 à 8 et 13, répartition égale avec reste (D5),
-- parts personnalisées, remplacement (D6), droits.
begin;
set search_path = public, tap, extensions;
select no_plan();

select tests.create_user('2250701000021', 'A') as ua \gset
select tests.create_user('2250701000022', 'B') as ub \gset
select tests.create_user('2250701000023', 'C') as uc \gset
select tests.create_user('2250701000024', 'D') as ud \gset

-- Scénario 6 : groupe de 4 membres.
select tests.as_user(:'ua');
select (create_group('Voyage Assinie', 'XOF', 'grp-exp-0001')).id as g \gset
select create_invitation(:'g') ->> 'token' as t1 \gset
select create_invitation(:'g') ->> 'token' as t2 \gset
select create_invitation(:'g') ->> 'token' as t3 \gset
select tests.as_postgres();
select tests.as_user(:'ub'); select accept_invitation(:'t1'); select tests.as_postgres();
select tests.as_user(:'uc'); select accept_invitation(:'t2'); select tests.as_postgres();
select tests.as_user(:'ud'); select accept_invitation(:'t3'); select tests.as_postgres();
select id as ma from group_members where user_id = :'ua' \gset
select id as mb from group_members where user_id = :'ub' \gset
select id as mc from group_members where user_id = :'uc' \gset
select id as md from group_members where user_id = :'ud' \gset
-- Dans une seule transaction, now() est identique : on étale les dates d'entrée.
update group_members set joined_at = now() - interval '4 hours' where id = :'ma';
update group_members set joined_at = now() - interval '3 hours' where id = :'mb';
update group_members set joined_at = now() - interval '2 hours' where id = :'mc';
update group_members set joined_at = now() - interval '1 hours' where id = :'md';

-- Scénarios 7 et 8 : dépense de 40 000 payée par A, parts de 10 000.
select tests.as_user(:'ua');
select (create_expense(:'g', 'Location villa', 40000, :'ma', current_date, 'equal', 'exp-key-0001',
                       p_participants => array[:'ma', :'mb', :'mc', :'md']::uuid[], p_category => 'housing')).id as e1 \gset
set constraints all immediate; set constraints all deferred;
select is((select array_agg(share_amount order by share_amount) from expense_splits where expense_id = :'e1'),
          array[10000, 10000, 10000, 10000]::bigint[], 'Parts de 10 000 chacune');
select is((select net from group_member_balances where member_id = :'ma'), 30000::bigint, 'A doit recevoir 30 000');
select is((select net from group_member_balances where member_id = :'mb'), -10000::bigint, 'B doit 10 000');
select is((select sum(net)::bigint from group_member_balances where group_id = :'g'), 0::bigint, 'Somme des soldes = 0');
select is((create_expense(:'g', 'Location villa', 40000, :'ma', current_date, 'equal', 'exp-key-0001',
                          p_participants => array[:'ma', :'mb', :'mc', :'md']::uuid[])).id, :'e1'::uuid, 'Création idempotente');
select is((select count(*)::int from expenses), 1, 'Une seule dépense');

-- D5 : 10 000 à 3 → 3 334 + 3 333 + 3 333, le FCFA restant au premier entré.
select (create_expense(:'g', 'Taxi', 10000, :'mb', current_date, 'equal', 'exp-key-0002',
                       p_participants => array[:'mc', :'mb', :'ma']::uuid[])).id as e2 \gset
select is((select share_amount from expense_splits where expense_id = :'e2' and member_id = :'ma'), 3334::bigint, 'A (premier entré) : 3 334');
select is((select sum(share_amount)::bigint from expense_splits where expense_id = :'e2'), 10000::bigint, 'Somme exacte');
select is((select array_agg(share_amount order by share_amount) from compute_equal_split(10, array[:'ma', :'mb', :'mc']::uuid[])),
          array[3, 3, 4]::bigint[], '10 à 3 : 4 + 3 + 3');

-- Parts personnalisées.
select (create_expense(:'g', 'Courses', 9000, :'mc', current_date, 'custom', 'exp-key-0003',
                       p_custom_shares => jsonb_build_array(jsonb_build_object('member_id', :'mc', 'amount', 1000),
                                                            jsonb_build_object('member_id', :'md', 'amount', 8000)))).id as e3 \gset
select is((select share_amount from expense_splits where expense_id = :'e3' and member_id = :'md'), 8000::bigint, 'Part personnalisée');
select throws_ok(format($$ select create_expense(%L, 'X', 9000, %L, current_date, 'custom', 'exp-key-0004',
                          p_custom_shares => '[{"member_id": "%s", "amount": 5000}]') $$, :'g', :'mc', :'mc'),
                 'P0001', 'SOLDEO_SHARES_SUM_MISMATCH', 'Somme des parts ≠ montant refusée');
select throws_ok(format($$ select create_expense(%L, 'X', 9000, %L, current_date, 'custom', 'exp-key-0005',
                          p_custom_shares => '[{"member_id": "%s", "amount": 8999.5}, {"member_id": "%s", "amount": 0.5}]') $$,
                        :'g', :'mc', :'mc', :'md'),
                 'P0001', 'SOLDEO_INVALID_SHARE', 'Part décimale refusée');
select throws_ok(format($$ select create_expense(%L, 'X', 9000, %L, current_date, 'equal', 'exp-key-0006',
                          p_participants => array[%L, %L]::uuid[]) $$, :'g', :'mc', :'mc', :'mc'),
                 'P0001', 'SOLDEO_DUPLICATE_PARTICIPANT', 'Participant en double refusé');
select throws_ok(format($$ select create_expense(%L, 'X', 0, %L, current_date, 'equal', 'exp-key-0007',
                          p_participants => array[%L]::uuid[]) $$, :'g', :'mc', :'mc'),
                 'P0001', 'SOLDEO_INVALID_AMOUNT', 'Montant nul refusé');

-- La somme des parts est imposée par une contrainte différée, même hors fonction.
select tests.as_postgres();
select throws_ok(format($$ insert into expense_splits (expense_id, member_id, share_amount) values (%L, %L, 1);
                           set constraints all immediate $$, :'e3', :'ma'),
                 'P0001', 'SOLDEO_SPLITS_SUM_MISMATCH', 'Somme des parts vérifiée en fin de transaction');

-- Groupe étranger : un membre d'un autre groupe est refusé.
select tests.create_user('2250701000025', 'E') as ue \gset
select tests.as_user(:'ue');
select (create_group('Autre', 'XOF', 'grp-exp-0002')).id as g2 \gset
select id as me from group_members where group_id = :'g2' \gset
select throws_ok(format($$ select create_expense(%L, 'X', 100, %L, current_date, 'equal', 'exp-key-0008',
                          p_participants => array[%L]::uuid[]) $$, :'g', :'me', :'me'),
                 'P0001', 'SOLDEO_GROUP_NOT_FOUND', 'Non-membre : dépense refusée');
select throws_ok(format($$ select create_expense(%L, 'X', 100, %L, current_date, 'equal', 'exp-key-0009',
                          p_participants => array[%L, %L]::uuid[]) $$, :'g2', :'me', :'me', :'ma'),
                 'P0001', 'SOLDEO_MEMBER_NOT_IN_GROUP', 'Membre d''un autre groupe refusé comme participant');
select is((select count(*)::int from expenses), 0, 'E ne voit aucune dépense du groupe de A');
select tests.as_postgres();

-- Droits d'annulation : auteur ou administrateur.
select tests.as_user(:'ud');
select throws_ok(format($$ select cancel_expense(%L, 'Pas d''accord') $$, :'e1'), 'P0001', 'SOLDEO_EXPENSE_FORBIDDEN',
                 'Un membre non auteur ne peut pas annuler');
select tests.as_postgres();

-- Scénario 13 : dépense annulée exclue des soldes.
select tests.as_user(:'ua');
select is((cancel_expense(:'e2', 'Taxi remboursé par l''hôtel')).status::text, 'cancelled', 'L''auteur annule');
select tests.as_postgres();
select is((select net from group_member_balances where member_id = :'mb'), -10000::bigint, 'Dépense annulée exclue');
select is((select sum(net)::bigint from group_member_balances where group_id = :'g'), 0::bigint, 'Somme toujours nulle');

-- Remplacement (D6) et conflit de version.
select tests.as_user(:'ua');
select (replace_expense(:'e1', 1, 'Location villa', 48000, :'ma', current_date, 'equal', 'exp-key-0010',
                        p_participants => array[:'ma', :'mb', :'mc', :'md']::uuid[])).id as e1b \gset
select is((select count(*)::int from expenses where status = 'active' and (id = :'e1' or replaces_expense_id = :'e1')), 1,
          'Une seule version active après modification');
select is((select net from group_member_balances where member_id = :'mb'), -12000::bigint, 'Soldes recalculés après modification');
select throws_ok(format($$ select replace_expense(%L, 1, 'X', 100, %L, current_date, 'equal', 'exp-key-0011',
                          p_participants => array[%L]::uuid[]) $$, :'e1', :'ma', :'ma'),
                 'P0001', 'SOLDEO_EXPENSE_CANCELLED', 'Ancienne version non modifiable');
select throws_ok(format($$ select replace_expense(%L, 7, 'X', 100, %L, current_date, 'equal', 'exp-key-0012',
                          p_participants => array[%L]::uuid[]) $$, :'e1b', :'ma', :'ma'),
                 'P0001', 'SOLDEO_VERSION_CONFLICT', 'Version attendue périmée refusée');

-- Écriture directe interdite.
select throws_ok(format($$ update expenses set amount = 1 where id = %L $$, :'e1b'), '42501', null, 'UPDATE direct refusé');
select tests.as_postgres();

-- Notifications de dépense : participants informés, auteur exclu.
select ok(exists (select 1 from notifications where user_id = :'ub' and type = 'expense.created'), 'B notifié');
select ok(not exists (select 1 from notifications where user_id = :'ua' and type = 'expense.created'), 'L''auteur n''est pas notifié');

-- Groupe à 10 participants : 100 001 → 1 part de 10 001, 9 parts de 10 000.
select tests.as_user(:'ua');
select (create_group('Dix', 'XOF', 'grp-exp-0010')).id as g10 \gset
select id as a10 from group_members where group_id = :'g10' \gset
select array_agg((add_placeholder_member(:'g10', 'P' || i)).id) as ids10 from generate_series(1, 9) i \gset
select (create_expense(:'g10', 'Mariage', 100001, :'a10', current_date, 'equal', 'exp-key-0013',
                       p_participants => array_prepend(:'a10'::uuid, :'ids10'::uuid[]))).id as e10 \gset
select is((select count(*)::int from expense_splits where expense_id = :'e10' and share_amount = 10001), 1, '10 participants : une part de 10 001');
select is((select sum(share_amount)::bigint from expense_splits where expense_id = :'e10'), 100001::bigint, '10 participants : somme exacte');
select tests.as_postgres();

set constraints all immediate;
select pass('Toutes les dépenses respectent la somme des parts');
select * from finish();
rollback;
