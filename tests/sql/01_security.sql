-- Garde-fous globaux : RLS partout, vues security_invoker, aucun droit d'écriture
-- directe sur les tables financières, fonctions SECURITY DEFINER durcies.
begin;
set search_path = public, tap, extensions;
select no_plan();

select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname in ('public', 'billing') and c.relkind = 'r' and not c.relrowsecurity),
          0, 'RLS activée sur toutes les tables de public et billing');

select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'v'
              and not coalesce(c.reloptions @> array['security_invoker=true'], false)),
          0, 'Toutes les vues exposées sont security_invoker');

select is((select count(*)::int from (values ('debts'), ('debt_repayments'), ('expense_groups'), ('group_members'),
                                             ('group_invitations'), ('expenses'), ('expense_splits'), ('group_settlements'),
                                             ('currencies'), ('countries'), ('expense_categories')) t(name)
            cross join (values ('authenticated'), ('anon')) r(role)
            cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) p(priv)
            where has_table_privilege(r.role, 'public.' || t.name, p.priv)
               or (p.priv <> 'DELETE' and has_any_column_privilege(r.role, 'public.' || t.name, p.priv))),
          0, 'Aucune écriture directe sur les tables financières et de référence');

select ok(not has_column_privilege('authenticated', 'public.profiles', 'phone_e164', 'UPDATE'),
          'Le client ne peut pas écrire phone_e164');
select ok(not has_column_privilege('authenticated', 'public.group_invitations', 'token_hash', 'SELECT'),
          'token_hash jamais lisible');
select ok(not has_table_privilege('anon', 'public.profiles', 'SELECT'), 'anon ne lit pas les profils');

select is((select count(*)::int from information_schema.role_table_grants
            where table_schema = 'billing' and grantee in ('anon', 'authenticated')),
          0, 'Aucune table billing accessible au client');

select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')),
          array['get_public_plans'], 'anon n''exécute que get_public_plans');

select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app_private', 'billing') and p.prosecdef
              and not coalesce(p.proconfig @> array['search_path=""'], false)),
          0, 'Toute fonction SECURITY DEFINER fixe search_path vide');

select is((select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('app_private', 'billing') and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
          array['is_group_admin', 'is_group_member', 'my_member_id'],
          'authenticated n''exécute aucune fonction privée hors aides RLS');

select ok(not has_function_privilege('authenticated', 'billing.apply_payment_result(uuid, billing.payment_status, bigint, text, text)', 'EXECUTE'),
          'Le client ne peut pas appliquer un résultat de paiement');
select ok(has_function_privilege('service_role', 'billing.apply_payment_result(uuid, billing.payment_status, bigint, text, text)', 'EXECUTE'),
          'Le rôle serveur applique les résultats de paiement');

-- Appel anonyme refusé par le contrat commun.
select tests.as_anon();
select lives_ok($$ select * from public.get_public_plans() $$, 'Un visiteur lit les plans');
select throws_ok($$ select public.create_debt('lent', 1000, 'XOF', current_date, 'anon-key-01', p_new_contact_name => 'X') $$,
                 '42501', null, 'anon ne peut pas créer de dette');
select tests.as_postgres();

select * from finish();
rollback;
