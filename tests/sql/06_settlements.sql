-- Règlements et soldes : scénarios 9 et 10, plafonds (D4), confirmation (D3),
-- déclarations croisées, propositions de remboursement.
begin;
set search_path = public, tap, extensions;
select no_plan();

select tests.create_user('2250701000031', 'A') as ua \gset
select tests.create_user('2250701000032', 'B') as ub \gset
select tests.create_user('2250701000033', 'C') as uc \gset
select tests.create_user('2250701000034', 'D') as ud \gset
select tests.create_user('2250701000035', 'X') as ux \gset

select tests.as_user(:'ua');
select (create_group('Exemple CDC', 'XOF', 'grp-set-0001')).id as g \gset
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
-- Ordre d'entrée réaliste (départage fixe : date d'entrée puis identifiant).
update group_members set joined_at = now() - interval '4 hours' where id = :'ma';
update group_members set joined_at = now() - interval '3 hours' where id = :'mb';
update group_members set joined_at = now() - interval '2 hours' where id = :'mc';
update group_members set joined_at = now() - interval '1 hours' where id = :'md';

-- Exemple du cahier des charges : A +20 000, B +10 000, C −15 000, D −15 000.
select tests.as_user(:'ua');
select create_expense(:'g', 'Courses', 40000, :'ma', current_date, 'equal', 'set-exp-0001',
                      p_participants => array[:'ma', :'mb', :'mc', :'md']::uuid[]);
select create_expense(:'g', 'Restaurant', 20000, :'mb', current_date, 'custom', 'set-exp-0002',
                      p_custom_shares => jsonb_build_array(jsonb_build_object('member_id', :'ma', 'amount', 10000),
                                                           jsonb_build_object('member_id', :'mc', 'amount', 5000),
                                                           jsonb_build_object('member_id', :'md', 'amount', 5000)));
select is((select array_agg(net order by display_name) from get_group_balances(:'g')),
          array[20000, 10000, -15000, -15000]::bigint[], 'Soldes de l''exemple');
select set_eq(format($$ select from_member_id, to_member_id, amount from suggest_settlements(%L) $$, :'g'),
              format($$ values (%L::uuid, %L::uuid, 15000::bigint), (%L, %L, 5000), (%L, %L, 10000) $$,
                     :'mc', :'ma', :'md', :'ma', :'md', :'mb'),
              'Propositions : C→A 15 000, D→A 5 000, D→B 10 000');
select is((select count(*)::int from group_settlements), 0, 'Les propositions n''exécutent rien');
select tests.as_postgres();

-- D4 : plafond.
select tests.as_user(:'uc');
select throws_ok(format($$ select record_settlement(%L, %L, %L, 15001, current_date, 'set-key-0001') $$, :'g', :'mc', :'ma'),
                 'P0001', 'SOLDEO_SETTLEMENT_EXCEEDS_BALANCE', 'Règlement supérieur à la dette nette refusé');
select throws_ok(format($$ select record_settlement(%L, %L, %L, 1000, current_date, 'set-key-0002') $$, :'g', :'mc', :'md'),
                 'P0001', 'SOLDEO_SETTLEMENT_EXCEEDS_BALANCE', 'Règlement vers un débiteur refusé');
select tests.as_postgres();

-- D3 : déclaré par le payeur → en attente ; soldes inchangés jusqu'à confirmation.
select tests.as_user(:'ud');
select (record_settlement(:'g', :'md', :'mb', 10000, current_date, 'set-key-0003')).id as s1 \gset
select is((select status::text from group_settlements where id = :'s1'), 'pending_confirmation', 'En attente de confirmation');
select is((select net from group_member_balances where member_id = :'md'), -15000::bigint, 'Solde inchangé avant confirmation');
select throws_ok(format($$ select confirm_settlement(%L) $$, :'s1'), 'P0001', 'SOLDEO_SETTLEMENT_FORBIDDEN',
                 'Le payeur ne confirme pas lui-même');
select tests.as_postgres();
select tests.as_user(:'ub');
select is((confirm_settlement(:'s1')).status::text, 'confirmed', 'Le bénéficiaire confirme');
-- Scénarios 9 et 10 : soldes recalculés.
select is((select net from group_member_balances where member_id = :'md'), -5000::bigint, 'D doit encore 5 000');
select is((select net from group_member_balances where member_id = :'mb'), 0::bigint, 'B est soldé');
select is((select sum(net)::bigint from group_member_balances where group_id = :'g'), 0::bigint, 'Somme nulle après règlement');
select is((select count(*)::int from expenses where group_id = :'g'), 2, 'Un règlement n''est pas une dépense');
select tests.as_postgres();

-- Déclaré par le bénéficiaire → confirmé d'office.
select tests.as_user(:'ua');
select (record_settlement(:'g', :'mc', :'ma', 15000, current_date, 'set-key-0004')).status::text as st \gset
select is(:'st'::text, 'confirmed', 'Déclaré par le bénéficiaire : confirmé');
select tests.as_postgres();

-- Déclarations croisées : un seul règlement compté.
select tests.as_user(:'ud');
select (record_settlement(:'g', :'md', :'ma', 5000, current_date, 'set-key-0005')).id as s2 \gset
select (record_settlement(:'g', :'md', :'ma', 4000, current_date, 'set-key-0006')).id as s3 \gset
select tests.as_postgres();
select tests.as_user(:'ua');
select throws_ok(format($$ select record_settlement(%L, %L, %L, 5000, current_date, 'set-key-0007') $$, :'g', :'md', :'ma'),
                 'P0001', 'SOLDEO_SETTLEMENT_DUPLICATE', 'Déclaration identique en attente signalée');
select lives_ok(format($$ select confirm_settlement(%L) $$, :'s2'), 'Le bénéficiaire confirme la déclaration existante');
-- Plafond revérifié à la confirmation.
select throws_ok(format($$ select confirm_settlement(%L) $$, :'s3'), 'P0001', 'SOLDEO_SETTLEMENT_EXCEEDS_BALANCE',
                 'Confirmation refusée si les soldes ont changé');
select lives_ok(format($$ select reject_settlement(%L, 'Déjà réglé') $$, :'s3'), 'Refus du règlement');
select is((select array_agg(net) filter (where net <> 0) from get_group_balances(:'g')), null::bigint[], 'Tout le monde est soldé');
select is((select count(*)::int from suggest_settlements(:'g')), 0, 'Plus aucune proposition');

-- Annulation d'un règlement confirmé : le solde revient.
select lives_ok(format($$ select cancel_settlement(%L, 'Erreur de montant') $$, :'s2'), 'Bénéficiaire annule un règlement confirmé');
select is((select net from group_member_balances where member_id = :'md'), -5000::bigint, 'Solde rétabli après annulation');
select tests.as_postgres();

-- Un tiers ne déclare pas pour d'autres ; un extérieur n'a aucun accès.
select tests.as_user(:'ub');
select throws_ok(format($$ select record_settlement(%L, %L, %L, 1000, current_date, 'set-key-0008') $$, :'g', :'md', :'ma'),
                 'P0001', 'SOLDEO_SETTLEMENT_FORBIDDEN', 'Un tiers ne déclare pas un règlement');
select tests.as_postgres();
select tests.as_user(:'ux');
select is((select count(*)::int from group_settlements), 0, 'Extérieur : aucun règlement lisible');
select is((select count(*)::int from group_member_balances), 0, 'Extérieur : aucun solde lisible');
select throws_ok(format($$ select * from suggest_settlements(%L) $$, :'g'), 'P0001', 'SOLDEO_GROUP_NOT_FOUND', 'Extérieur : aucune proposition');
select tests.as_postgres();

-- Départ refusé tant que le solde n'est pas nul.
select tests.as_user(:'ud');
select throws_ok(format($$ select leave_group(%L) $$, :'g'), 'P0001', 'SOLDEO_MEMBER_BALANCE_NOT_ZERO', 'Départ refusé avec un solde');
select tests.as_postgres();

-- Membre non inscrit : l'administrateur agit pour lui.
select tests.as_user(:'ua');
select (add_placeholder_member(:'g', 'Paul')).id as mp \gset
select create_expense(:'g', 'Essence', 6000, :'mp', current_date, 'equal', 'set-exp-0003', p_participants => array[:'md', :'mp']::uuid[]);
select is((record_settlement(:'g', :'md', :'mp', 3000, current_date, 'set-key-0009')).status::text, 'confirmed',
          'L''admin confirme pour un membre non inscrit');
select tests.as_postgres();

-- Minimum exact de virements : soldes {+1, +2, −3, +4, +5, −9} → 2 sous-ensembles nuls → 4 virements.
select tests.as_user(:'ua');
select (create_group('Optimal', 'XOF', 'grp-set-0002')).id as go \gset
select array_agg((add_placeholder_member(:'go', 'P' || i)).id order by i) as p from generate_series(1, 6) i \gset
select create_expense(:'go', 'e1', 1, (:'p'::uuid[])[1], current_date, 'custom', 'opt-exp-0001',
                      p_custom_shares => jsonb_build_array(jsonb_build_object('member_id', (:'p'::uuid[])[3], 'amount', 1)));
select create_expense(:'go', 'e2', 2, (:'p'::uuid[])[2], current_date, 'custom', 'opt-exp-0002',
                      p_custom_shares => jsonb_build_array(jsonb_build_object('member_id', (:'p'::uuid[])[3], 'amount', 2)));
select create_expense(:'go', 'e3', 4, (:'p'::uuid[])[4], current_date, 'custom', 'opt-exp-0003',
                      p_custom_shares => jsonb_build_array(jsonb_build_object('member_id', (:'p'::uuid[])[6], 'amount', 4)));
select create_expense(:'go', 'e4', 5, (:'p'::uuid[])[5], current_date, 'custom', 'opt-exp-0004',
                      p_custom_shares => jsonb_build_array(jsonb_build_object('member_id', (:'p'::uuid[])[6], 'amount', 5)));
select is((select count(*)::int from suggest_settlements(:'go')), 4, 'Minimum exact : 4 virements');
select is((select count(*)::int from (
             select b.member_id, b.net
                    + coalesce((select sum(s.amount) from suggest_settlements(:'go') s where s.from_member_id = b.member_id), 0)
                    - coalesce((select sum(s.amount) from suggest_settlements(:'go') s where s.to_member_id = b.member_id), 0) as after
               from group_member_balances b where b.group_id = :'go') x where after <> 0), 0,
          'Les propositions soldent tout le monde');
select tests.as_postgres();

set constraints all immediate;
select pass('Contraintes différées respectées');
select * from finish();
rollback;
