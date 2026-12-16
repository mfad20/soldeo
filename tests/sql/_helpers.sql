-- Aides de test : comptes simulés et changement d'identité dans une transaction.
create schema if not exists tests;
grant usage on schema tests to authenticated, anon;

create or replace function tests.create_user(p_phone text, p_first text default 'Test')
returns uuid language plpgsql security definer as $$
declare v uuid;
begin
  insert into auth.users (phone) values (p_phone) returning id into v;
  update public.profiles set first_name = p_first where id = v;
  return v;
end $$;

-- Agit comme l'utilisateur donné (rôle authenticated), jusqu'à tests.as_postgres().
create or replace function tests.as_user(p_uid uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create or replace function tests.as_anon()
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end $$;

create or replace function tests.as_postgres()
returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;
grant execute on all functions in schema tests to authenticated, anon;

-- Statut Premium accordé directement (tests uniquement).
create or replace function tests.grant_premium(p_uid uuid)
returns void language plpgsql security definer as $$
declare v_pay uuid;
begin
  insert into billing.payments (user_id, plan_id, provider, internal_reference, amount, currency, idempotency_key, status, paid_at)
  select p_uid, id, 'mock', 'TEST' || gen_random_uuid(), price_amount, currency, 'test-' || gen_random_uuid(), 'succeeded', now()
    from billing.subscription_plans where code = 'premium_monthly' returning id into v_pay;
  perform billing.activate_subscription(v_pay);
end $$;
grant usage on schema tests to authenticated, anon;
