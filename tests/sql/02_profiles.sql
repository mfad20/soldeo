begin;
set search_path = public, tap, extensions;
select no_plan();

select tests.create_user('2250701020304', 'Awa') as awa \gset
select tests.create_user('2250505050505', 'Yao') as yao \gset

select is((select phone_e164 from profiles where id = :'awa'), '+2250701020304', 'Profil créé avec le numéro E.164');
select is((select country_code::text from profiles where id = :'awa'), 'CI', 'Pays déduit de l''indicatif');
select ok(exists (select 1 from notification_preferences where user_id = :'awa'), 'Préférences créées');

update auth.users set phone = '2250709090909' where id = :'awa';
select is((select phone_e164 from profiles where id = :'awa'), '+2250709090909', 'Changement de numéro recopié');

select tests.as_user(:'awa');
select is((select count(*)::int from profiles), 1, 'Un utilisateur ne lit que son profil');
select lives_ok($$ update profiles set first_name = 'Awa B.' where id = auth.uid() $$, 'Mise à jour du prénom');
select throws_ok($$ update profiles set phone_e164 = '+2250000000000' $$, '42501', null, 'phone_e164 non modifiable');
update profiles set first_name = 'Pirate' where id = :'yao';
select tests.as_postgres();
select is((select first_name from profiles where id = :'yao'), 'Yao', 'Le profil d''autrui n''est pas modifié');

select * from finish();
rollback;
