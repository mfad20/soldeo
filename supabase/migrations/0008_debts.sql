-- 0008 — Dettes personnelles
-- Statut stocké : active / cancelled seulement. « En cours », « Remboursée »
-- et « En retard » sont calculés à la lecture (vue debt_balances).

create table public.debts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete restrict,
  direction public.debt_direction not null,
  contact_id uuid not null references public.contacts(id) on delete restrict,
  counterparty_name text not null check (char_length(btrim(counterparty_name)) between 1 and 80),
  principal_amount public.money_amount not null,
  currency char(3) not null references public.currencies(code),
  reason text check (char_length(reason) <= 200),
  comment text check (char_length(comment) <= 1000),
  occurred_on date not null,
  due_on date,
  lifecycle_status public.lifecycle_status not null default 'active',
  cancelled_at timestamptz,
  cancel_reason text check (char_length(cancel_reason) <= 300),
  replaces_debt_id uuid unique references public.debts(id) on delete restrict,
  version integer not null default 1 check (version >= 1),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint debts_due_after_occurred check (due_on is null or due_on >= occurred_on),
  constraint debts_cancel_coherent check ((lifecycle_status = 'cancelled') = (cancelled_at is not null)),
  constraint debts_idempotency_uq unique (owner_id, idempotency_key)
);
create index debts_owner_idx on public.debts (owner_id, lifecycle_status);
create index debts_contact_idx on public.debts (contact_id);
create index debts_due_idx on public.debts (due_on) where lifecycle_status = 'active' and due_on is not null;

create trigger debts_touch before update on public.debts
  for each row execute function app_private.touch_updated_at();

create table public.debt_repayments (
  id uuid primary key default gen_random_uuid(),
  debt_id uuid not null references public.debts(id) on delete restrict,
  amount public.money_amount not null,
  paid_on date not null,
  note text check (char_length(note) <= 300),
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  source public.repayment_source not null default 'declared',
  status public.repayment_status not null default 'valid',
  reversed_at timestamptz,
  reversed_by uuid references public.profiles(id) on delete restrict,
  reversal_reason text check (char_length(reversal_reason) <= 300),
  carried_from_id uuid references public.debt_repayments(id) on delete restrict,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  constraint repayments_reversal_coherent check ((status = 'reversed') = (reversed_at is not null)),
  constraint repayments_idempotency_uq unique (recorded_by, idempotency_key)
);
create index debt_repayments_debt_idx on public.debt_repayments (debt_id) where status = 'valid';

-- Un remboursement n'est jamais réécrit : seule la contrepassation est permise.
create or replace function app_private.repayments_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.debt_id <> old.debt_id or new.amount <> old.amount or new.paid_on <> old.paid_on
     or new.recorded_by <> old.recorded_by or old.status = 'reversed' then
    perform app_private.fail('SOLDEO_REPAYMENT_IMMUTABLE');
  end if;
  return new;
end $$;
create trigger debt_repayments_guard before update on public.debt_repayments
  for each row execute function app_private.repayments_guard();

create view public.debt_balances with (security_invoker = true) as
select d.id as debt_id,
       d.owner_id,
       d.direction,
       d.contact_id,
       d.counterparty_name,
       d.currency,
       d.reason,
       d.occurred_on,
       d.due_on,
       d.lifecycle_status,
       d.replaces_debt_id,
       d.version,
       d.created_at,
       d.principal_amount::bigint as principal_amount,
       coalesce(r.repaid, 0)::bigint as repaid_amount,
       (d.principal_amount - coalesce(r.repaid, 0))::bigint as remaining_amount,
       case
         when d.lifecycle_status = 'cancelled' then 'cancelled'
         when d.principal_amount - coalesce(r.repaid, 0) = 0 then 'repaid'
         when d.due_on is not null and d.due_on < current_date then 'overdue'
         else 'ongoing'
       end as display_status
  from public.debts d
  left join lateral (
    select sum(x.amount) as repaid from public.debt_repayments x
     where x.debt_id = d.id and x.status = 'valid'
  ) r on true;

alter table public.debts enable row level security;
alter table public.debt_repayments enable row level security;
revoke all on public.debts, public.debt_repayments, public.debt_balances from anon, authenticated;
grant select on public.debts, public.debt_repayments, public.debt_balances to authenticated;

create policy debts_select_own on public.debts for select to authenticated
  using (owner_id = (select auth.uid()));
create policy debt_repayments_select_own on public.debt_repayments for select to authenticated
  using (exists (select 1 from public.debts d where d.id = debt_id and d.owner_id = (select auth.uid())));
