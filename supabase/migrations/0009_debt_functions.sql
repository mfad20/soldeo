-- 0009 — Fonctions des dettes personnelles
-- Contrat commun : SECURITY DEFINER, search_path vide, appelant vérifié,
-- verrou avant lecture des montants, idempotence, audit.

create or replace function app_private.check_amount(p_amount bigint)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000000 then
    perform app_private.fail('SOLDEO_INVALID_AMOUNT');
  end if;
end $$;

create or replace function app_private.check_currency(p_currency text)
returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from public.currencies c where c.code = p_currency and c.is_active) then
    perform app_private.fail('SOLDEO_INVALID_CURRENCY');
  end if;
end $$;

create or replace function app_private.clean_text(p text)
returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(p), '')
$$;

-- Restant d'une dette : à n'appeler qu'après avoir verrouillé la dette.
create or replace function app_private.debt_remaining(p_debt_id uuid)
returns bigint language sql stable set search_path = '' as $$
  select d.principal_amount - coalesce((select sum(r.amount) from public.debt_repayments r
                                         where r.debt_id = d.id and r.status = 'valid'), 0)
    from public.debts d where d.id = p_debt_id
$$;

-- Verrouille une dette de l'appelant ; ne révèle pas l'existence d'une dette d'autrui.
create or replace function app_private.lock_own_debt(p_debt_id uuid, p_uid uuid)
returns public.debts language plpgsql set search_path = '' as $$
declare v public.debts;
begin
  select * into v from public.debts d where d.id = p_debt_id for update;
  if not found or v.owner_id <> p_uid then perform app_private.fail('SOLDEO_DEBT_NOT_FOUND'); end if;
  return v;
end $$;

create or replace function app_private.resolve_contact(
  p_uid uuid, p_contact_id uuid, p_new_name text, p_new_phone text)
returns public.contacts language plpgsql set search_path = '' as $$
declare v public.contacts;
begin
  if p_contact_id is not null then
    select * into v from public.contacts c where c.id = p_contact_id and c.owner_id = p_uid;
    if not found then perform app_private.fail('SOLDEO_CONTACT_NOT_FOUND'); end if;
    if v.archived_at is not null then perform app_private.fail('SOLDEO_CONTACT_ARCHIVED'); end if;
    return v;
  end if;
  if app_private.clean_text(p_new_name) is null then perform app_private.fail('SOLDEO_CONTACT_REQUIRED'); end if;
  if p_new_phone is not null and p_new_phone !~ '^\+[1-9][0-9]{6,14}$' then
    perform app_private.fail('SOLDEO_INVALID_PHONE');
  end if;
  if p_new_phone is not null then
    select * into v from public.contacts c where c.owner_id = p_uid and c.phone_e164 = p_new_phone;
    if found then
      if v.archived_at is not null then
        update public.contacts set archived_at = null where id = v.id returning * into v;
      end if;
      return v;
    end if;
  end if;
  insert into public.contacts (owner_id, display_name, phone_e164)
  values (p_uid, btrim(p_new_name), p_new_phone) returning * into v;
  return v;
end $$;

-- ---------------------------------------------------------------- create_debt
create or replace function public.create_debt(
  p_direction public.debt_direction,
  p_amount bigint,
  p_currency text,
  p_occurred_on date,
  p_idempotency_key text,
  p_contact_id uuid default null,
  p_new_contact_name text default null,
  p_new_contact_phone text default null,
  p_reason text default null,
  p_comment text default null,
  p_due_on date default null)
returns public.debts language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_debt public.debts;
  v_contact public.contacts;
  v_limit bigint;
begin
  perform app_private.validate_idempotency_key(p_idempotency_key);
  perform app_private.lock_key('debt:' || v_uid || ':' || p_idempotency_key);
  select * into v_debt from public.debts d where d.owner_id = v_uid and d.idempotency_key = p_idempotency_key;
  if found then return v_debt; end if;

  if p_direction is null then perform app_private.fail('SOLDEO_INVALID_DIRECTION'); end if;
  perform app_private.check_amount(p_amount);
  perform app_private.check_currency(p_currency);
  if p_occurred_on is null or p_occurred_on > current_date then perform app_private.fail('SOLDEO_INVALID_DATE'); end if;
  if p_due_on is not null and p_due_on < p_occurred_on then perform app_private.fail('SOLDEO_DUE_BEFORE_DATE'); end if;

  -- Limite du plan : verrou par utilisateur pour qu'elle ne soit pas dépassée en parallèle.
  perform app_private.lock_key('debt-limit:' || v_uid);
  v_limit := app_private.plan_limit(v_uid, 'active_debts');
  if v_limit is not null and (
       select count(*) from public.debts d
        where d.owner_id = v_uid and d.lifecycle_status = 'active'
          and app_private.debt_remaining(d.id) > 0) >= v_limit then
    perform app_private.fail('SOLDEO_PLAN_LIMIT_DEBTS', v_limit::text);
  end if;

  v_contact := app_private.resolve_contact(v_uid, p_contact_id, p_new_contact_name, p_new_contact_phone);

  insert into public.debts (owner_id, direction, contact_id, counterparty_name, principal_amount, currency,
                            reason, comment, occurred_on, due_on, idempotency_key)
  values (v_uid, p_direction, v_contact.id, v_contact.display_name, p_amount, p_currency,
          app_private.clean_text(p_reason), app_private.clean_text(p_comment), p_occurred_on, p_due_on,
          p_idempotency_key)
  returning * into v_debt;

  perform app_private.log_event('debt.create', 'debt', v_debt.id, null, null, to_jsonb(v_debt));
  return v_debt;
end $$;

-- ------------------------------------------------------ record_debt_repayment
create or replace function public.record_debt_repayment(
  p_debt_id uuid, p_amount bigint, p_paid_on date, p_idempotency_key text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_debt public.debts;
  v_rep public.debt_repayments;
  v_remaining bigint;
begin
  perform app_private.validate_idempotency_key(p_idempotency_key);
  v_debt := app_private.lock_own_debt(p_debt_id, v_uid);

  select * into v_rep from public.debt_repayments r
   where r.recorded_by = v_uid and r.idempotency_key = p_idempotency_key;
  if found then
    if v_rep.debt_id <> p_debt_id then perform app_private.fail('SOLDEO_IDEMPOTENCY_KEY_REUSED'); end if;
    return jsonb_build_object('repayment_id', v_rep.id, 'remaining', app_private.debt_remaining(p_debt_id), 'replayed', true);
  end if;

  if v_debt.lifecycle_status <> 'active' then perform app_private.fail('SOLDEO_DEBT_CANCELLED'); end if;
  perform app_private.check_amount(p_amount);
  v_remaining := app_private.debt_remaining(p_debt_id);
  if v_remaining = 0 then perform app_private.fail('SOLDEO_DEBT_ALREADY_REPAID'); end if;
  if p_amount > v_remaining then
    perform app_private.fail('SOLDEO_REPAYMENT_EXCEEDS_REMAINING', v_remaining::text);
  end if;
  if p_paid_on is null or p_paid_on < v_debt.occurred_on or p_paid_on > current_date then
    perform app_private.fail('SOLDEO_INVALID_DATE');
  end if;

  insert into public.debt_repayments (debt_id, amount, paid_on, note, recorded_by, idempotency_key)
  values (p_debt_id, p_amount, p_paid_on, app_private.clean_text(p_note), v_uid, p_idempotency_key)
  returning * into v_rep;

  perform app_private.log_event('debt.repayment', 'debt_repayment', v_rep.id, null, null, to_jsonb(v_rep));
  return jsonb_build_object('repayment_id', v_rep.id, 'remaining', v_remaining - p_amount, 'replayed', false);
end $$;

-- ----------------------------------------------------- reverse_debt_repayment
create or replace function public.reverse_debt_repayment(p_repayment_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_debt_id uuid;
  v_debt public.debts;
  v_rep public.debt_repayments;
begin
  select r.debt_id into v_debt_id from public.debt_repayments r where r.id = p_repayment_id;
  if v_debt_id is null then perform app_private.fail('SOLDEO_REPAYMENT_NOT_FOUND'); end if;
  v_debt := app_private.lock_own_debt(v_debt_id, v_uid);
  select * into v_rep from public.debt_repayments r where r.id = p_repayment_id for update;

  if v_rep.status <> 'valid' then perform app_private.fail('SOLDEO_REPAYMENT_ALREADY_REVERSED'); end if;
  if v_debt.lifecycle_status <> 'active' then perform app_private.fail('SOLDEO_DEBT_CANCELLED'); end if;
  if char_length(coalesce(btrim(p_reason), '')) < 3 then perform app_private.fail('SOLDEO_REASON_REQUIRED'); end if;

  update public.debt_repayments
     set status = 'reversed', reversed_at = now(), reversed_by = v_uid, reversal_reason = btrim(p_reason)
   where id = p_repayment_id returning * into v_rep;

  perform app_private.log_event('debt.repayment_reverse', 'debt_repayment', v_rep.id, null, null, to_jsonb(v_rep));
  return jsonb_build_object('repayment_id', v_rep.id, 'remaining', app_private.debt_remaining(v_debt_id));
end $$;

-- ------------------------------------------------------- update_debt_details
-- Remplace l'ensemble des champs modifiables (le client renvoie les valeurs actuelles).
create or replace function public.update_debt_details(
  p_debt_id uuid,
  p_expected_version integer,
  p_contact_id uuid,
  p_principal_amount bigint,
  p_reason text default null,
  p_comment text default null,
  p_due_on date default null)
returns public.debts language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_old public.debts;
  v_new public.debts;
  v_contact public.contacts;
begin
  v_old := app_private.lock_own_debt(p_debt_id, v_uid);
  if v_old.lifecycle_status <> 'active' then perform app_private.fail('SOLDEO_DEBT_CANCELLED'); end if;
  if p_expected_version is distinct from v_old.version then perform app_private.fail('SOLDEO_VERSION_CONFLICT'); end if;
  perform app_private.check_amount(p_principal_amount);
  if p_principal_amount <> v_old.principal_amount and exists (
       select 1 from public.debt_repayments r where r.debt_id = p_debt_id and r.status = 'valid') then
    perform app_private.fail('SOLDEO_DEBT_HAS_REPAYMENTS');
  end if;
  if p_due_on is not null and p_due_on < v_old.occurred_on then perform app_private.fail('SOLDEO_DUE_BEFORE_DATE'); end if;
  v_contact := app_private.resolve_contact(v_uid, p_contact_id, null, null);

  update public.debts
     set contact_id = v_contact.id, counterparty_name = v_contact.display_name,
         principal_amount = p_principal_amount, reason = app_private.clean_text(p_reason),
         comment = app_private.clean_text(p_comment), due_on = p_due_on, version = version + 1
   where id = p_debt_id returning * into v_new;

  perform app_private.log_event('debt.update', 'debt', p_debt_id, null, to_jsonb(v_old), to_jsonb(v_new));
  return v_new;
end $$;

-- --------------------------------------------------------------- replace_debt
-- Corrige le montant d'une dette déjà partiellement remboursée : annule l'ancienne,
-- crée la nouvelle et y reporte les remboursements valides, dans une seule transaction.
create or replace function public.replace_debt(
  p_debt_id uuid, p_expected_version integer, p_new_amount bigint, p_change_reason text, p_idempotency_key text)
returns public.debts language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_old public.debts;
  v_new public.debts;
  v_repaid bigint;
begin
  perform app_private.validate_idempotency_key(p_idempotency_key);
  v_old := app_private.lock_own_debt(p_debt_id, v_uid);

  select * into v_new from public.debts d where d.owner_id = v_uid and d.idempotency_key = p_idempotency_key;
  if found then
    if v_new.replaces_debt_id is distinct from p_debt_id then perform app_private.fail('SOLDEO_IDEMPOTENCY_KEY_REUSED'); end if;
    return v_new;
  end if;

  if v_old.lifecycle_status <> 'active' then perform app_private.fail('SOLDEO_DEBT_CANCELLED'); end if;
  if p_expected_version is distinct from v_old.version then perform app_private.fail('SOLDEO_VERSION_CONFLICT'); end if;
  perform app_private.check_amount(p_new_amount);
  if char_length(coalesce(btrim(p_change_reason), '')) < 3 then perform app_private.fail('SOLDEO_REASON_REQUIRED'); end if;
  v_repaid := v_old.principal_amount - app_private.debt_remaining(p_debt_id);
  if p_new_amount < v_repaid then
    perform app_private.fail('SOLDEO_AMOUNT_BELOW_REPAID', v_repaid::text);
  end if;

  update public.debts
     set lifecycle_status = 'cancelled', cancelled_at = now(),
         cancel_reason = left('Remplacée : ' || btrim(p_change_reason), 300), version = version + 1
   where id = p_debt_id;

  insert into public.debts (owner_id, direction, contact_id, counterparty_name, principal_amount, currency,
                            reason, comment, occurred_on, due_on, replaces_debt_id, idempotency_key)
  values (v_uid, v_old.direction, v_old.contact_id, v_old.counterparty_name, p_new_amount, v_old.currency,
          v_old.reason, v_old.comment, v_old.occurred_on, v_old.due_on, p_debt_id, p_idempotency_key)
  returning * into v_new;

  insert into public.debt_repayments (debt_id, amount, paid_on, note, recorded_by, source, carried_from_id, idempotency_key)
  select v_new.id, r.amount, r.paid_on, r.note, r.recorded_by, r.source, r.id, 'carry:' || r.id
    from public.debt_repayments r where r.debt_id = p_debt_id and r.status = 'valid';

  perform app_private.log_event('debt.replace', 'debt', v_new.id, null, to_jsonb(v_old), to_jsonb(v_new));
  return v_new;
end $$;

-- ---------------------------------------------------------------- cancel_debt
create or replace function public.cancel_debt(p_debt_id uuid, p_reason text)
returns public.debts language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_old public.debts;
  v_new public.debts;
begin
  v_old := app_private.lock_own_debt(p_debt_id, v_uid);
  if v_old.lifecycle_status <> 'active' then perform app_private.fail('SOLDEO_DEBT_CANCELLED'); end if;
  if char_length(coalesce(btrim(p_reason), '')) < 3 then perform app_private.fail('SOLDEO_REASON_REQUIRED'); end if;
  update public.debts
     set lifecycle_status = 'cancelled', cancelled_at = now(), cancel_reason = left(btrim(p_reason), 300),
         version = version + 1
   where id = p_debt_id returning * into v_new;
  perform app_private.log_event('debt.cancel', 'debt', p_debt_id, null, to_jsonb(v_old), to_jsonb(v_new));
  return v_new;
end $$;

-- ------------------------------------------------------------- Droits d'appel
revoke execute on all functions in schema app_private from public;
grant execute on function app_private.is_group_member(uuid), app_private.is_group_admin(uuid),
  app_private.my_member_id(uuid) to authenticated;

revoke execute on function public.create_debt(public.debt_direction, bigint, text, date, text, uuid, text, text, text, text, date),
  public.record_debt_repayment(uuid, bigint, date, text, text),
  public.reverse_debt_repayment(uuid, text),
  public.update_debt_details(uuid, integer, uuid, bigint, text, text, date),
  public.replace_debt(uuid, integer, bigint, text, text),
  public.cancel_debt(uuid, text) from public, anon;
grant execute on function public.create_debt(public.debt_direction, bigint, text, date, text, uuid, text, text, text, text, date),
  public.record_debt_repayment(uuid, bigint, date, text, text),
  public.reverse_debt_repayment(uuid, text),
  public.update_debt_details(uuid, integer, uuid, bigint, text, text, date),
  public.replace_debt(uuid, integer, bigint, text, text),
  public.cancel_debt(uuid, text) to authenticated;
