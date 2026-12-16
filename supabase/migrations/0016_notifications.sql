-- 0016 — Notifications internes, préférences, abonnements web push

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type ~ '^[a-z_]+\.[a-z_]+$'),
  title text not null check (char_length(title) <= 120),
  body text not null check (char_length(body) <= 500),
  entity_type text,
  entity_id uuid,
  read_at timestamptz,
  dedupe_key text not null unique,
  pushed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unpushed_idx on public.notifications (created_at) where pushed_at is null;

create table public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  due_reminders boolean not null default true,
  reminder_days_before integer[] not null default '{3,1,0}'
    check (cardinality(reminder_days_before) <= 5 and 0 <= all (reminder_days_before) and 30 >= all (reminder_days_before)),
  group_activity boolean not null default true,
  web_push boolean not null default false,
  updated_at timestamptz not null default now()
);
create trigger notification_preferences_touch before update on public.notification_preferences
  for each row execute function app_private.touch_updated_at();

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);

create or replace function app_private.create_default_preferences()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notification_preferences (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger profiles_default_preferences after insert on public.profiles
  for each row execute function app_private.create_default_preferences();
insert into public.notification_preferences (user_id) select id from public.profiles on conflict do nothing;

-- Une notification n'est jamais créée deux fois (dedupe_key unique).
create or replace function app_private.notify(
  p_user_id uuid, p_type text, p_title text, p_body text,
  p_entity_type text default null, p_entity_id uuid default null, p_dedupe_key text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null then return; end if;
  if p_type like 'expense.%' and exists (
       select 1 from public.notification_preferences np where np.user_id = p_user_id and not np.group_activity) then
    return;
  end if;
  insert into public.notifications (user_id, type, title, body, entity_type, entity_id, dedupe_key)
  values (p_user_id, p_type, left(p_title, 120), left(p_body, 500), p_entity_type, p_entity_id,
          coalesce(p_dedupe_key, p_type || ':' || gen_random_uuid()))
  on conflict (dedupe_key) do nothing;
end $$;

-- Rappels d'échéance, à J-n selon les préférences, et un rappel unique de retard.
create or replace function app_private.generate_due_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer := 0;
  r record;
  v_rows integer;
begin
  for r in
    select b.debt_id, b.owner_id, b.direction, b.counterparty_name, b.remaining_amount, b.currency, b.due_on,
           (b.due_on - current_date) as days_left, np.reminder_days_before
      from public.debt_balances b
      join public.notification_preferences np on np.user_id = b.owner_id and np.due_reminders
      join public.profiles p on p.id = b.owner_id and p.deleted_at is null
     where b.lifecycle_status = 'active' and b.remaining_amount > 0 and b.due_on is not null
       and (b.due_on - current_date) <= 30
  loop
    if r.days_left >= 0 and r.days_left = any (r.reminder_days_before) then
      insert into public.notifications (user_id, type, title, body, entity_type, entity_id, dedupe_key)
      values (r.owner_id, 'debt.due_soon',
              case when r.days_left = 0 then 'Échéance aujourd’hui' else 'Échéance dans ' || r.days_left || ' jour(s)' end,
              case when r.direction = 'lent' then r.counterparty_name || ' doit vous rembourser '
                   else 'Vous devez rembourser ' || r.counterparty_name || ' : ' end
                || to_char(r.remaining_amount, 'FM999G999G999G999') || ' ' || r.currency || '.',
              'debt', r.debt_id, 'due:' || r.debt_id || ':' || r.due_on || ':' || r.days_left)
      on conflict (dedupe_key) do nothing;
      get diagnostics v_rows = row_count; v_count := v_count + v_rows;
    elsif r.days_left < 0 then
      insert into public.notifications (user_id, type, title, body, entity_type, entity_id, dedupe_key)
      values (r.owner_id, 'debt.overdue', 'Échéance dépassée',
              'La dette avec ' || r.counterparty_name || ' est en retard.',
              'debt', r.debt_id, 'overdue:' || r.debt_id || ':' || r.due_on)
      on conflict (dedupe_key) do nothing;
      get diagnostics v_rows = row_count; v_count := v_count + v_rows;
    end if;
  end loop;
  return v_count;
end $$;

create or replace function public.mark_all_notifications_read()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := app_private.require_uid(); v_n integer;
begin
  update public.notifications set read_at = now() where user_id = v_uid and read_at is null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.push_subscriptions enable row level security;
revoke all on public.notifications, public.notification_preferences, public.push_subscriptions from anon, authenticated;

grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_select_own on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select on public.notification_preferences to authenticated;
grant update (due_reminders, reminder_days_before, group_activity, web_push) on public.notification_preferences to authenticated;
create policy prefs_select_own on public.notification_preferences for select to authenticated
  using (user_id = (select auth.uid()));
create policy prefs_update_own on public.notification_preferences for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, delete on public.push_subscriptions to authenticated;
grant insert (endpoint, p256dh, auth) on public.push_subscriptions to authenticated;
create policy push_select_own on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_insert_own on public.push_subscriptions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy push_delete_own on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

revoke execute on all functions in schema app_private from public;
grant execute on function app_private.is_group_member(uuid), app_private.is_group_admin(uuid),
  app_private.my_member_id(uuid) to authenticated;
revoke execute on function public.mark_all_notifications_read() from public, anon;
grant execute on function public.mark_all_notifications_read() to authenticated;
