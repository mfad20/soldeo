-- Suppression de compte : dettes privées effacées, soldes des autres membres intacts.
begin;
set search_path = public, tap, extensions;
select no_plan();

select tests.create_user('2250701000061', 'Awa') as awa \gset
select tests.create_user('2250701000062', 'Yao') as yao \gset
select tests.as_user(:'awa');
select create_debt('lent', 1000, 'XOF', current_date, 'del-key-0001', p_new_contact_name => 'K');
select (create_group('G', 'XOF', 'del-grp-0001')).id as g \gset
select create_invitation(:'g') ->> 'token' as t \gset
select tests.as_postgres();
select tests.as_user(:'yao'); select accept_invitation(:'t'); select tests.as_postgres();
select id as ma from group_members where user_id = :'awa' \gset
select id as my from group_members where user_id = :'yao' \gset
select tests.as_user(:'awa');
select create_expense(:'g', 'Repas', 10000, :'ma', current_date, 'equal', 'del-exp-0001', p_participants => array[:'ma', :'my']::uuid[]);
select tests.as_postgres();

select lives_ok(format($$ select app_private.delete_account(%L) $$, :'awa'), 'Suppression du compte');
select is((select count(*)::int from debts where owner_id = :'awa'), 0, 'Dettes privées effacées');
select is((select display_name from group_members where id = :'ma'), 'Membre supprimé', 'Membre anonymisé');
select is((select role::text from group_members where id = :'my'), 'admin', 'L''administration est transmise');
select is((select net from group_member_balances where member_id = :'my'), -5000::bigint, 'Solde de Yao intact');
select is((select phone_e164 from profiles where id = :'awa'), null, 'Numéro effacé');
set constraints all immediate;
select pass('Contraintes respectées');

select * from finish();
rollback;
