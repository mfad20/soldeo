-- 0005 — Journal d'audit (ajout seul)

create table app_private.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  group_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_entity_idx on app_private.audit_log (entity_type, entity_id);
create index audit_log_group_idx on app_private.audit_log (group_id) where group_id is not null;

revoke all on app_private.audit_log from public, anon, authenticated;

create or replace function app_private.audit_log_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'SOLDEO_AUDIT_IMMUTABLE' using errcode = 'P0001';
end $$;

create trigger audit_log_no_update before update or delete on app_private.audit_log
  for each row execute function app_private.audit_log_immutable();
create trigger audit_log_no_truncate before truncate on app_private.audit_log
  for each statement execute function app_private.audit_log_immutable();

create or replace function app_private.log_event(
  p_action text, p_entity_type text, p_entity_id uuid,
  p_group_id uuid default null, p_before jsonb default null, p_after jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app_private.audit_log (actor_id, action, entity_type, entity_id, group_id, before, after)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, p_group_id, p_before, p_after);
end $$;
revoke execute on function app_private.log_event(text, text, uuid, uuid, jsonb, jsonb) from public, authenticated;
