-- 0012 — Dépenses partagées et parts

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.expense_groups(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  amount public.money_amount not null,
  currency char(3) not null references public.currencies(code),
  category text not null default 'other' references public.expense_categories(code),
  paid_by_member_id uuid not null references public.group_members(id) on delete restrict,
  created_by_member_id uuid not null references public.group_members(id) on delete restrict,
  expense_date date not null,
  split_method public.split_method not null,
  description text check (char_length(description) <= 1000),
  status public.lifecycle_status not null default 'active',
  cancelled_at timestamptz,
  cancelled_by uuid references public.group_members(id) on delete restrict,
  cancel_reason text check (char_length(cancel_reason) <= 300),
  replaces_expense_id uuid unique references public.expenses(id) on delete restrict,
  version integer not null default 1 check (version >= 1),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  constraint expenses_cancel_coherent check ((status = 'cancelled') = (cancelled_at is not null)),
  constraint expenses_idempotency_uq unique (group_id, idempotency_key)
);
create index expenses_group_idx on public.expenses (group_id, status, expense_date desc);
create index expenses_paid_by_idx on public.expenses (paid_by_member_id) where status = 'active';

create table public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete restrict,
  member_id uuid not null references public.group_members(id) on delete restrict,
  share_amount bigint not null check (share_amount >= 0 and share_amount <= 1000000000000),
  created_at timestamptz not null default now(),
  constraint expense_splits_uq unique (expense_id, member_id)
);
create index expense_splits_member_idx on public.expense_splits (member_id);

-- Cohérence immédiate : devise du groupe, payeur et membres du même groupe.
create or replace function app_private.expenses_coherence()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.amount <> old.amount or new.group_id <> old.group_id
       or new.paid_by_member_id <> old.paid_by_member_id or new.currency <> old.currency
       or old.status = 'cancelled') then
    perform app_private.fail('SOLDEO_EXPENSE_IMMUTABLE');
  end if;
  if new.currency <> (select g.currency from public.expense_groups g where g.id = new.group_id) then
    perform app_private.fail('SOLDEO_CURRENCY_MISMATCH');
  end if;
  if (select m.group_id from public.group_members m where m.id = new.paid_by_member_id) <> new.group_id
     or (select m.group_id from public.group_members m where m.id = new.created_by_member_id) <> new.group_id then
    perform app_private.fail('SOLDEO_MEMBER_NOT_IN_GROUP');
  end if;
  return new;
end $$;
create trigger expenses_coherence before insert or update on public.expenses
  for each row execute function app_private.expenses_coherence();

create or replace function app_private.splits_coherence()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then perform app_private.fail('SOLDEO_EXPENSE_IMMUTABLE'); end if;
  if (select m.group_id from public.group_members m where m.id = new.member_id)
     <> (select e.group_id from public.expenses e where e.id = new.expense_id) then
    perform app_private.fail('SOLDEO_MEMBER_NOT_IN_GROUP');
  end if;
  return new;
end $$;
create trigger expense_splits_coherence before insert or update on public.expense_splits
  for each row execute function app_private.splits_coherence();

-- Somme des parts = montant, vérifiée en fin de transaction (contrainte différée).
create or replace function app_private.check_expense_splits_sum()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_expense uuid;
  v_amount bigint;
  v_sum bigint;
begin
  if tg_table_name = 'expenses' then v_expense := new.id; else v_expense := new.expense_id; end if;
  select e.amount into v_amount from public.expenses e where e.id = v_expense;
  select coalesce(sum(s.share_amount), 0) into v_sum from public.expense_splits s where s.expense_id = v_expense;
  if v_sum <> v_amount then
    raise exception 'SOLDEO_SPLITS_SUM_MISMATCH' using errcode = 'P0001',
      detail = format('expense %s: amount %s, splits %s', v_expense, v_amount, v_sum);
  end if;
  return null;
end $$;
create constraint trigger expenses_splits_sum after insert on public.expenses
  deferrable initially deferred for each row execute function app_private.check_expense_splits_sum();
create constraint trigger expense_splits_sum after insert or update on public.expense_splits
  deferrable initially deferred for each row execute function app_private.check_expense_splits_sum();

-- La devise d'un groupe est figée dès la première opération.
create or replace function app_private.group_currency_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.currency <> old.currency and (
       exists (select 1 from public.expenses e where e.group_id = new.id)
       or exists (select 1 from public.group_settlements s where s.group_id = new.id)) then
    perform app_private.fail('SOLDEO_GROUP_CURRENCY_LOCKED');
  end if;
  return new;
end $$;
create trigger expense_groups_currency_guard before update of currency on public.expense_groups
  for each row execute function app_private.group_currency_guard();

alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
revoke all on public.expenses, public.expense_splits from anon, authenticated;
grant select on public.expenses, public.expense_splits to authenticated;

create policy expenses_select_members on public.expenses for select to authenticated
  using (app_private.is_group_member(group_id));
create policy expense_splits_select_members on public.expense_splits for select to authenticated
  using (exists (select 1 from public.expenses e where e.id = expense_id and app_private.is_group_member(e.group_id)));
