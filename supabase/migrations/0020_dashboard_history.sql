-- 0020 — Agrégats serveur (tableau de bord), historique global, exports
-- Les totaux sont toujours calculés ici, groupés par devise : jamais côté navigateur.

create or replace function public.get_dashboard_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := app_private.require_uid();
begin
  return jsonb_build_object(
    'debts_by_currency', coalesce((
      select jsonb_agg(jsonb_build_object(
               'currency', x.currency, 'lent_outstanding', x.lent, 'borrowed_outstanding', x.borrowed,
               'lent_count', x.lent_count, 'borrowed_count', x.borrowed_count,
               'overdue_count', x.overdue, 'due_soon_count', x.due_soon) order by x.currency)
        from (select b.currency,
                     coalesce(sum(b.remaining_amount) filter (where b.direction = 'lent'), 0) as lent,
                     coalesce(sum(b.remaining_amount) filter (where b.direction = 'borrowed'), 0) as borrowed,
                     count(*) filter (where b.direction = 'lent') as lent_count,
                     count(*) filter (where b.direction = 'borrowed') as borrowed_count,
                     count(*) filter (where b.display_status = 'overdue') as overdue,
                     count(*) filter (where b.due_on between current_date and current_date + 7) as due_soon
                from public.debt_balances b
               where b.owner_id = v_uid and b.lifecycle_status = 'active' and b.remaining_amount > 0
               group by b.currency) x), '[]'::jsonb),
    -- « Position dans mes groupes », par devise : jamais un solde disponible.
    'groups_by_currency', coalesce((
      select jsonb_agg(jsonb_build_object('currency', y.currency, 'position', y.position,
                                          'to_receive', y.to_receive, 'to_pay', y.to_pay,
                                          'groups_count', y.groups_count) order by y.currency)
        from (select g.currency, sum(b.net) as position,
                     sum(greatest(b.net, 0)) as to_receive, sum(greatest(-b.net, 0)) as to_pay,
                     count(distinct g.id) as groups_count
                from public.group_members m
                join public.expense_groups g on g.id = m.group_id and g.archived_at is null
                join public.group_member_balances b on b.member_id = m.id
               where m.user_id = v_uid and m.status = 'active'
               group by g.currency) y), '[]'::jsonb),
    'monthly', coalesce((
      select jsonb_agg(jsonb_build_object('month', z.month, 'currency', z.currency,
                                          'lent', z.lent, 'borrowed', z.borrowed, 'repaid', z.repaid) order by z.month, z.currency)
        from (select to_char(mo.m, 'YYYY-MM') as month, c.currency,
                     coalesce((select sum(d.principal_amount) from public.debts d
                                where d.owner_id = v_uid and d.lifecycle_status = 'active' and d.direction = 'lent'
                                  and d.currency = c.currency and date_trunc('month', d.occurred_on) = mo.m), 0) as lent,
                     coalesce((select sum(d.principal_amount) from public.debts d
                                where d.owner_id = v_uid and d.lifecycle_status = 'active' and d.direction = 'borrowed'
                                  and d.currency = c.currency and date_trunc('month', d.occurred_on) = mo.m), 0) as borrowed,
                     coalesce((select sum(r.amount) from public.debt_repayments r join public.debts d on d.id = r.debt_id
                                where d.owner_id = v_uid and d.lifecycle_status = 'active' and r.status = 'valid'
                                  and d.currency = c.currency and date_trunc('month', r.paid_on) = mo.m), 0) as repaid
                from generate_series(date_trunc('month', current_date) - interval '5 months',
                                     date_trunc('month', current_date), interval '1 month') mo(m)
               cross join (select distinct d.currency from public.debts d where d.owner_id = v_uid) c) z), '[]'::jsonb),
    'upcoming', coalesce((
      select jsonb_agg(u order by u.due_on) from (
        select b.debt_id, b.direction, b.counterparty_name, b.remaining_amount, b.currency, b.due_on, b.display_status
          from public.debt_balances b
         where b.owner_id = v_uid and b.lifecycle_status = 'active' and b.remaining_amount > 0 and b.due_on is not null
         order by b.due_on limit 5) u), '[]'::jsonb),
    'pending_settlements', (
      select count(*) from public.group_settlements s join public.group_members m on m.id = s.to_member_id
       where s.status = 'pending_confirmation' and m.user_id = v_uid and m.status = 'active'));
end $$;

-- Historique global. Offre gratuite : limité à history_days jours (restriction commerciale).
create or replace function public.get_history(
  p_from date default null, p_to date default null, p_kind text default null, p_search text default null,
  p_limit integer default 50, p_offset integer default 0)
returns table (occurred_on date, created_at timestamptz, kind text, entity_id uuid, parent_id uuid, group_id uuid,
               group_name text, title text, amount bigint, currency char(3), direction text, status text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app_private.require_uid();
  v_days bigint := app_private.plan_limit(v_uid, 'history_days');
  v_from date := greatest(coalesce(p_from, '-infinity'::date),
                          coalesce(current_date - v_days::integer, '-infinity'::date));
  v_to date := coalesce(p_to, 'infinity'::date);
  v_search text := nullif(btrim(p_search), '');
begin
  return query
  select * from (
    select d.occurred_on, d.created_at, 'debt'::text, d.id, null::uuid, null::uuid, null::text,
           coalesce(d.counterparty_name || ' — ' || d.reason, d.counterparty_name), d.principal_amount::bigint, d.currency,
           d.direction::text, d.lifecycle_status::text
      from public.debts d where d.owner_id = v_uid
    union all
    select r.paid_on, r.created_at, 'repayment', r.id, r.debt_id, null, null,
           d.counterparty_name, r.amount::bigint, d.currency, d.direction::text, r.status::text
      from public.debt_repayments r join public.debts d on d.id = r.debt_id
     where d.owner_id = v_uid and r.carried_from_id is null
    union all
    select e.expense_date, e.created_at, 'expense', e.id, null, e.group_id, g.name, e.title, e.amount::bigint, e.currency,
           case when e.paid_by_member_id = m.id then 'paid' else 'shared' end, e.status::text
      from public.expenses e join public.expense_groups g on g.id = e.group_id
      join public.group_members m on m.group_id = e.group_id and m.user_id = v_uid and m.status = 'active'
    union all
    select s.settled_on, s.created_at, 'settlement', s.id, null, s.group_id, g.name,
           fm.display_name || ' → ' || tm.display_name, s.amount::bigint, s.currency,
           case when s.from_member_id = m.id then 'out' when s.to_member_id = m.id then 'in' else 'other' end,
           s.status::text
      from public.group_settlements s join public.expense_groups g on g.id = s.group_id
      join public.group_members m on m.group_id = s.group_id and m.user_id = v_uid and m.status = 'active'
      join public.group_members fm on fm.id = s.from_member_id
      join public.group_members tm on tm.id = s.to_member_id
  ) h(occurred_on, created_at, kind, entity_id, parent_id, group_id, group_name, title, amount, currency, direction, status)
  where h.occurred_on between v_from and v_to
    and (p_kind is null or h.kind = p_kind)
    and (v_search is null or h.title ilike '%' || replace(replace(v_search, '%', '\%'), '_', '\_') || '%'
         or h.group_name ilike '%' || replace(replace(v_search, '%', '\%'), '_', '\_') || '%')
  order by h.occurred_on desc, h.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- Exports : réservés au Premium (restriction commerciale, appliquée côté serveur).
create or replace function public.export_debts(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := app_private.require_uid();
begin
  if not app_private.plan_allows(v_uid, 'exports') then perform app_private.fail('SOLDEO_PLAN_EXPORT_PREMIUM'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'date', b.occurred_on, 'sens', case b.direction when 'lent' then 'Prêt' else 'Emprunt' end,
      'contact', b.counterparty_name, 'motif', b.reason, 'montant', b.principal_amount,
      'rembourse', b.repaid_amount, 'restant', b.remaining_amount, 'devise', b.currency,
      'echeance', b.due_on, 'statut', b.display_status) order by b.occurred_on desc)
    from public.debt_balances b
   where b.owner_id = v_uid and b.occurred_on between coalesce(p_from, '-infinity'::date) and coalesce(p_to, 'infinity'::date)),
    '[]'::jsonb);
end $$;

create or replace function public.export_group(p_group_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := app_private.require_uid();
begin
  -- Un membre sur le départ peut exporter son historique (offert même en gratuit).
  perform app_private.require_member(p_group_id, v_uid);
  return jsonb_build_object(
    'group', (select jsonb_build_object('name', g.name, 'currency', g.currency) from public.expense_groups g where g.id = p_group_id),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object(
        'date', e.expense_date, 'titre', e.title, 'montant', e.amount, 'payeur', pm.display_name,
        'categorie', c.label_fr, 'statut', e.status) order by e.expense_date desc)
       from public.expenses e join public.group_members pm on pm.id = e.paid_by_member_id
       join public.expense_categories c on c.code = e.category
      where e.group_id = p_group_id), '[]'::jsonb),
    'settlements', coalesce((select jsonb_agg(jsonb_build_object(
        'date', s.settled_on, 'de', fm.display_name, 'vers', tm.display_name, 'montant', s.amount, 'statut', s.status)
        order by s.settled_on desc)
       from public.group_settlements s join public.group_members fm on fm.id = s.from_member_id
       join public.group_members tm on tm.id = s.to_member_id where s.group_id = p_group_id), '[]'::jsonb),
    'balances', coalesce((select jsonb_agg(jsonb_build_object('membre', b.display_name, 'paye', b.paid, 'parts', b.owed,
        'verse', b.settled_out, 'recu', b.settled_in, 'solde', b.net) order by b.joined_at)
       from public.group_member_balances b where b.group_id = p_group_id), '[]'::jsonb));
end $$;

revoke execute on function public.get_dashboard_summary(), public.get_history(date, date, text, text, integer, integer),
  public.export_debts(date, date), public.export_group(uuid) from public, anon;
grant execute on function public.get_dashboard_summary(), public.get_history(date, date, text, text, integer, integer),
  public.export_debts(date, date), public.export_group(uuid) to authenticated;
