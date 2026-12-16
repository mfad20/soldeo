-- 0021 — Suppression de compte
-- Les dettes privées sont effacées ; les lignes de membre restent (« Membre supprimé »)
-- pour que les soldes des autres membres restent justes ; les paiements sont conservés,
-- détachés du profil. Appelée par l'Edge Function account-delete (rôle serveur),
-- qui supprime ensuite l'utilisateur dans auth.users.

create or replace function app_private.delete_account(p_uid uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_debts int;
begin
  perform app_private.lock_key('account:' || p_uid);
  if not exists (select 1 from public.profiles p where p.id = p_uid) then perform app_private.fail('SOLDEO_PROFILE_NOT_FOUND'); end if;

  -- Transmettre l'administration si l'utilisateur est le seul administrateur.
  for r in
    select m.group_id from public.group_members m
     where m.user_id = p_uid and m.status = 'active' and m.role = 'admin'
       and not exists (select 1 from public.group_members o where o.group_id = m.group_id and o.id <> m.id
                         and o.status = 'active' and o.role = 'admin' and o.user_id is not null)
  loop
    perform app_private.lock_group(r.group_id);
    update public.group_members set role = 'admin'
     where id = (select o.id from public.group_members o
                  where o.group_id = r.group_id and o.user_id is not null and o.user_id <> p_uid and o.status = 'active'
                  order by o.joined_at, o.id limit 1);
  end loop;

  update public.group_members set user_id = null, display_name = 'Membre supprimé', role = 'member' where user_id = p_uid;

  update public.debt_repayments set carried_from_id = null
   where debt_id in (select id from public.debts where owner_id = p_uid) and carried_from_id is not null;
  delete from public.debt_repayments where debt_id in (select id from public.debts where owner_id = p_uid);
  update public.debts set replaces_debt_id = null where owner_id = p_uid and replaces_debt_id is not null;
  delete from public.debts where owner_id = p_uid;
  get diagnostics v_debts = row_count;
  delete from public.contacts where owner_id = p_uid;

  update billing.payments set user_id = null where user_id = p_uid;
  update billing.subscriptions set user_id = null, status = 'cancelled' where user_id = p_uid;

  update public.profiles set phone_e164 = null, first_name = null, last_name = null, avatar_path = null, deleted_at = now()
   where id = p_uid;

  insert into app_private.audit_log (actor_id, action, entity_type, entity_id, after)
  values (p_uid, 'account.delete', 'profile', p_uid, jsonb_build_object('deleted_debts', v_debts));
  return jsonb_build_object('deleted_debts', v_debts);
end $$;

revoke execute on function app_private.delete_account(uuid) from public, authenticated;
grant execute on function app_private.delete_account(uuid) to service_role;
