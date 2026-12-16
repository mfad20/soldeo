-- 0011 — Fonctions des groupes, membres et invitations

create or replace function app_private.lock_group(p_group_id uuid)
returns void language sql set search_path = '' as $$
  select app_private.lock_key('group:' || p_group_id)
$$;

create or replace function app_private.profile_display_name(p_uid uuid)
returns text language sql stable set search_path = '' as $$
  select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'Membre')
    from public.profiles p where p.id = p_uid
$$;

-- Membre actif de l'appelant ; un non-membre reçoit « groupe introuvable » (aucune fuite).
create or replace function app_private.require_member(p_group_id uuid, p_uid uuid)
returns public.group_members language plpgsql stable set search_path = '' as $$
declare v public.group_members;
begin
  select * into v from public.group_members m
   where m.group_id = p_group_id and m.user_id = p_uid and m.status = 'active';
  if not found then perform app_private.fail('SOLDEO_GROUP_NOT_FOUND'); end if;
  return v;
end $$;

create or replace function app_private.require_admin(p_group_id uuid, p_uid uuid)
returns public.group_members language plpgsql stable set search_path = '' as $$
declare v public.group_members := app_private.require_member(p_group_id, p_uid);
begin
  if v.role <> 'admin' then perform app_private.fail('SOLDEO_ADMIN_REQUIRED'); end if;
  return v;
end $$;

create or replace function app_private.require_open_group(p_group_id uuid)
returns public.expense_groups language plpgsql stable set search_path = '' as $$
declare v public.expense_groups;
begin
  select * into v from public.expense_groups g where g.id = p_group_id;
  if not found then perform app_private.fail('SOLDEO_GROUP_NOT_FOUND'); end if;
  if v.archived_at is not null then perform app_private.fail('SOLDEO_GROUP_ARCHIVED'); end if;
  return v;
end $$;

create or replace function app_private.check_group_limit(p_uid uuid)
returns void language plpgsql set search_path = '' as $$
declare v_limit bigint;
begin
  perform app_private.lock_key('group-limit:' || p_uid);
  v_limit := app_private.plan_limit(p_uid, 'active_groups');
  if v_limit is not null and (
       select count(*) from public.group_members m join public.expense_groups g on g.id = m.group_id
        where m.user_id = p_uid and m.status = 'active' and g.archived_at is null) >= v_limit then
    perform app_private.fail('SOLDEO_PLAN_LIMIT_GROUPS', v_limit::text);
  end if;
end $$;

create or replace function app_private.hash_token(p_token text)
returns bytea language sql immutable set search_path = '' as $$
  select extensions.digest(convert_to(p_token, 'UTF8'), 'sha256')
$$;

-- --------------------------------------------------------------- create_group
create or replace function public.create_group(
  p_name text, p_currency text, p_idempotency_key text, p_description text default null)
returns public.expense_groups language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_group public.expense_groups;
begin
  perform app_private.validate_idempotency_key(p_idempotency_key);
  perform app_private.lock_key('group-create:' || v_uid || ':' || p_idempotency_key);
  select * into v_group from public.expense_groups g where g.created_by = v_uid and g.idempotency_key = p_idempotency_key;
  if found then return v_group; end if;

  if app_private.clean_text(p_name) is null then perform app_private.fail('SOLDEO_NAME_REQUIRED'); end if;
  perform app_private.check_currency(p_currency);
  perform app_private.check_group_limit(v_uid);

  insert into public.expense_groups (name, description, currency, created_by, idempotency_key)
  values (btrim(p_name), app_private.clean_text(p_description), p_currency, v_uid, p_idempotency_key)
  returning * into v_group;
  insert into public.group_members (group_id, user_id, display_name, role)
  values (v_group.id, v_uid, app_private.profile_display_name(v_uid), 'admin');

  perform app_private.log_event('group.create', 'group', v_group.id, v_group.id, null, to_jsonb(v_group));
  return v_group;
end $$;

-- ---------------------------------------------------------- update_group
create or replace function public.update_group(
  p_group_id uuid, p_name text, p_description text default null, p_currency text default null)
returns public.expense_groups language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_old public.expense_groups;
  v_new public.expense_groups;
begin
  perform app_private.lock_group(p_group_id);
  perform app_private.require_admin(p_group_id, v_uid);
  v_old := app_private.require_open_group(p_group_id);
  if app_private.clean_text(p_name) is null then perform app_private.fail('SOLDEO_NAME_REQUIRED'); end if;
  if p_currency is not null and p_currency <> v_old.currency then
    perform app_private.check_currency(p_currency);
    if exists (select 1 from public.expenses e where e.group_id = p_group_id)
       or exists (select 1 from public.group_settlements s where s.group_id = p_group_id) then
      perform app_private.fail('SOLDEO_GROUP_CURRENCY_LOCKED');
    end if;
  end if;
  update public.expense_groups
     set name = btrim(p_name), description = app_private.clean_text(p_description),
         currency = coalesce(p_currency, currency)
   where id = p_group_id returning * into v_new;
  perform app_private.log_event('group.update', 'group', p_group_id, p_group_id, to_jsonb(v_old), to_jsonb(v_new));
  return v_new;
end $$;

-- ---------------------------------------------------------- archive_group
create or replace function public.archive_group(p_group_id uuid)
returns public.expense_groups language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_new public.expense_groups;
begin
  perform app_private.lock_group(p_group_id);
  perform app_private.require_admin(p_group_id, v_uid);
  perform app_private.require_open_group(p_group_id);
  if exists (select 1 from public.group_members m where m.group_id = p_group_id
              and app_private.member_net(m.id) <> 0) then
    perform app_private.fail('SOLDEO_GROUP_BALANCES_NOT_ZERO');
  end if;
  update public.expense_groups set archived_at = now() where id = p_group_id returning * into v_new;
  perform app_private.log_event('group.archive', 'group', p_group_id, p_group_id, null, null);
  return v_new;
end $$;

-- -------------------------------------------------- add_placeholder_member
create or replace function public.add_placeholder_member(p_group_id uuid, p_display_name text)
returns public.group_members language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_member public.group_members;
begin
  perform app_private.lock_group(p_group_id);
  perform app_private.require_admin(p_group_id, v_uid);
  perform app_private.require_open_group(p_group_id);
  if app_private.clean_text(p_display_name) is null then perform app_private.fail('SOLDEO_NAME_REQUIRED'); end if;
  if (select count(*) from public.group_members m where m.group_id = p_group_id and m.status = 'active') >= 50 then
    perform app_private.fail('SOLDEO_GROUP_TOO_MANY_MEMBERS');
  end if;
  insert into public.group_members (group_id, user_id, display_name, role)
  values (p_group_id, null, btrim(p_display_name), 'member') returning * into v_member;
  perform app_private.log_event('group.member_add_placeholder', 'group_member', v_member.id, p_group_id, null, to_jsonb(v_member));
  return v_member;
end $$;

-- ----------------------------------------------------------- create_invitation
-- 32 octets aléatoires ; seul le SHA-256 est stocké ; le jeton en clair n'est renvoyé qu'ici.
create or replace function public.create_invitation(p_group_id uuid, p_claim_member_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_admin public.group_members;
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_inv public.group_invitations;
begin
  perform app_private.lock_group(p_group_id);
  v_admin := app_private.require_admin(p_group_id, v_uid);
  perform app_private.require_open_group(p_group_id);
  if p_claim_member_id is not null and not exists (
       select 1 from public.group_members m where m.id = p_claim_member_id and m.group_id = p_group_id
          and m.user_id is null and m.status = 'active') then
    perform app_private.fail('SOLDEO_CLAIM_MEMBER_INVALID');
  end if;
  if (select count(*) from public.group_invitations i
       where i.group_id = p_group_id and i.status = 'pending' and i.expires_at > now()) >= 50 then
    perform app_private.fail('SOLDEO_TOO_MANY_INVITATIONS');
  end if;

  insert into public.group_invitations (group_id, invited_by, token_hash, claim_member_id, expires_at)
  values (p_group_id, v_admin.id, app_private.hash_token(v_token), p_claim_member_id, now() + interval '7 days')
  returning * into v_inv;

  perform app_private.log_event('invitation.create', 'group_invitation', v_inv.id, p_group_id, null,
    jsonb_build_object('claim_member_id', p_claim_member_id, 'expires_at', v_inv.expires_at));
  return jsonb_build_object('invitation_id', v_inv.id, 'token', v_token, 'expires_at', v_inv.expires_at);
end $$;

-- ------------------------------------------------------ get_invitation_preview
-- Aucune donnée financière ; aucun nom de groupe pour un lien non valide.
create or replace function public.get_invitation_preview(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_inv public.group_invitations;
  v_group public.expense_groups;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status', 'invalid'); end if;
  select * into v_inv from public.group_invitations i where i.token_hash = app_private.hash_token(p_token);
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  if v_inv.status = 'revoked' then return jsonb_build_object('status', 'revoked'); end if;
  if v_inv.status in ('accepted', 'declined') then return jsonb_build_object('status', 'used'); end if;
  if v_inv.status = 'expired' or v_inv.expires_at <= now() then return jsonb_build_object('status', 'expired'); end if;
  select * into v_group from public.expense_groups g where g.id = v_inv.group_id;
  if v_group.archived_at is not null then return jsonb_build_object('status', 'invalid'); end if;

  return jsonb_build_object(
    'status', 'valid',
    'group_name', v_group.name,
    'inviter_first_name', (select coalesce(p.first_name, m.display_name)
                             from public.group_members m left join public.profiles p on p.id = m.user_id
                            where m.id = v_inv.invited_by),
    'member_count', (select count(*) from public.group_members m where m.group_id = v_group.id and m.status = 'active'),
    'claim_display_name', (select m.display_name from public.group_members m where m.id = v_inv.claim_member_id),
    'already_member', exists (select 1 from public.group_members m
                               where m.group_id = v_group.id and m.user_id = v_uid and m.status = 'active'),
    'expires_at', v_inv.expires_at);
end $$;

create or replace function app_private.lock_valid_invitation(p_token text)
returns public.group_invitations language plpgsql set search_path = '' as $$
declare v public.group_invitations;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then perform app_private.fail('SOLDEO_INVITATION_INVALID'); end if;
  select * into v from public.group_invitations i where i.token_hash = app_private.hash_token(p_token) for update;
  if not found then perform app_private.fail('SOLDEO_INVITATION_INVALID'); end if;
  if v.status = 'revoked' then perform app_private.fail('SOLDEO_INVITATION_REVOKED'); end if;
  if v.status in ('accepted', 'declined') then perform app_private.fail('SOLDEO_INVITATION_USED'); end if;
  if v.status = 'expired' or v.expires_at <= now() then perform app_private.fail('SOLDEO_INVITATION_EXPIRED'); end if;
  return v;
end $$;

-- ----------------------------------------------------------- accept_invitation
create or replace function public.accept_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_inv public.group_invitations;
  v_member public.group_members;
  v_former public.group_members;
  v_inviter_user uuid;
begin
  v_inv := app_private.lock_valid_invitation(p_token);
  perform app_private.lock_group(v_inv.group_id);
  perform app_private.require_open_group(v_inv.group_id);

  if exists (select 1 from public.group_members m
              where m.group_id = v_inv.group_id and m.user_id = v_uid and m.status = 'active') then
    perform app_private.fail('SOLDEO_ALREADY_MEMBER');
  end if;
  perform app_private.check_group_limit(v_uid);

  select * into v_former from public.group_members m where m.group_id = v_inv.group_id and m.user_id = v_uid;

  if v_inv.claim_member_id is not null then
    select * into v_member from public.group_members m where m.id = v_inv.claim_member_id for update;
    if v_member.user_id is not null or v_member.status <> 'active' then
      perform app_private.fail('SOLDEO_CLAIM_MEMBER_INVALID');
    end if;
    if v_former.id is not null then perform app_private.fail('SOLDEO_INVITATION_CONFLICT'); end if;
    update public.group_members set user_id = v_uid where id = v_member.id returning * into v_member;
  elsif v_former.id is not null then
    update public.group_members
       set status = 'active', left_at = null, role = 'member', display_name = app_private.profile_display_name(v_uid)
     where id = v_former.id returning * into v_member;
  else
    insert into public.group_members (group_id, user_id, display_name, role)
    values (v_inv.group_id, v_uid, app_private.profile_display_name(v_uid), 'member')
    returning * into v_member;
  end if;

  update public.group_invitations
     set status = 'accepted', accepted_by = v_uid, accepted_at = now(), responded_at = now()
   where id = v_inv.id;

  perform app_private.log_event('invitation.accept', 'group_invitation', v_inv.id, v_inv.group_id, null,
    jsonb_build_object('member_id', v_member.id));
  select m.user_id into v_inviter_user from public.group_members m where m.id = v_inv.invited_by;
  perform app_private.notify(v_inviter_user, 'group.member_joined', 'Nouveau membre',
    v_member.display_name || ' a rejoint le groupe.', 'group', v_inv.group_id, 'join:' || v_inv.id);
  return jsonb_build_object('group_id', v_inv.group_id, 'member_id', v_member.id);
end $$;

-- ---------------------------------------------------------- decline_invitation
create or replace function public.decline_invitation(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_inv public.group_invitations;
begin
  v_inv := app_private.lock_valid_invitation(p_token);
  update public.group_invitations set status = 'declined', responded_at = now() where id = v_inv.id;
  perform app_private.log_event('invitation.decline', 'group_invitation', v_inv.id, v_inv.group_id, null, null);
end $$;

-- ----------------------------------------------------------- revoke_invitation
create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_inv public.group_invitations;
begin
  select * into v_inv from public.group_invitations i where i.id = p_invitation_id for update;
  if not found then perform app_private.fail('SOLDEO_INVITATION_INVALID'); end if;
  perform app_private.require_admin(v_inv.group_id, v_uid);
  if v_inv.status <> 'pending' then perform app_private.fail('SOLDEO_INVITATION_NOT_PENDING'); end if;
  update public.group_invitations set status = 'revoked', revoked_at = now() where id = p_invitation_id;
  perform app_private.log_event('invitation.revoke', 'group_invitation', p_invitation_id, v_inv.group_id, null, null);
end $$;

-- ------------------------------------------------------------- set_member_role
create or replace function public.set_member_role(p_member_id uuid, p_role public.member_role)
returns public.group_members language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_target public.group_members;
begin
  select * into v_target from public.group_members m where m.id = p_member_id;
  if not found then perform app_private.fail('SOLDEO_MEMBER_NOT_FOUND'); end if;
  perform app_private.lock_group(v_target.group_id);
  perform app_private.require_admin(v_target.group_id, v_uid);
  select * into v_target from public.group_members m where m.id = p_member_id for update;
  if v_target.status <> 'active' or v_target.user_id is null then perform app_private.fail('SOLDEO_MEMBER_NOT_FOUND'); end if;
  update public.group_members set role = p_role where id = p_member_id returning * into v_target;
  perform app_private.check_group_admin_now(v_target.group_id);
  perform app_private.log_event('group.member_role', 'group_member', p_member_id, v_target.group_id, null,
    jsonb_build_object('role', p_role));
  return v_target;
end $$;

-- Vérification immédiate (le déclencheur différé la refait en fin de transaction).
create or replace function app_private.check_group_admin_now(p_group_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.group_members m where m.group_id = p_group_id and m.status = 'active' and m.user_id is not null)
     and not exists (select 1 from public.group_members m where m.group_id = p_group_id and m.status = 'active'
                       and m.user_id is not null and m.role = 'admin') then
    perform app_private.fail('SOLDEO_GROUP_NEEDS_ADMIN');
  end if;
end $$;

create or replace function app_private.end_membership(p_member public.group_members, p_status public.member_status)
returns public.group_members language plpgsql set search_path = '' as $$
declare v public.group_members;
begin
  if p_member.status <> 'active' then perform app_private.fail('SOLDEO_MEMBER_NOT_FOUND'); end if;
  if app_private.member_net(p_member.id) <> 0 then
    perform app_private.fail('SOLDEO_MEMBER_BALANCE_NOT_ZERO', app_private.member_net(p_member.id)::text);
  end if;
  if exists (select 1 from public.group_settlements s where s.status = 'pending_confirmation'
              and (s.from_member_id = p_member.id or s.to_member_id = p_member.id)) then
    perform app_private.fail('SOLDEO_MEMBER_HAS_PENDING_SETTLEMENTS');
  end if;
  update public.group_members set status = p_status, left_at = now(), role = 'member'
   where id = p_member.id returning * into v;
  perform app_private.check_group_admin_now(p_member.group_id);
  return v;
end $$;

-- --------------------------------------------------------------- remove_member
create or replace function public.remove_member(p_member_id uuid)
returns public.group_members language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_target public.group_members;
begin
  select * into v_target from public.group_members m where m.id = p_member_id;
  if not found then perform app_private.fail('SOLDEO_MEMBER_NOT_FOUND'); end if;
  perform app_private.lock_group(v_target.group_id);
  perform app_private.require_admin(v_target.group_id, v_uid);
  select * into v_target from public.group_members m where m.id = p_member_id for update;
  v_target := app_private.end_membership(v_target, 'removed');
  perform app_private.log_event('group.member_remove', 'group_member', p_member_id, v_target.group_id, null, null);
  if v_target.user_id is not null then
    perform app_private.notify(v_target.user_id, 'group.member_removed', 'Retrait d’un groupe',
      'Vous avez été retiré d’un groupe.', 'group', v_target.group_id, 'removed:' || v_target.id || ':' || now());
  end if;
  return v_target;
end $$;

-- ----------------------------------------------------------------- leave_group
create or replace function public.leave_group(p_group_id uuid)
returns public.group_members language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_me public.group_members;
begin
  perform app_private.lock_group(p_group_id);
  v_me := app_private.require_member(p_group_id, v_uid);
  v_me := app_private.end_membership(v_me, 'left');
  perform app_private.log_event('group.member_leave', 'group_member', v_me.id, p_group_id, null, null);
  return v_me;
end $$;

revoke execute on all functions in schema app_private from public;
grant execute on function app_private.is_group_member(uuid), app_private.is_group_admin(uuid),
  app_private.my_member_id(uuid) to authenticated;
revoke execute on function public.create_group(text, text, text, text), public.update_group(uuid, text, text, text),
  public.archive_group(uuid), public.add_placeholder_member(uuid, text), public.create_invitation(uuid, uuid),
  public.get_invitation_preview(text), public.accept_invitation(text), public.decline_invitation(text),
  public.revoke_invitation(uuid), public.set_member_role(uuid, public.member_role), public.remove_member(uuid),
  public.leave_group(uuid) from public, anon;
grant execute on function public.create_group(text, text, text, text), public.update_group(uuid, text, text, text),
  public.archive_group(uuid), public.add_placeholder_member(uuid, text), public.create_invitation(uuid, uuid),
  public.get_invitation_preview(text), public.accept_invitation(text), public.decline_invitation(text),
  public.revoke_invitation(uuid), public.set_member_role(uuid, public.member_role), public.remove_member(uuid),
  public.leave_group(uuid) to authenticated;
