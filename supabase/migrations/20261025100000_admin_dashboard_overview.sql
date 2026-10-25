-- The staff console's admin dashboard in one read (the owner, 2026-10-24: the admin dashboard like
-- the reference video, "sem pesar a plataforma").
--
-- The 'geral' tab used to download whole tables into the browser — every profile, post, booking,
-- service, business page, group membership and admin message — only to count them by month. That
-- grows with the platform, and past PostgREST's row cap it also counted wrong. This function
-- returns the aggregates instead: totals, the last 30 days against the 30 before, six months of
-- sign-ups, posts and bookings, the business pages by status, the largest communities and the
-- most active authors, and the work queues waiting for someone.
--
-- Who: an administrator, or an active worker holding 'geral' — the same people the tab is shown
-- to — and only from a session that passed the second factor (aal2), as every staff console
-- session has. Each work queue is counted only for whoever may open that queue (null otherwise).
-- Read-only (STABLE), no arguments, nothing from the caller reaches the SQL.

create or replace function public.admin_dashboard_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := now();
  v_30 timestamptz := v_now - interval '30 days';
  v_60 timestamptz := v_now - interval '60 days';
  v_first_month timestamptz := date_trunc('month', v_now) - interval '5 months';
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.worker_has_permission('geral'))
     or coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'admin dashboard: not allowed' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'generated_at', v_now,
    'totals', jsonb_build_object(
      'users', (select count(*) from public.profiles),
      'businesses', (select count(*) from public.business_profiles),
      'posts', (select count(*) from public.posts),
      'tourism_posts', (select count(*) from public.posts where is_turismo),
      'services', (select count(*) from public.services where archived_at is null),
      'bookings', (select count(*) from public.bookings),
      'groups', (select count(*) from public.community_groups),
      'memberships', (select count(*) from public.group_members)
    ),
    'last_30_days', jsonb_build_object(
      'users', (select count(*) from public.profiles where created_at >= v_30),
      'posts', (select count(*) from public.posts where created_at >= v_30),
      'bookings', (select count(*) from public.bookings where created_at >= v_30)
    ),
    'previous_30_days', jsonb_build_object(
      'users', (select count(*) from public.profiles where created_at >= v_60 and created_at < v_30),
      'posts', (select count(*) from public.posts where created_at >= v_60 and created_at < v_30),
      'bookings', (select count(*) from public.bookings where created_at >= v_60 and created_at < v_30)
    ),
    'months', (
      with months as (
        select generate_series(v_first_month, date_trunc('month', v_now), interval '1 month') as month
      ), users as (
        select date_trunc('month', created_at) as month, count(*) as n
          from public.profiles where created_at >= v_first_month group by 1
      ), posts as (
        select date_trunc('month', created_at) as month, count(*) as n
          from public.posts where created_at >= v_first_month group by 1
      ), bookings as (
        select date_trunc('month', created_at) as month, count(*) as n
          from public.bookings where created_at >= v_first_month group by 1
      )
      select jsonb_agg(jsonb_build_object(
               'month', to_char(months.month, 'YYYY-MM'),
               'users', coalesce(users.n, 0),
               'posts', coalesce(posts.n, 0),
               'bookings', coalesce(bookings.n, 0))
             order by months.month)
        from months
        left join users on users.month = months.month
        left join posts on posts.month = months.month
        left join bookings on bookings.month = months.month
    ),
    'business_status', (
      select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb)
        from (select coalesce(status, 'unknown') as status, count(*) as n from public.business_profiles group by 1) s
    ),
    'top_groups', (
      select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'members', g.members) order by g.members desc, g.name), '[]'::jsonb)
        from (
          select cg.id, cg.name, count(*) as members
            from public.community_groups cg
            join public.group_members gm on gm.group_id = cg.id
           group by cg.id, cg.name
           order by count(*) desc, cg.name
           limit 6
        ) g
    ),
    'top_authors', (
      select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'posts', a.posts) order by a.posts desc, a.name), '[]'::jsonb)
        from (
          select pr.id, pr.full_name as name, count(*) as posts
            from public.posts po
            join public.profiles pr on pr.id = po.author_id
           where po.created_at >= v_30
           group by pr.id, pr.full_name
           order by count(*) desc, pr.full_name
           limit 5
        ) a
    ),
    'attention', jsonb_build_object(
      'approvals', case when public.fin_can_moderate()
        then (select coalesce(sum(m.pending_count), 0) from public.fin_pending_approval_modules() m) end,
      'reports', case when v_admin or public.worker_has_permission('reports')
        then (select count(*) from public.reports where status = 'pending') end,
      'activations', case when v_admin or public.worker_has_permission('activations')
        then (select count(*) from public.activation_requests where status = 'pending') end,
      'verifications', case when v_admin or public.worker_has_permission('verifications')
        then (select count(*) from public.specialist_verifications where status = 'PENDING') end
    )
  );
end;
$$;

revoke all on function public.admin_dashboard_overview() from public, anon;
grant execute on function public.admin_dashboard_overview() to authenticated;

comment on function public.admin_dashboard_overview() is
  'Staff console admin dashboard aggregates (administrators and workers with geral, aal2 only). Read-only.';
