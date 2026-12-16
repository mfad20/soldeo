-- 0003 — Données de référence
-- Elles sont insérées ici (et non dans seed.sql) car `supabase db push`
-- n'exécute pas seed.sql : la production en a besoin. Voir DECISIONS.md (DT-01).

create table public.currencies (
  code char(3) primary key check (code ~ '^[A-Z]{3}$'),
  name text not null,
  minor_unit smallint not null default 0 check (minor_unit between 0 and 3),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.countries (
  code char(2) primary key check (code ~ '^[A-Z]{2}$'),
  name text not null,
  dial_code text not null check (dial_code ~ '^\+[0-9]{1,4}$'),
  default_currency char(3) not null references public.currencies(code),
  otp_enabled boolean not null default false,
  payments_enabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.expense_categories (
  code text primary key check (code ~ '^[a-z_]+$'),
  label_fr text not null,
  sort_order smallint not null,
  created_at timestamptz not null default now()
);

insert into public.currencies (code, name, minor_unit) values
  ('XOF', 'Franc CFA (BCEAO)', 0),
  ('XAF', 'Franc CFA (BEAC)', 0);

insert into public.countries (code, name, dial_code, default_currency, otp_enabled, payments_enabled) values
  ('CI', 'Côte d’Ivoire', '+225', 'XOF', true, true);

insert into public.expense_categories (code, label_fr, sort_order) values
  ('food', 'Alimentation', 1),
  ('transport', 'Transport', 2),
  ('housing', 'Logement', 3),
  ('leisure', 'Loisirs', 4),
  ('travel', 'Voyage', 5),
  ('bills', 'Factures', 6),
  ('event', 'Événement', 7),
  ('other', 'Autre', 8);

alter table public.currencies enable row level security;
alter table public.countries enable row level security;
alter table public.expense_categories enable row level security;
revoke all on public.currencies, public.countries, public.expense_categories from anon, authenticated;
grant select on public.currencies, public.countries, public.expense_categories to anon, authenticated;
create policy currencies_read on public.currencies for select to anon, authenticated using (true);
create policy countries_read on public.countries for select to anon, authenticated using (true);
create policy categories_read on public.expense_categories for select to anon, authenticated using (true);
