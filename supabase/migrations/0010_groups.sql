-- 0010 — Groupes, membres, invitations
-- Les opérations de groupe visent un membre (group_members.id), pas un utilisateur :
-- un membre peut être « non inscrit » (user_id nul) et rattaché plus tard (D1).

create table public.expense_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  image_path text check (char_length(image_path) <= 300),
  currency char(3) not null references public.currencies(code),
  created_by uuid references public.profiles(id) on delete set null,
  archived_at timestamptz,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expense_groups_idempotency_uq unique (created_by, idempotency_key)
);
create trigger expense_groups_touch before update on public.expense_groups
  for each row execute function app_private.touch_updated_at();

create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.expense_groups(id) on delete restrict,
  user_id uuid references public.profiles(id) on delete set null,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  role public.member_role not null default 'member',
  status public.member_status not null default 'active',
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  created_at timestamptz not null default now(),
  constraint group_members_left_coherent check ((status = 'active') = (left_at is null)),
  constraint group_members_placeholder_role check (user_id is not null or role = 'member')
);
create unique index group_members_group_user_uq on public.group_members (group_id, user_id) where user_id is not null;
create index group_members_user_idx on public.group_members (user_id) where status = 'active';
create index group_members_group_idx on public.group_members (group_id, status);

-- Invariant : un groupe a toujours au moins un administrateur actif (vérifié en fin de transaction).
create or replace function app_private.check_group_has_admin()
returns trigger language plpgsql set search_path = '' as $$
declare v_group uuid := coalesce(new.group_id, old.group_id);
begin
  if not exists (select 1 from public.group_members m
                  where m.group_id = v_group and m.role = 'admin' and m.status = 'active' and m.user_id is not null)
     and exists (select 1 from public.group_members m
                  where m.group_id = v_group and m.status = 'active' and m.user_id is not null) then
    raise exception 'SOLDEO_GROUP_NEEDS_ADMIN' using errcode = 'P0001';
  end if;
  return null;
end $$;
create constraint trigger group_members_admin_check
  after insert or update on public.group_members
  deferrable initially deferred
  for each row execute function app_private.check_group_has_admin();

create table public.group_invitations (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.expense_groups(id) on delete restrict,
  invited_by uuid not null references public.group_members(id) on delete restrict,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  claim_member_id uuid references public.group_members(id) on delete restrict,
  expires_at timestamptz not null,
  status public.invitation_status not null default 'pending',
  accepted_by uuid references public.profiles(id) on delete set null,
  accepted_at timestamptz,
  responded_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index group_invitations_group_idx on public.group_invitations (group_id, status);

alter table public.expense_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_invitations enable row level security;
revoke all on public.expense_groups, public.group_members, public.group_invitations from anon, authenticated;
grant select on public.expense_groups, public.group_members to authenticated;
-- token_hash n'est jamais lisible par l'API.
grant select (id, group_id, invited_by, claim_member_id, expires_at, status, accepted_by, accepted_at,
              responded_at, revoked_at, created_at) on public.group_invitations to authenticated;

create policy groups_select_members on public.expense_groups for select to authenticated
  using ((select app_private.is_group_member(id)));
create policy members_select_members on public.group_members for select to authenticated
  using ((select app_private.is_group_member(group_id)));
create policy invitations_select_admins on public.group_invitations for select to authenticated
  using ((select app_private.is_group_admin(group_id)));
