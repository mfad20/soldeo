-- 0017 — Abonnements et paiements (schéma billing, non exposé à l'API)

create type billing.payment_status as enum ('pending', 'processing', 'succeeded', 'failed', 'cancelled', 'expired', 'refunded');
create type billing.subscription_status as enum ('active', 'expired', 'cancelled');
create type billing.billing_interval as enum ('month', 'year');

create table billing.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z_]+$'),
  name text not null,
  price_amount bigint not null check (price_amount >= 0 and price_amount <= 100000000),
  currency char(3) not null references public.currencies(code),
  billing_interval billing.billing_interval,
  limits jsonb not null default '{}'::jsonb check (jsonb_typeof(limits) = 'object'),
  features jsonb not null default '[]'::jsonb check (jsonb_typeof(features) = 'array'),
  is_active boolean not null default true,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  constraint plans_paid_need_interval check (price_amount = 0 or billing_interval is not null)
);

create table billing.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  plan_id uuid not null references billing.subscription_plans(id) on delete restrict,
  provider text not null check (provider ~ '^[a-z_]+$'),
  provider_transaction_id text,
  internal_reference text not null unique,
  amount bigint not null check (amount > 0),
  currency char(3) not null references public.currencies(code),
  payment_type text not null default 'subscription' check (payment_type in ('subscription')),
  status billing.payment_status not null default 'pending',
  checkout_url text,
  idempotency_key text not null,
  failure_reason text,
  requires_review boolean not null default false,
  last_checked_at timestamptz,
  expires_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payments_provider_txn_uq unique (provider, provider_transaction_id),
  constraint payments_idempotency_uq unique (user_id, idempotency_key)
);
create index payments_status_idx on billing.payments (status, created_at);
create trigger payments_touch before update on billing.payments
  for each row execute function app_private.touch_updated_at();

create table billing.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  plan_id uuid not null references billing.subscription_plans(id) on delete restrict,
  status billing.subscription_status not null default 'active',
  starts_at timestamptz not null,
  expires_at timestamptz not null,
  payment_id uuid not null unique references billing.payments(id) on delete restrict,
  auto_renew boolean not null default false check (auto_renew = false),
  created_at timestamptz not null default now(),
  constraint subscriptions_period check (expires_at > starts_at)
);
create index subscriptions_user_idx on billing.subscriptions (user_id, status, expires_at);

create table billing.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text,
  event_type text,
  payload_hash bytea not null,
  signature_valid boolean not null,
  payment_id uuid references billing.payments(id) on delete restrict,
  processing_status text not null default 'received' check (processing_status in ('received', 'processed', 'ignored', 'error')),
  error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create unique index webhook_events_event_uq on billing.payment_webhook_events (provider, provider_event_id)
  where provider_event_id is not null;
create unique index webhook_events_hash_uq on billing.payment_webhook_events (provider, payload_hash)
  where provider_event_id is null;

-- Plans (D10). Les prix et limites sont des données : modifiables sans code.
-- Le prix annuel est une hypothèse à valider (voir DECISIONS.md).
insert into billing.subscription_plans (code, name, price_amount, currency, billing_interval, limits, features, sort_order) values
  ('free', 'Gratuit', 0, 'XOF', null,
   '{"active_debts": 10, "active_groups": 3, "history_days": 90, "exports": false}',
   '["10 dettes actives", "3 groupes actifs", "Historique de 90 jours"]', 0),
  ('premium_monthly', 'Premium mensuel', 1000, 'XOF', 'month',
   '{"active_debts": null, "active_groups": null, "history_days": null, "exports": true}',
   '["Dettes illimitées", "Groupes illimités", "Historique complet", "Exports PDF et CSV"]', 1),
  ('premium_yearly', 'Premium annuel', 10000, 'XOF', 'year',
   '{"active_debts": null, "active_groups": null, "history_days": null, "exports": true}',
   '["Dettes illimitées", "Groupes illimités", "Historique complet", "Exports PDF et CSV", "2 mois offerts"]', 2);

alter table billing.subscription_plans enable row level security;
alter table billing.payments enable row level security;
alter table billing.subscriptions enable row level security;
alter table billing.payment_webhook_events enable row level security;
revoke all on all tables in schema billing from public, anon, authenticated;
grant select, insert, update on all tables in schema billing to service_role;
