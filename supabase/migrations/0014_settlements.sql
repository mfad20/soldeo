-- 0014 — Règlements entre membres et soldes nets
-- net = payé − parts + règlements versés − règlements reçus
-- (dépenses actives et règlements confirmés seulement). Somme des net d'un groupe = 0.

create table public.group_settlements (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.expense_groups(id) on delete restrict,
  from_member_id uuid not null references public.group_members(id) on delete restrict,
  to_member_id uuid not null references public.group_members(id) on delete restrict,
  amount public.money_amount not null,
  currency char(3) not null references public.currencies(code),
  settled_on date not null,
  note text check (char_length(note) <= 300),
  recorded_by_member_id uuid not null references public.group_members(id) on delete restrict,
  status public.settlement_status not null,
  confirmed_at timestamptz,
  confirmed_by uuid references public.group_members(id) on delete restrict,
  rejected_at timestamptz,
  rejection_reason text check (char_length(rejection_reason) <= 300),
  cancelled_at timestamptz,
  cancelled_by uuid references public.group_members(id) on delete restrict,
  cancel_reason text check (char_length(cancel_reason) <= 300),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  constraint settlements_distinct_members check (from_member_id <> to_member_id),
  constraint settlements_idempotency_uq unique (group_id, idempotency_key),
  constraint settlements_confirm_coherent check ((status = 'confirmed') = (confirmed_at is not null) or status = 'cancelled')
);
create index group_settlements_group_idx on public.group_settlements (group_id, status);
create index group_settlements_from_idx on public.group_settlements (from_member_id) where status = 'confirmed';
create index group_settlements_to_idx on public.group_settlements (to_member_id) where status = 'confirmed';

create or replace function app_private.settlements_coherence()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.amount <> old.amount or new.from_member_id <> old.from_member_id
       or new.to_member_id <> old.to_member_id or new.group_id <> old.group_id
       or old.status in ('rejected', 'cancelled')) then
    perform app_private.fail('SOLDEO_SETTLEMENT_IMMUTABLE');
  end if;
  if (select m.group_id from public.group_members m where m.id = new.from_member_id) <> new.group_id
     or (select m.group_id from public.group_members m where m.id = new.to_member_id) <> new.group_id then
    perform app_private.fail('SOLDEO_MEMBER_NOT_IN_GROUP');
  end if;
  if new.currency <> (select g.currency from public.expense_groups g where g.id = new.group_id) then
    perform app_private.fail('SOLDEO_CURRENCY_MISMATCH');
  end if;
  return new;
end $$;
create trigger group_settlements_coherence before insert or update on public.group_settlements
  for each row execute function app_private.settlements_coherence();

-- Solde net d'un membre, calculé à partir des opérations (jamais stocké).
create or replace function app_private.member_net(p_member_id uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select (coalesce((select sum(e.amount) from public.expenses e
                     where e.paid_by_member_id = p_member_id and e.status = 'active'), 0)
        - coalesce((select sum(s.share_amount) from public.expense_splits s
                      join public.expenses e on e.id = s.expense_id
                     where s.member_id = p_member_id and e.status = 'active'), 0)
        + coalesce((select sum(t.amount) from public.group_settlements t
                     where t.from_member_id = p_member_id and t.status = 'confirmed'), 0)
        - coalesce((select sum(t.amount) from public.group_settlements t
                     where t.to_member_id = p_member_id and t.status = 'confirmed'), 0))::bigint
$$;

create view public.group_member_balances with (security_invoker = true) as
select m.group_id,
       m.id as member_id,
       m.user_id,
       m.display_name,
       m.status,
       m.joined_at,
       coalesce(p.paid, 0)::bigint as paid,
       coalesce(o.owed, 0)::bigint as owed,
       coalesce(so.total, 0)::bigint as settled_out,
       coalesce(si.total, 0)::bigint as settled_in,
       (coalesce(p.paid, 0) - coalesce(o.owed, 0) + coalesce(so.total, 0) - coalesce(si.total, 0))::bigint as net
  from public.group_members m
  left join lateral (select sum(e.amount) as paid from public.expenses e
                      where e.paid_by_member_id = m.id and e.status = 'active') p on true
  left join lateral (select sum(s.share_amount) as owed from public.expense_splits s
                       join public.expenses e on e.id = s.expense_id
                      where s.member_id = m.id and e.status = 'active') o on true
  left join lateral (select sum(t.amount) as total from public.group_settlements t
                      where t.from_member_id = m.id and t.status = 'confirmed') so on true
  left join lateral (select sum(t.amount) as total from public.group_settlements t
                      where t.to_member_id = m.id and t.status = 'confirmed') si on true;

alter table public.group_settlements enable row level security;
revoke all on public.group_settlements, public.group_member_balances from anon, authenticated;
grant select on public.group_settlements, public.group_member_balances to authenticated;
create policy settlements_select_members on public.group_settlements for select to authenticated
  using (app_private.is_group_member(group_id));

revoke execute on function app_private.member_net(uuid) from public, authenticated;
