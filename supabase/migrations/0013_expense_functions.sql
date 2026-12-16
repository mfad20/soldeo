-- 0013 — Fonctions des dépenses

-- Répartition égale (D5) : quotient entier pour chacun, le reste distribué
-- 1 FCFA par personne aux premiers participants, triés par date d'entrée puis identifiant.
create or replace function public.compute_equal_split(p_amount bigint, p_member_ids uuid[])
returns table (member_id uuid, share_amount bigint)
language sql stable security invoker set search_path = '' as $$
  with ordered as (
    select m.id, row_number() over (order by m.joined_at, m.id) as rn, count(*) over () as n
      from public.group_members m where m.id = any (p_member_ids)
  )
  select o.id, (p_amount / o.n + case when o.rn <= p_amount % o.n then 1 else 0 end)::bigint
    from ordered o order by o.rn
$$;

create or replace function app_private.insert_expense(
  p_group public.expense_groups,
  p_creator public.group_members,
  p_title text,
  p_amount bigint,
  p_category text,
  p_paid_by_member_id uuid,
  p_expense_date date,
  p_split_method public.split_method,
  p_participants uuid[],
  p_custom_shares jsonb,
  p_description text,
  p_idempotency_key text,
  p_replaces uuid)
returns public.expenses language plpgsql set search_path = '' as $$
declare
  v_expense public.expenses;
  v_ids uuid[];
  v_shares jsonb;
  v_sum numeric;
begin
  if app_private.clean_text(p_title) is null then perform app_private.fail('SOLDEO_TITLE_REQUIRED'); end if;
  perform app_private.check_amount(p_amount);
  if not exists (select 1 from public.expense_categories c where c.code = coalesce(p_category, 'other')) then
    perform app_private.fail('SOLDEO_INVALID_CATEGORY');
  end if;
  if p_expense_date is null or p_expense_date > current_date then perform app_private.fail('SOLDEO_INVALID_DATE'); end if;
  if not exists (select 1 from public.group_members m where m.id = p_paid_by_member_id
                  and m.group_id = p_group.id and m.status = 'active') then
    perform app_private.fail('SOLDEO_MEMBER_NOT_IN_GROUP');
  end if;

  if p_split_method = 'equal' then
    if p_participants is null or cardinality(p_participants) = 0 then
      perform app_private.fail('SOLDEO_PARTICIPANTS_REQUIRED');
    end if;
    v_ids := p_participants;
    if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
      perform app_private.fail('SOLDEO_DUPLICATE_PARTICIPANT');
    end if;
  elsif p_split_method = 'custom' then
    if p_custom_shares is null or jsonb_typeof(p_custom_shares) <> 'array' or jsonb_array_length(p_custom_shares) = 0 then
      perform app_private.fail('SOLDEO_PARTICIPANTS_REQUIRED');
    end if;
    -- Chaque part : entier ≥ 0, membre unique ; somme exacte.
    if exists (select 1 from jsonb_array_elements(p_custom_shares) e
                where jsonb_typeof(e -> 'amount') <> 'number' or (e ->> 'amount') !~ '^[0-9]+$'
                   or (e ->> 'member_id') is null
                   or (e ->> 'member_id') !~ '^[0-9a-fA-F-]{36}$') then
      perform app_private.fail('SOLDEO_INVALID_SHARE');
    end if;
    select array_agg((e ->> 'member_id')::uuid), sum((e ->> 'amount')::numeric)
      into v_ids, v_sum from jsonb_array_elements(p_custom_shares) e;
    if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
      perform app_private.fail('SOLDEO_DUPLICATE_PARTICIPANT');
    end if;
    if v_sum <> p_amount then perform app_private.fail('SOLDEO_SHARES_SUM_MISMATCH', v_sum::text); end if;
    if not exists (select 1 from jsonb_array_elements(p_custom_shares) e where (e ->> 'amount')::numeric > 0) then
      perform app_private.fail('SOLDEO_INVALID_SHARE');
    end if;
  else
    perform app_private.fail('SOLDEO_INVALID_SPLIT_METHOD');
  end if;

  if (select count(*) from public.group_members m
       where m.id = any (v_ids) and m.group_id = p_group.id and m.status = 'active') <> cardinality(v_ids) then
    perform app_private.fail('SOLDEO_MEMBER_NOT_IN_GROUP');
  end if;

  insert into public.expenses (group_id, title, amount, currency, category, paid_by_member_id, created_by_member_id,
                               expense_date, split_method, description, replaces_expense_id, idempotency_key)
  values (p_group.id, btrim(p_title), p_amount, p_group.currency, coalesce(p_category, 'other'), p_paid_by_member_id,
          p_creator.id, p_expense_date, p_split_method, app_private.clean_text(p_description), p_replaces, p_idempotency_key)
  returning * into v_expense;

  if p_split_method = 'equal' then
    insert into public.expense_splits (expense_id, member_id, share_amount)
    select v_expense.id, s.member_id, s.share_amount from public.compute_equal_split(p_amount, v_ids) s;
  else
    insert into public.expense_splits (expense_id, member_id, share_amount)
    select v_expense.id, (e ->> 'member_id')::uuid, (e ->> 'amount')::bigint from jsonb_array_elements(p_custom_shares) e;
  end if;

  return v_expense;
end $$;

create or replace function app_private.notify_expense_participants(
  p_expense_id uuid, p_except uuid, p_type text, p_title text, p_body text)
returns void language plpgsql set search_path = '' as $$
declare r record;
begin
  for r in
    select distinct m.user_id from public.expenses e
      join public.group_members m on m.id = e.paid_by_member_id or m.id in (
        select s.member_id from public.expense_splits s where s.expense_id = e.id)
     where e.id = p_expense_id and m.user_id is not null and m.user_id <> p_except and m.status = 'active'
  loop
    perform app_private.notify(r.user_id, p_type, p_title, p_body, 'expense', p_expense_id,
                               p_type || ':' || p_expense_id || ':' || r.user_id);
  end loop;
end $$;

-- -------------------------------------------------------------- create_expense
create or replace function public.create_expense(
  p_group_id uuid,
  p_title text,
  p_amount bigint,
  p_paid_by_member_id uuid,
  p_expense_date date,
  p_split_method public.split_method,
  p_idempotency_key text,
  p_participants uuid[] default null,
  p_custom_shares jsonb default null,
  p_category text default 'other',
  p_description text default null)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_me public.group_members;
  v_group public.expense_groups;
  v_expense public.expenses;
begin
  perform app_private.validate_idempotency_key(p_idempotency_key);
  perform app_private.lock_group(p_group_id);
  v_me := app_private.require_member(p_group_id, v_uid);
  select * into v_expense from public.expenses e where e.group_id = p_group_id and e.idempotency_key = p_idempotency_key;
  if found then return v_expense; end if;
  v_group := app_private.require_open_group(p_group_id);

  v_expense := app_private.insert_expense(v_group, v_me, p_title, p_amount, p_category, p_paid_by_member_id,
    p_expense_date, p_split_method, p_participants, p_custom_shares, p_description, p_idempotency_key, null);

  perform app_private.log_event('expense.create', 'expense', v_expense.id, p_group_id, null, to_jsonb(v_expense));
  perform app_private.notify_expense_participants(v_expense.id, v_uid, 'expense.created', 'Nouvelle dépense',
    v_expense.title || ' a été ajoutée dans ' || v_group.name || '.');
  return v_expense;
end $$;

create or replace function app_private.lock_expense_for_change(p_expense_id uuid, p_uid uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_group_id uuid;
  v_me public.group_members;
  v_exp public.expenses;
begin
  select e.group_id into v_group_id from public.expenses e where e.id = p_expense_id;
  if v_group_id is null then perform app_private.fail('SOLDEO_EXPENSE_NOT_FOUND'); end if;
  perform app_private.lock_group(v_group_id);
  select * into v_me from public.group_members m
   where m.group_id = v_group_id and m.user_id = p_uid and m.status = 'active';
  if not found then perform app_private.fail('SOLDEO_EXPENSE_NOT_FOUND'); end if;
  select * into v_exp from public.expenses e where e.id = p_expense_id for update;
  if v_exp.created_by_member_id <> v_me.id and v_me.role <> 'admin' then
    perform app_private.fail('SOLDEO_EXPENSE_FORBIDDEN');
  end if;
  return jsonb_build_object('me', to_jsonb(v_me), 'expense', to_jsonb(v_exp));
end $$;

-- -------------------------------------------------------------- cancel_expense
create or replace function public.cancel_expense(p_expense_id uuid, p_reason text)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_ctx jsonb := app_private.lock_expense_for_change(p_expense_id, v_uid);
  v_me public.group_members := jsonb_populate_record(null::public.group_members, v_ctx -> 'me');
  v_old public.expenses := jsonb_populate_record(null::public.expenses, v_ctx -> 'expense');
  v_new public.expenses;
begin
  if v_old.status <> 'active' then perform app_private.fail('SOLDEO_EXPENSE_CANCELLED'); end if;
  perform app_private.require_open_group(v_old.group_id);
  if char_length(coalesce(btrim(p_reason), '')) < 3 then perform app_private.fail('SOLDEO_REASON_REQUIRED'); end if;
  update public.expenses
     set status = 'cancelled', cancelled_at = now(), cancelled_by = v_me.id, cancel_reason = left(btrim(p_reason), 300),
         version = version + 1
   where id = p_expense_id returning * into v_new;
  perform app_private.log_event('expense.cancel', 'expense', p_expense_id, v_old.group_id, to_jsonb(v_old), to_jsonb(v_new));
  perform app_private.notify_expense_participants(p_expense_id, v_uid, 'expense.cancelled', 'Dépense annulée',
    v_old.title || ' a été annulée.');
  return v_new;
end $$;

-- ------------------------------------------------------------- replace_expense
create or replace function public.replace_expense(
  p_expense_id uuid,
  p_expected_version integer,
  p_title text,
  p_amount bigint,
  p_paid_by_member_id uuid,
  p_expense_date date,
  p_split_method public.split_method,
  p_idempotency_key text,
  p_participants uuid[] default null,
  p_custom_shares jsonb default null,
  p_category text default 'other',
  p_description text default null)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_ctx jsonb;
  v_me public.group_members;
  v_old public.expenses;
  v_new public.expenses;
  v_group public.expense_groups;
begin
  perform app_private.validate_idempotency_key(p_idempotency_key);
  v_ctx := app_private.lock_expense_for_change(p_expense_id, v_uid);
  v_me := jsonb_populate_record(null::public.group_members, v_ctx -> 'me');
  v_old := jsonb_populate_record(null::public.expenses, v_ctx -> 'expense');

  select * into v_new from public.expenses e where e.group_id = v_old.group_id and e.idempotency_key = p_idempotency_key;
  if found then
    if v_new.replaces_expense_id is distinct from p_expense_id then perform app_private.fail('SOLDEO_IDEMPOTENCY_KEY_REUSED'); end if;
    return v_new;
  end if;
  if v_old.status <> 'active' then perform app_private.fail('SOLDEO_EXPENSE_CANCELLED'); end if;
  if p_expected_version is distinct from v_old.version then perform app_private.fail('SOLDEO_VERSION_CONFLICT'); end if;
  v_group := app_private.require_open_group(v_old.group_id);

  update public.expenses
     set status = 'cancelled', cancelled_at = now(), cancelled_by = v_me.id, cancel_reason = 'Modifiée',
         version = version + 1
   where id = p_expense_id;

  v_new := app_private.insert_expense(v_group, v_me, p_title, p_amount, p_category, p_paid_by_member_id,
    p_expense_date, p_split_method, p_participants, p_custom_shares, p_description, p_idempotency_key, p_expense_id);

  perform app_private.log_event('expense.replace', 'expense', v_new.id, v_old.group_id, to_jsonb(v_old), to_jsonb(v_new));
  -- Participants des deux versions.
  perform app_private.notify_expense_participants(p_expense_id, v_uid, 'expense.updated', 'Dépense modifiée',
    v_old.title || ' a été modifiée.');
  perform app_private.notify_expense_participants(v_new.id, v_uid, 'expense.updated', 'Dépense modifiée',
    v_new.title || ' a été modifiée.');
  return v_new;
end $$;

revoke execute on all functions in schema app_private from public;
grant execute on function app_private.is_group_member(uuid), app_private.is_group_admin(uuid),
  app_private.my_member_id(uuid) to authenticated;
revoke execute on function public.compute_equal_split(bigint, uuid[]),
  public.create_expense(uuid, text, bigint, uuid, date, public.split_method, text, uuid[], jsonb, text, text),
  public.cancel_expense(uuid, text),
  public.replace_expense(uuid, integer, text, bigint, uuid, date, public.split_method, text, uuid[], jsonb, text, text)
  from public, anon;
grant execute on function public.compute_equal_split(bigint, uuid[]),
  public.create_expense(uuid, text, bigint, uuid, date, public.split_method, text, uuid[], jsonb, text, text),
  public.cancel_expense(uuid, text),
  public.replace_expense(uuid, integer, text, bigint, uuid, date, public.split_method, text, uuid[], jsonb, text, text)
  to authenticated;
