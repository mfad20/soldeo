-- 0018 — Droits effectifs et cycle de vie des paiements
-- Le Premium ne s'active que sur un statut vérifié auprès du prestataire,
-- appliqué par une Edge Function avec le rôle serveur.

create or replace function app_private.current_plan(p_uid uuid)
returns billing.subscription_plans language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p from billing.subscriptions s join billing.subscription_plans p on p.id = s.plan_id
      where s.user_id = p_uid and s.status = 'active' and s.starts_at <= now() and s.expires_at > now()
      order by s.expires_at desc limit 1),
    (select p from billing.subscription_plans p where p.code = 'free'))
$$;

-- null = illimité.
create or replace function app_private.plan_limit(p_uid uuid, p_key text)
returns bigint language sql stable security definer set search_path = '' as $$
  select case when jsonb_typeof((app_private.current_plan(p_uid)).limits -> p_key) = 'number'
              then ((app_private.current_plan(p_uid)).limits ->> p_key)::bigint end
$$;

create or replace function app_private.plan_allows(p_uid uuid, p_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(((app_private.current_plan(p_uid)).limits ->> p_key)::boolean, false)
$$;

-- Seule source de vérité pour les limites et le Premium côté client.
create or replace function public.get_my_entitlements()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_plan billing.subscription_plans := app_private.current_plan(v_uid);
begin
  return jsonb_build_object(
    'plan_code', v_plan.code,
    'plan_name', v_plan.name,
    'is_premium', v_plan.price_amount > 0,
    'premium_until', (select max(s.expires_at) from billing.subscriptions s
                       where s.user_id = v_uid and s.status = 'active' and s.expires_at > now()),
    'limits', v_plan.limits,
    'usage', jsonb_build_object(
      'active_debts', (select count(*) from public.debt_balances b
                        where b.owner_id = v_uid and b.lifecycle_status = 'active' and b.remaining_amount > 0),
      'active_groups', (select count(*) from public.group_members m join public.expense_groups g on g.id = m.group_id
                         where m.user_id = v_uid and m.status = 'active' and g.archived_at is null)));
end $$;

-- Page tarifs, visible d'un visiteur.
create or replace function public.get_public_plans()
returns table (code text, name text, price_amount bigint, currency char(3), billing_interval text, limits jsonb, features jsonb)
language sql stable security definer set search_path = '' as $$
  select p.code, p.name, p.price_amount, p.currency, p.billing_interval::text, p.limits, p.features
    from billing.subscription_plans p where p.is_active order by p.sort_order
$$;

create or replace function public.get_my_billing_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := app_private.require_uid();
begin
  return jsonb_build_object(
    'entitlements', public.get_my_entitlements(),
    'subscriptions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'plan_code', p.code, 'plan_name', p.name, 'status', s.status,
        'starts_at', s.starts_at, 'expires_at', s.expires_at) order by s.starts_at desc)
       from billing.subscriptions s join billing.subscription_plans p on p.id = s.plan_id
      where s.user_id = v_uid), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select pm.id, pm.internal_reference, pm.provider, pm.amount, pm.currency, pm.status, pm.created_at,
               pm.paid_at, pl.name as plan_name, pm.requires_review
          from billing.payments pm join billing.subscription_plans pl on pl.id = pm.plan_id
         where pm.user_id = v_uid order by pm.created_at desc limit 50) x), '[]'::jsonb));
end $$;

-- Statut d'un paiement de l'appelant (page de retour : elle ne fait qu'interroger).
create or replace function public.get_my_payment(p_reference text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := app_private.require_uid(); v jsonb;
begin
  select jsonb_build_object('id', pm.id, 'internal_reference', pm.internal_reference, 'status', pm.status,
                            'amount', pm.amount, 'currency', pm.currency, 'provider', pm.provider,
                            'requires_review', pm.requires_review, 'paid_at', pm.paid_at)
    into v from billing.payments pm where pm.internal_reference = p_reference and pm.user_id = v_uid;
  if v is null then perform app_private.fail('SOLDEO_PAYMENT_NOT_FOUND'); end if;
  return v;
end $$;

-- ------------------------------------------- Fonctions réservées au rôle serveur
create or replace function billing.create_payment_intent(
  p_user_id uuid, p_plan_code text, p_idempotency_key text, p_provider text)
returns billing.payments language plpgsql security definer set search_path = '' as $$
declare
  v_plan billing.subscription_plans;
  v_pay billing.payments;
begin
  perform app_private.validate_idempotency_key(p_idempotency_key);
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.deleted_at is null) then
    perform app_private.fail('SOLDEO_PROFILE_NOT_FOUND');
  end if;
  perform app_private.lock_key('payment:' || p_user_id || ':' || p_idempotency_key);
  select * into v_pay from billing.payments pm where pm.user_id = p_user_id and pm.idempotency_key = p_idempotency_key;
  if found then return v_pay; end if;

  select * into v_plan from billing.subscription_plans pl where pl.code = p_plan_code and pl.is_active;
  if not found or v_plan.price_amount <= 0 then perform app_private.fail('SOLDEO_PLAN_NOT_FOUND'); end if;

  -- Montant et devise lus en base, jamais transmis par le navigateur.
  insert into billing.payments (user_id, plan_id, provider, internal_reference, amount, currency, idempotency_key, expires_at)
  values (p_user_id, v_plan.id, p_provider, 'SLD' || upper(encode(extensions.gen_random_bytes(9), 'hex')),
          v_plan.price_amount, v_plan.currency, p_idempotency_key, now() + interval '30 minutes')
  returning * into v_pay;
  insert into app_private.audit_log (actor_id, action, entity_type, entity_id, after)
  values (p_user_id, 'payment.create', 'payment', v_pay.id, to_jsonb(v_pay));
  return v_pay;
end $$;

create or replace function billing.mark_payment_processing(
  p_payment_id uuid, p_provider_transaction_id text, p_checkout_url text, p_expires_at timestamptz default null)
returns billing.payments language plpgsql security definer set search_path = '' as $$
declare v_pay billing.payments;
begin
  select * into v_pay from billing.payments pm where pm.id = p_payment_id for update;
  if not found then perform app_private.fail('SOLDEO_PAYMENT_NOT_FOUND'); end if;
  if v_pay.status = 'processing' then return v_pay; end if;
  if v_pay.status <> 'pending' then perform app_private.fail('SOLDEO_PAYMENT_INVALID_TRANSITION'); end if;
  update billing.payments
     set status = 'processing', provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id),
         checkout_url = p_checkout_url, expires_at = coalesce(p_expires_at, expires_at)
   where id = p_payment_id returning * into v_pay;
  return v_pay;
end $$;

create or replace function billing.activate_subscription(p_payment_id uuid)
returns billing.subscriptions language plpgsql security definer set search_path = '' as $$
declare
  v_pay billing.payments;
  v_plan billing.subscription_plans;
  v_sub billing.subscriptions;
  v_start timestamptz;
begin
  select * into v_pay from billing.payments pm where pm.id = p_payment_id;
  if v_pay.status <> 'succeeded' or v_pay.requires_review then perform app_private.fail('SOLDEO_PAYMENT_NOT_SUCCEEDED'); end if;
  select * into v_sub from billing.subscriptions s where s.payment_id = p_payment_id;
  if found then return v_sub; end if;
  select * into v_plan from billing.subscription_plans pl where pl.id = v_pay.plan_id;
  perform app_private.lock_key('subscription:' || v_pay.user_id);
  -- La nouvelle période commence à la fin de l'abonnement en cours s'il existe.
  select greatest(now(), coalesce(max(s.expires_at), now())) into v_start
    from billing.subscriptions s where s.user_id = v_pay.user_id and s.status = 'active' and s.expires_at > now();
  insert into billing.subscriptions (user_id, plan_id, status, starts_at, expires_at, payment_id)
  values (v_pay.user_id, v_plan.id, 'active', v_start,
          v_start + case v_plan.billing_interval when 'year' then interval '1 year' else interval '1 month' end,
          p_payment_id)
  returning * into v_sub;
  insert into app_private.audit_log (actor_id, action, entity_type, entity_id, after)
  values (v_pay.user_id, 'subscription.activate', 'subscription', v_sub.id, to_jsonb(v_sub));
  perform app_private.notify(v_pay.user_id, 'billing.activated', 'Premium activé',
    'Votre abonnement ' || v_plan.name || ' est actif jusqu’au ' || to_char(v_sub.expires_at, 'DD/MM/YYYY') || '.',
    'subscription', v_sub.id, 'billing.activated:' || v_sub.id);
  return v_sub;
end $$;

-- Applique un statut VÉRIFIÉ auprès du prestataire (jamais une réponse du navigateur).
-- Un état final ne revient jamais en arrière ; un rejeu est sans effet.
create or replace function billing.apply_payment_result(
  p_payment_id uuid, p_verified_status billing.payment_status, p_amount bigint, p_currency text,
  p_provider_transaction_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pay billing.payments;
  v_allowed boolean;
  v_status billing.payment_status := p_verified_status;
begin
  select * into v_pay from billing.payments pm where pm.id = p_payment_id for update;
  if not found then perform app_private.fail('SOLDEO_PAYMENT_NOT_FOUND'); end if;

  update billing.payments set last_checked_at = now() where id = p_payment_id;

  if v_pay.status = v_status then
    return jsonb_build_object('status', v_pay.status, 'changed', false, 'reason', 'same_status');
  end if;
  v_allowed := case v_pay.status
    when 'pending' then v_status in ('processing', 'succeeded', 'failed', 'cancelled', 'expired')
    when 'processing' then v_status in ('succeeded', 'failed', 'cancelled', 'expired')
    when 'succeeded' then v_status = 'refunded'
    else false end;
  if not v_allowed then
    insert into app_private.audit_log (action, entity_type, entity_id, before, after)
    values ('payment.transition_ignored', 'payment', p_payment_id, jsonb_build_object('status', v_pay.status),
            jsonb_build_object('status', v_status));
    return jsonb_build_object('status', v_pay.status, 'changed', false, 'reason', 'transition_not_allowed');
  end if;

  if v_status = 'succeeded' and (p_amount is distinct from v_pay.amount or p_currency is distinct from v_pay.currency
       or (v_pay.provider_transaction_id is not null and p_provider_transaction_id is not null
           and p_provider_transaction_id <> v_pay.provider_transaction_id)) then
    update billing.payments
       set status = 'failed', requires_review = true,
           failure_reason = format('Écart : attendu %s %s, reçu %s %s', v_pay.amount, v_pay.currency, p_amount, p_currency)
     where id = p_payment_id returning * into v_pay;
    insert into app_private.audit_log (action, entity_type, entity_id, after)
    values ('payment.requires_review', 'payment', p_payment_id, to_jsonb(v_pay));
    return jsonb_build_object('status', v_pay.status, 'changed', true, 'requires_review', true);
  end if;

  update billing.payments
     set status = v_status,
         provider_transaction_id = coalesce(provider_transaction_id, p_provider_transaction_id),
         paid_at = case when v_status = 'succeeded' then now() else paid_at end
   where id = p_payment_id returning * into v_pay;
  insert into app_private.audit_log (action, entity_type, entity_id, after)
  values ('payment.' || v_status, 'payment', p_payment_id, to_jsonb(v_pay));

  if v_status = 'succeeded' then
    perform billing.activate_subscription(p_payment_id);
  end if;
  return jsonb_build_object('status', v_pay.status, 'changed', true);
end $$;

-- Journalise un webhook ; un événement déjà reçu est signalé comme doublon.
create or replace function billing.record_webhook_event(
  p_provider text, p_provider_event_id text, p_event_type text, p_payload_hash bytea,
  p_signature_valid boolean, p_internal_reference text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_payment uuid;
begin
  select pm.id into v_payment from billing.payments pm
   where pm.internal_reference = p_internal_reference and pm.provider = p_provider;
  insert into billing.payment_webhook_events (provider, provider_event_id, event_type, payload_hash, signature_valid, payment_id,
                                              processing_status)
  values (p_provider, p_provider_event_id, p_event_type, p_payload_hash, p_signature_valid, v_payment,
          case when p_signature_valid and v_payment is not null then 'received' else 'ignored' end)
  on conflict do nothing
  returning id into v_id;
  return jsonb_build_object('event_id', v_id, 'duplicate', v_id is null, 'payment_id', v_payment);
end $$;

create or replace function billing.finish_webhook_event(p_event_id uuid, p_status text, p_error text default null)
returns void language sql security definer set search_path = '' as $$
  update billing.payment_webhook_events set processing_status = p_status, error = left(p_error, 500), processed_at = now()
   where id = p_event_id
$$;

-- Paiements à relire chez le prestataire (appelé par payments-reconcile).
create or replace function billing.payments_to_reconcile(p_limit integer default 100)
returns setof billing.payments language sql stable security definer set search_path = '' as $$
  select * from billing.payments pm
   where pm.status = 'processing' and pm.created_at < now() - interval '5 minutes'
     and pm.created_at > now() - interval '48 hours'
   order by pm.last_checked_at nulls first limit p_limit
$$;

-- Expirations et rappels J-7 / J-1 (pg_cron, toutes les heures).
create or replace function billing.run_subscription_maintenance()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_expired_pay int; v_expired_sub int; r record;
begin
  update billing.payments set status = 'expired', failure_reason = 'Délai de paiement dépassé'
   where status in ('pending', 'processing') and expires_at < now() - interval '48 hours';
  get diagnostics v_expired_pay = row_count;
  update billing.subscriptions set status = 'expired' where status = 'active' and expires_at <= now();
  get diagnostics v_expired_sub = row_count;
  for r in
    select s.user_id, max(s.expires_at) as until from billing.subscriptions s
     where s.status = 'active' and s.user_id is not null group by s.user_id
  loop
    if r.until - now() <= interval '7 days' and r.until - now() > interval '6 days' then
      perform app_private.notify(r.user_id, 'billing.expires_soon', 'Premium : J-7',
        'Votre Premium se termine le ' || to_char(r.until, 'DD/MM/YYYY') || '.', null, null, 'billing.j7:' || r.user_id || ':' || r.until);
    elsif r.until - now() <= interval '1 day' then
      perform app_private.notify(r.user_id, 'billing.expires_soon', 'Premium : J-1',
        'Votre Premium se termine demain.', null, null, 'billing.j1:' || r.user_id || ':' || r.until);
    end if;
  end loop;
  return jsonb_build_object('expired_payments', v_expired_pay, 'expired_subscriptions', v_expired_sub);
end $$;

revoke execute on all functions in schema app_private from public;
grant execute on function app_private.is_group_member(uuid), app_private.is_group_admin(uuid),
  app_private.my_member_id(uuid) to authenticated;
revoke execute on all functions in schema billing from public, anon, authenticated;
grant execute on all functions in schema billing to service_role;

revoke execute on function public.get_my_entitlements(), public.get_public_plans(), public.get_my_billing_status(),
  public.get_my_payment(text) from public, anon;
grant execute on function public.get_my_entitlements(), public.get_my_billing_status(), public.get_my_payment(text) to authenticated;
grant execute on function public.get_public_plans() to anon, authenticated;
