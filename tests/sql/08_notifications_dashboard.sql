-- Rappels d'échéance non dupliqués, agrégats serveur par devise, historique.
begin;
set search_path = public, tap, extensions;
select no_plan();

select tests.create_user('2250701000051', 'Awa') as awa \gset
select tests.as_user(:'awa');
select create_debt('lent', 20000, 'XOF', current_date - 5, 'dash-key-0001', p_new_contact_name => 'Koffi', p_due_on => current_date + 1);
select create_debt('borrowed', 5000, 'XOF', current_date - 5, 'dash-key-0002', p_new_contact_name => 'Adjoua', p_due_on => current_date - 2);
select create_debt('lent', 3000, 'XAF', current_date, 'dash-key-0003', p_new_contact_name => 'Paul');
select tests.as_postgres();

select is(app_private.generate_due_reminders(), 2, 'Deux rappels créés (J-1 et retard)');
select is(app_private.generate_due_reminders(), 0, 'Rappel jamais dupliqué');

select tests.as_user(:'awa');
select is((select count(*)::int from notifications), 2, 'Notifications visibles par leur destinataire');
select is(mark_all_notifications_read(), 2, 'Tout marquer comme lu');
select is((select jsonb_array_length(get_dashboard_summary() -> 'debts_by_currency')), 2, 'Un total par devise');
select is((select (x ->> 'lent_outstanding')::bigint from jsonb_array_elements(get_dashboard_summary() -> 'debts_by_currency') x
            where x ->> 'currency' = 'XOF'), 20000::bigint, 'Total prêté XOF calculé côté serveur');
select is((select (x ->> 'overdue_count')::int from jsonb_array_elements(get_dashboard_summary() -> 'debts_by_currency') x
            where x ->> 'currency' = 'XOF'), 1, 'Une dette en retard');
select is((select count(*)::int from get_history()), 3, 'Historique : trois opérations');
select is((select count(*)::int from get_history(p_search => 'kof')), 1, 'Recherche dans l''historique');
select is((select count(*)::int from get_history(p_kind => 'repayment')), 0, 'Filtre par type');
select tests.as_postgres();

select tests.create_user('2250701000052', 'Yao') as yao \gset
select tests.as_user(:'yao');
select is((select count(*)::int from notifications), 0, 'Notifications d''autrui invisibles');
select is((select jsonb_array_length(get_dashboard_summary() -> 'debts_by_currency')), 0, 'Tableau de bord vide, sans donnée fictive');
update notifications set read_at = null;
select tests.as_postgres();
select is((select count(*)::int from notifications where read_at is null), 0, 'Aucune notification d''autrui modifiée');

select * from finish();
rollback;
