-- 0004 — Profils
-- Le numéro de téléphone vient d'auth.users (OTP) et n'est jamais écrit par le client.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  phone_e164 text unique check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  first_name text check (char_length(btrim(first_name)) between 1 and 60),
  last_name text check (char_length(btrim(last_name)) between 1 and 60),
  avatar_path text check (char_length(avatar_path) <= 300),
  preferred_currency char(3) not null default 'XOF' references public.currencies(code),
  country_code char(2) references public.countries(code),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function app_private.normalize_phone(p text)
returns text language sql immutable set search_path = '' as $$
  select case when p is null or p = '' then null
              when left(p, 1) = '+' then p
              else '+' || p end
$$;

-- Création du profil à l'inscription, recopie du numéro à chaque changement.
create or replace function app_private.handle_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := app_private.normalize_phone(new.phone);
  v_country char(2);
begin
  select c.code into v_country from public.countries c
   where v_phone is not null and v_phone like c.dial_code || '%'
   order by length(c.dial_code) desc limit 1;

  if tg_op = 'INSERT' then
    insert into public.profiles (id, phone_e164, country_code)
    values (new.id, v_phone, v_country)
    on conflict (id) do nothing;
  elsif new.phone is distinct from old.phone then
    update public.profiles
       set phone_e164 = v_phone, country_code = coalesce(v_country, country_code), updated_at = now()
     where id = new.id;
  end if;
  return new;
end $$;

create trigger on_auth_user_change
  after insert or update of phone on auth.users
  for each row execute function app_private.handle_auth_user();

create or replace function app_private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function app_private.touch_updated_at();

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (first_name, last_name, avatar_path, preferred_currency) on public.profiles to authenticated;

create policy profiles_select_own on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid()) and deleted_at is null)
  with check (id = (select auth.uid()));
