-- 0001 — Extensions
-- pgcrypto : gen_random_bytes() et digest() pour les jetons d'invitation.
-- pg_cron / pg_net : tâches planifiées (rappels, réconciliation). Absentes
-- d'un PostgreSQL nu : créées seulement si disponibles.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron';
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    execute 'create extension if not exists pg_net with schema extensions';
  end if;
end $$;
