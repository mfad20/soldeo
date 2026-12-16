-- 0006 — Fonctions d'aide (RLS et contrat commun des fonctions financières)

-- Erreur métier à code stable, traduite côté client par src/lib/errors.ts.
create or replace function app_private.fail(p_code text, p_detail text default null)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code using errcode = 'P0001', detail = coalesce(p_detail, '');
end $$;

-- Identité de l'appelant : refuse un appel anonyme ou un compte supprimé.
create or replace function app_private.require_uid()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then perform app_private.fail('SOLDEO_NOT_AUTHENTICATED'); end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.deleted_at is null) then
    perform app_private.fail('SOLDEO_PROFILE_NOT_FOUND');
  end if;
  return v_uid;
end $$;

-- Verrou transactionnel sur une clé d'idempotence ou un identifiant.
create or replace function app_private.lock_key(p_key text)
returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(p_key, 0))
$$;

create or replace function app_private.validate_idempotency_key(p_key text)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_key is null or char_length(p_key) not between 8 and 100 then
    perform app_private.fail('SOLDEO_IDEMPOTENCY_KEY_REQUIRED');
  end if;
end $$;

-- plpgsql : le corps n'est résolu qu'à l'exécution (group_members est créée en 0010).
create or replace function app_private.is_group_member(p_group_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.group_members m
                  where m.group_id = p_group_id and m.user_id = (select auth.uid()) and m.status = 'active');
end $$;

create or replace function app_private.is_group_admin(p_group_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.group_members m
                  where m.group_id = p_group_id and m.user_id = (select auth.uid())
                    and m.status = 'active' and m.role = 'admin');
end $$;

create or replace function app_private.my_member_id(p_group_id uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select m.id into v from public.group_members m
   where m.group_id = p_group_id and m.user_id = (select auth.uid()) and m.status = 'active';
  return v;
end $$;

grant execute on function app_private.is_group_member(uuid), app_private.is_group_admin(uuid),
  app_private.my_member_id(uuid) to authenticated;
