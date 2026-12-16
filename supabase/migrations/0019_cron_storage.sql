-- 0019 — Tâches planifiées (pg_cron) et buckets Storage privés
-- Chaque bloc ne s'exécute que si l'extension ou le schéma existe (absent d'un PostgreSQL nu).

create or replace function app_private.expire_invitations()
returns integer language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  update public.group_invitations set status = 'expired' where status = 'pending' and expires_at <= now();
  get diagnostics v = row_count;
  return v;
end $$;
revoke execute on function app_private.expire_invitations() from public, authenticated;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('soldeo-due-reminders', '0 7 * * *', 'select app_private.generate_due_reminders()');
    perform cron.schedule('soldeo-expire-invitations', '15 * * * *', 'select app_private.expire_invitations()');
    perform cron.schedule('soldeo-subscription-maintenance', '30 * * * *', 'select billing.run_subscription_maintenance()');
    -- Réconciliation et web push : appel HTTP des Edge Functions. L'URL du projet et le
    -- secret partagé sont lus dans Supabase Vault (voir docs/DEPLOIEMENT.md).
    if exists (select 1 from pg_extension where extname = 'pg_net')
       and exists (select 1 from pg_namespace where nspname = 'vault') then
      perform cron.schedule('soldeo-payments-reconcile', '*/10 * * * *', $job$
        select net.http_post(
          url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/payments-reconcile',
          headers := jsonb_build_object('Content-Type', 'application/json',
                     'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
          body := '{}'::jsonb)
      $job$);
      perform cron.schedule('soldeo-push-dispatch', '*/5 * * * *', $job$
        select net.http_post(
          url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/push-dispatch',
          headers := jsonb_build_object('Content-Type', 'application/json',
                     'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
          body := '{}'::jsonb)
      $job$);
    end if;
  end if;
end $cron$;

do $storage$
begin
  if to_regclass('storage.buckets') is null then return; end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
         ('group-images', 'group-images', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;

  -- avatars/{user_id}/… : écriture par le propriétaire ; lecture par lui et les membres de ses groupes.
  execute $p$create policy avatars_insert_own on storage.objects for insert to authenticated
    with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy avatars_update_own on storage.objects for update to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy avatars_delete_own on storage.objects for delete to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  execute $p$create policy avatars_select_shared on storage.objects for select to authenticated
    using (bucket_id = 'avatars' and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (select 1 from public.group_members mine join public.group_members theirs on theirs.group_id = mine.group_id
                  where mine.user_id = (select auth.uid()) and mine.status = 'active' and theirs.status = 'active'
                    and theirs.user_id::text = (storage.foldername(name))[1])))$p$;

  -- group-images/{group_id}/… : lecture par les membres actifs, écriture par les administrateurs.
  execute $p$create policy group_images_select on storage.objects for select to authenticated
    using (bucket_id = 'group-images' and app_private.is_group_member(((storage.foldername(name))[1])::uuid))$p$;
  execute $p$create policy group_images_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'group-images' and app_private.is_group_admin(((storage.foldername(name))[1])::uuid))$p$;
  execute $p$create policy group_images_update on storage.objects for update to authenticated
    using (bucket_id = 'group-images' and app_private.is_group_admin(((storage.foldername(name))[1])::uuid))$p$;
  execute $p$create policy group_images_delete on storage.objects for delete to authenticated
    using (bucket_id = 'group-images' and app_private.is_group_admin(((storage.foldername(name))[1])::uuid))$p$;
end $storage$;
