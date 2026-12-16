-- 0015 — Règlements, confirmation, soldes et propositions de remboursement
-- D3 : déclaré par le payeur → en attente de confirmation du bénéficiaire ;
--      déclaré par le bénéficiaire → confirmé d'office.
--      Un administrateur agit pour un membre non inscrit.
-- D4 : montant ≤ dette nette du payeur et ≤ créance nette du bénéficiaire,
--      revérifié à la confirmation.

create or replace function app_private.check_settlement_caps(p_from uuid, p_to uuid, p_amount bigint)
returns void language plpgsql stable set search_path = '' as $$
declare
  v_from_net bigint := app_private.member_net(p_from);
  v_to_net bigint := app_private.member_net(p_to);
  v_max bigint := greatest(0, least(-v_from_net, v_to_net));
begin
  if p_amount > v_max then
    perform app_private.fail('SOLDEO_SETTLEMENT_EXCEEDS_BALANCE', v_max::text);
  end if;
end $$;

create or replace function app_private.can_act_for(p_me public.group_members, p_member_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select p_me.id = p_member_id
      or (p_me.role = 'admin' and exists (select 1 from public.group_members m
                                           where m.id = p_member_id and m.user_id is null))
$$;

create or replace function app_private.member_user(p_member_id uuid)
returns uuid language sql stable set search_path = '' as $$
  select m.user_id from public.group_members m where m.id = p_member_id
$$;

-- ------------------------------------------------------------ record_settlement
create or replace function public.record_settlement(
  p_group_id uuid,
  p_from_member_id uuid,
  p_to_member_id uuid,
  p_amount bigint,
  p_settled_on date,
  p_idempotency_key text,
  p_note text default null,
  p_force boolean default false)
returns public.group_settlements language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_me public.group_members;
  v_group public.expense_groups;
  v_s public.group_settlements;
  v_dup uuid;
  v_confirmed boolean;
begin
  perform app_private.validate_idempotency_key(p_idempotency_key);
  perform app_private.lock_group(p_group_id);
  v_me := app_private.require_member(p_group_id, v_uid);
  select * into v_s from public.group_settlements s where s.group_id = p_group_id and s.idempotency_key = p_idempotency_key;
  if found then return v_s; end if;
  v_group := app_private.require_open_group(p_group_id);

  if p_from_member_id is null or p_to_member_id is null or p_from_member_id = p_to_member_id then
    perform app_private.fail('SOLDEO_INVALID_SETTLEMENT_MEMBERS');
  end if;
  if (select count(*) from public.group_members m where m.id in (p_from_member_id, p_to_member_id)
       and m.group_id = p_group_id and m.status = 'active') <> 2 then
    perform app_private.fail('SOLDEO_MEMBER_NOT_IN_GROUP');
  end if;
  if not (app_private.can_act_for(v_me, p_from_member_id) or app_private.can_act_for(v_me, p_to_member_id)) then
    perform app_private.fail('SOLDEO_SETTLEMENT_FORBIDDEN');
  end if;
  perform app_private.check_amount(p_amount);
  if p_settled_on is null or p_settled_on > current_date then perform app_private.fail('SOLDEO_INVALID_DATE'); end if;
  perform app_private.check_settlement_caps(p_from_member_id, p_to_member_id, p_amount);

  if not coalesce(p_force, false) then
    select s.id into v_dup from public.group_settlements s
     where s.group_id = p_group_id and s.from_member_id = p_from_member_id and s.to_member_id = p_to_member_id
       and s.amount = p_amount and s.status in ('pending_confirmation', 'confirmed')
       and s.created_at > now() - interval '7 days'
     order by s.created_at desc limit 1;
    if v_dup is not null then perform app_private.fail('SOLDEO_SETTLEMENT_DUPLICATE', v_dup::text); end if;
  end if;

  v_confirmed := app_private.can_act_for(v_me, p_to_member_id);

  insert into public.group_settlements (group_id, from_member_id, to_member_id, amount, currency, settled_on, note,
                                        recorded_by_member_id, status, confirmed_at, confirmed_by, idempotency_key)
  values (p_group_id, p_from_member_id, p_to_member_id, p_amount, v_group.currency, p_settled_on,
          app_private.clean_text(p_note), v_me.id,
          case when v_confirmed then 'confirmed' else 'pending_confirmation' end::public.settlement_status,
          case when v_confirmed then now() end, case when v_confirmed then v_me.id end, p_idempotency_key)
  returning * into v_s;

  perform app_private.log_event('settlement.record', 'settlement', v_s.id, p_group_id, null, to_jsonb(v_s));
  if v_confirmed then
    perform app_private.notify(app_private.member_user(p_from_member_id), 'settlement.confirmed', 'Règlement enregistré',
      'Un règlement vous concernant a été enregistré dans ' || v_group.name || '.', 'settlement', v_s.id, 'settlement.confirmed:' || v_s.id);
  else
    perform app_private.notify(app_private.member_user(p_to_member_id), 'settlement.pending', 'Règlement à confirmer',
      'Un membre déclare vous avoir payé dans ' || v_group.name || '.', 'settlement', v_s.id, 'settlement.pending:' || v_s.id);
  end if;
  return v_s;
end $$;

create or replace function app_private.lock_settlement(p_settlement_id uuid, p_uid uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_group_id uuid;
  v_me public.group_members;
  v_s public.group_settlements;
begin
  select s.group_id into v_group_id from public.group_settlements s where s.id = p_settlement_id;
  if v_group_id is null then perform app_private.fail('SOLDEO_SETTLEMENT_NOT_FOUND'); end if;
  perform app_private.lock_group(v_group_id);
  select * into v_me from public.group_members m where m.group_id = v_group_id and m.user_id = p_uid and m.status = 'active';
  if not found then perform app_private.fail('SOLDEO_SETTLEMENT_NOT_FOUND'); end if;
  select * into v_s from public.group_settlements s where s.id = p_settlement_id for update;
  return jsonb_build_object('me', to_jsonb(v_me), 'settlement', to_jsonb(v_s));
end $$;

-- ----------------------------------------------------------- confirm_settlement
create or replace function public.confirm_settlement(p_settlement_id uuid)
returns public.group_settlements language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_ctx jsonb := app_private.lock_settlement(p_settlement_id, v_uid);
  v_me public.group_members := jsonb_populate_record(null::public.group_members, v_ctx -> 'me');
  v_s public.group_settlements := jsonb_populate_record(null::public.group_settlements, v_ctx -> 'settlement');
begin
  if v_s.status <> 'pending_confirmation' then perform app_private.fail('SOLDEO_SETTLEMENT_NOT_PENDING'); end if;
  if not app_private.can_act_for(v_me, v_s.to_member_id) then perform app_private.fail('SOLDEO_SETTLEMENT_FORBIDDEN'); end if;
  perform app_private.require_open_group(v_s.group_id);
  perform app_private.check_settlement_caps(v_s.from_member_id, v_s.to_member_id, v_s.amount);
  update public.group_settlements set status = 'confirmed', confirmed_at = now(), confirmed_by = v_me.id
   where id = p_settlement_id returning * into v_s;
  perform app_private.log_event('settlement.confirm', 'settlement', v_s.id, v_s.group_id, null, to_jsonb(v_s));
  perform app_private.notify(app_private.member_user(v_s.from_member_id), 'settlement.confirmed', 'Règlement confirmé',
    'Votre règlement a été confirmé par le bénéficiaire.', 'settlement', v_s.id, 'settlement.confirmed:' || v_s.id);
  return v_s;
end $$;

-- ------------------------------------------------------------ reject_settlement
create or replace function public.reject_settlement(p_settlement_id uuid, p_reason text)
returns public.group_settlements language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_ctx jsonb := app_private.lock_settlement(p_settlement_id, v_uid);
  v_me public.group_members := jsonb_populate_record(null::public.group_members, v_ctx -> 'me');
  v_s public.group_settlements := jsonb_populate_record(null::public.group_settlements, v_ctx -> 'settlement');
begin
  if v_s.status <> 'pending_confirmation' then perform app_private.fail('SOLDEO_SETTLEMENT_NOT_PENDING'); end if;
  if not app_private.can_act_for(v_me, v_s.to_member_id) then perform app_private.fail('SOLDEO_SETTLEMENT_FORBIDDEN'); end if;
  if char_length(coalesce(btrim(p_reason), '')) < 3 then perform app_private.fail('SOLDEO_REASON_REQUIRED'); end if;
  update public.group_settlements set status = 'rejected', rejected_at = now(), rejection_reason = left(btrim(p_reason), 300)
   where id = p_settlement_id returning * into v_s;
  perform app_private.log_event('settlement.reject', 'settlement', v_s.id, v_s.group_id, null, to_jsonb(v_s));
  perform app_private.notify(app_private.member_user(v_s.from_member_id), 'settlement.rejected', 'Règlement refusé',
    'Le bénéficiaire n’a pas confirmé votre règlement.', 'settlement', v_s.id, 'settlement.rejected:' || v_s.id);
  return v_s;
end $$;

-- ------------------------------------------------------------ cancel_settlement
create or replace function public.cancel_settlement(p_settlement_id uuid, p_reason text)
returns public.group_settlements language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_ctx jsonb := app_private.lock_settlement(p_settlement_id, v_uid);
  v_me public.group_members := jsonb_populate_record(null::public.group_members, v_ctx -> 'me');
  v_s public.group_settlements := jsonb_populate_record(null::public.group_settlements, v_ctx -> 'settlement');
begin
  if v_s.status = 'pending_confirmation' then
    if v_s.recorded_by_member_id <> v_me.id and v_me.role <> 'admin' then
      perform app_private.fail('SOLDEO_SETTLEMENT_FORBIDDEN');
    end if;
  elsif v_s.status = 'confirmed' then
    if not (app_private.can_act_for(v_me, v_s.to_member_id) or v_me.role = 'admin') then
      perform app_private.fail('SOLDEO_SETTLEMENT_FORBIDDEN');
    end if;
  else
    perform app_private.fail('SOLDEO_SETTLEMENT_NOT_CANCELLABLE');
  end if;
  if char_length(coalesce(btrim(p_reason), '')) < 3 then perform app_private.fail('SOLDEO_REASON_REQUIRED'); end if;
  perform app_private.require_open_group(v_s.group_id);
  update public.group_settlements set status = 'cancelled', cancelled_at = now(), cancelled_by = v_me.id,
         cancel_reason = left(btrim(p_reason), 300)
   where id = p_settlement_id returning * into v_s;
  perform app_private.log_event('settlement.cancel', 'settlement', v_s.id, v_s.group_id, null, to_jsonb(v_s));
  return v_s;
end $$;

-- ------------------------------------------------------------ get_group_balances
create or replace function public.get_group_balances(p_group_id uuid)
returns table (member_id uuid, user_id uuid, display_name text, status public.member_status,
               paid bigint, owed bigint, settled_out bigint, settled_in bigint, net bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_total bigint;
begin
  perform app_private.require_member(p_group_id, v_uid);
  select coalesce(sum(b.net), 0) into v_total from public.group_member_balances b where b.group_id = p_group_id;
  if v_total <> 0 then perform app_private.fail('SOLDEO_INVARIANT_BROKEN', v_total::text); end if;
  return query
    select b.member_id, b.user_id, b.display_name, b.status, b.paid, b.owed, b.settled_out, b.settled_in, b.net
      from public.group_member_balances b
     where b.group_id = p_group_id and (b.status = 'active' or b.net <> 0)
     order by b.joined_at, b.member_id;
end $$;

-- Glouton : paires exactes d'abord, puis plus gros créancier / plus gros débiteur.
-- Au plus k − 1 virements pour k soldes non nuls.
create or replace function app_private.greedy_settle(p_ids uuid[], p_amts bigint[])
returns table (from_member_id uuid, to_member_id uuid, amount bigint)
language plpgsql immutable set search_path = '' as $$
declare
  n int := coalesce(cardinality(p_ids), 0);
  a bigint[] := p_amts;
  i int; j int; c int; d int; x bigint;
begin
  for i in 1..n loop
    if a[i] < 0 then
      for j in 1..n loop
        if a[j] > 0 and a[j] = -a[i] then
          from_member_id := p_ids[i]; to_member_id := p_ids[j]; amount := a[j];
          return next;
          a[i] := 0; a[j] := 0;
          exit;
        end if;
      end loop;
    end if;
  end loop;
  loop
    c := null; d := null;
    for i in 1..n loop
      if a[i] > 0 and (c is null or a[i] > a[c]) then c := i; end if;
      if a[i] < 0 and (d is null or a[i] < a[d]) then d := i; end if;
    end loop;
    exit when c is null or d is null;
    x := least(a[c], -a[d]);
    from_member_id := p_ids[d]; to_member_id := p_ids[c]; amount := x;
    return next;
    a[c] := a[c] - x; a[d] := a[d] + x;
  end loop;
end $$;

-- ----------------------------------------------------------- suggest_settlements
-- Lecture seule. Jusqu'à 12 soldes non nuls : minimum exact de virements
-- (partition maximale en sous-ensembles de somme nulle, programmation dynamique
-- sur les sous-ensembles) ; au-delà : glouton (≤ n − 1 virements).
create or replace function public.suggest_settlements(p_group_id uuid)
returns table (from_member_id uuid, to_member_id uuid, amount bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  ids uuid[];
  amts bigint[];
  n int;
  full_mask int;
  sums bigint[];
  dp int[];
  mask int; i int; best int; cand int; low int; pick int; target int;
  ord int[] := '{}';
  grp_ids uuid[];
  grp_amts bigint[];
  m int;
begin
  perform app_private.require_member(p_group_id, v_uid);
  select array_agg(b.member_id order by b.net, b.joined_at, b.member_id),
         array_agg(b.net order by b.net, b.joined_at, b.member_id)
    into ids, amts
    from public.group_member_balances b where b.group_id = p_group_id and b.net <> 0;
  n := coalesce(cardinality(ids), 0);
  if n = 0 then return; end if;

  if n > 12 then
    return query select * from app_private.greedy_settle(ids, amts);
    return;
  end if;

  full_mask := (1 << n) - 1;
  sums := array_fill(0::bigint, array[full_mask + 1]);
  dp := array_fill(0, array[full_mask + 1]);
  for mask in 1..full_mask loop
    low := 0;
    while ((mask >> low) & 1) = 0 loop low := low + 1; end loop;
    sums[mask + 1] := sums[(mask & (mask - 1)) + 1] + amts[low + 1];
    best := 0;
    for i in 0..n - 1 loop
      if ((mask >> i) & 1) = 1 then
        cand := dp[(mask # (1 << i)) + 1];
        if cand > best then best := cand; end if;
      end if;
    end loop;
    dp[mask + 1] := best + case when sums[mask + 1] = 0 then 1 else 0 end;
  end loop;

  -- Reconstruction : on retire un élément à la fois en conservant l'optimum ;
  -- chaque masque de somme nulle rencontré clôt un sous-ensemble.
  mask := full_mask;
  grp_ids := '{}'; grp_amts := '{}';
  while mask <> 0 loop
    pick := null;
    target := dp[mask + 1] - (sums[mask + 1] = 0)::int;
    for i in 0..n - 1 loop
      if ((mask >> i) & 1) = 1 and dp[(mask # (1 << i)) + 1] = target then
        pick := i;
        exit;
      end if;
    end loop;
    if sums[mask + 1] = 0 and cardinality(grp_ids) > 0 then
      return query select * from app_private.greedy_settle(grp_ids, grp_amts);
      grp_ids := '{}'; grp_amts := '{}';
    end if;
    grp_ids := grp_ids || ids[pick + 1];
    grp_amts := grp_amts || amts[pick + 1];
    mask := mask # (1 << pick);
  end loop;
  if cardinality(grp_ids) > 0 then
    return query select * from app_private.greedy_settle(grp_ids, grp_amts);
  end if;
end $$;

revoke execute on all functions in schema app_private from public;
grant execute on function app_private.is_group_member(uuid), app_private.is_group_admin(uuid),
  app_private.my_member_id(uuid) to authenticated;
revoke execute on function
  public.record_settlement(uuid, uuid, uuid, bigint, date, text, text, boolean),
  public.confirm_settlement(uuid), public.reject_settlement(uuid, text), public.cancel_settlement(uuid, text),
  public.get_group_balances(uuid), public.suggest_settlements(uuid) from public, anon;
grant execute on function
  public.record_settlement(uuid, uuid, uuid, bigint, date, text, text, boolean),
  public.confirm_settlement(uuid), public.reject_settlement(uuid, text), public.cancel_settlement(uuid, text),
  public.get_group_balances(uuid), public.suggest_settlements(uuid) to authenticated;
