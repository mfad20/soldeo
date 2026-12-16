-- 0007 — Contacts (registre privé de chaque utilisateur)

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles(id) on delete restrict,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  phone_e164 text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  note text check (char_length(note) <= 500),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index contacts_owner_phone_uq on public.contacts (owner_id, phone_e164) where phone_e164 is not null;
create index contacts_owner_idx on public.contacts (owner_id);

create trigger contacts_touch before update on public.contacts
  for each row execute function app_private.touch_updated_at();

-- owner_id ne change jamais.
create or replace function app_private.contacts_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.owner_id is distinct from old.owner_id then perform app_private.fail('SOLDEO_FORBIDDEN'); end if;
  return new;
end $$;
create trigger contacts_owner_guard before update on public.contacts
  for each row execute function app_private.contacts_guard();

alter table public.contacts enable row level security;
revoke all on public.contacts from anon, authenticated;
grant select on public.contacts to authenticated;
grant insert (display_name, phone_e164, note) on public.contacts to authenticated;
grant update (display_name, phone_e164, note, archived_at) on public.contacts to authenticated;

create policy contacts_select_own on public.contacts for select to authenticated
  using (owner_id = (select auth.uid()));
create policy contacts_insert_own on public.contacts for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy contacts_update_own on public.contacts for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
