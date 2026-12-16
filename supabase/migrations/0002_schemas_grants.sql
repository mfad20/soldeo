-- 0002 — Schémas privés, droits par défaut, types énumérés

create schema if not exists app_private;
create schema if not exists billing;

revoke all on schema app_private from public, anon, authenticated;
revoke all on schema billing from public, anon, authenticated;
-- Les politiques RLS appellent des fonctions d'aide de app_private :
-- le rôle authenticated doit pouvoir les exécuter, sans accès aux tables.
grant usage on schema app_private to authenticated;
grant usage on schema app_private, billing to service_role;

-- Aucune table, séquence ou fonction créée ensuite ne sera ouverte par défaut.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema app_private revoke execute on functions from public;
alter default privileges in schema billing revoke execute on functions from public;

create type public.debt_direction as enum ('lent', 'borrowed');
create type public.lifecycle_status as enum ('active', 'cancelled');
create type public.repayment_source as enum ('declared', 'provider_confirmed');
create type public.repayment_status as enum ('valid', 'reversed');
create type public.member_role as enum ('admin', 'member');
create type public.member_status as enum ('active', 'left', 'removed');
create type public.invitation_status as enum ('pending', 'accepted', 'declined', 'expired', 'revoked');
create type public.split_method as enum ('equal', 'custom');
create type public.settlement_status as enum ('pending_confirmation', 'confirmed', 'rejected', 'cancelled');

-- Plafond unique des montants (FCFA entiers) : 10^12, sous 2^53.
create domain public.money_amount as bigint
  check (value > 0 and value <= 1000000000000);
