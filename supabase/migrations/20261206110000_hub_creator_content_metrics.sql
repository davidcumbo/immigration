-- Creator Dashboard content metrics for the specialist Hub (2026-12-06).
--
-- Creates real post-view counting (posts had no views), daily post view rollups for
-- period filters, profile page view counting for specialists, and extends
-- hub_analytics() with views / engagement / week goals / unanswered comments /
-- latest post — without inventing zeros for surfaces that still cannot be measured.
--
-- Browser still calls only hub_analytics() (no new supabase.rpc site). Recording goes
-- through Worker → these SECURITY DEFINER writers.

-- ── Post views ───────────────────────────────────────────────────────────────────────────

alter table public.posts
  add column if not exists views_count integer not null default 0;

alter table public.posts
  drop constraint if exists posts_views_count_nonneg;
alter table public.posts
  add constraint posts_views_count_nonneg check (views_count >= 0);

drop trigger if exists zz_pin_counters on public.posts;
create trigger zz_pin_counters before insert or update on public.posts
  for each row execute function public.pin_engagement_counters(
    'likes_count', 'comments_count', 'reposts_count', 'views_count'
  );

create table if not exists public.post_views (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  unique (post_id, viewer_id)
);

create index if not exists idx_post_views_post_viewed
  on public.post_views (post_id, viewed_at desc);
create index if not exists idx_post_views_viewed
  on public.post_views (viewed_at desc);

alter table public.post_views enable row level security;
revoke all on public.post_views from public, anon, authenticated;

create table if not exists public.post_daily_metrics (
  post_id uuid not null references public.posts(id) on delete cascade,
  day date not null,
  views integer not null default 0,
  unique_viewers integer not null default 0,
  primary key (post_id, day),
  constraint post_daily_metrics_views_nonneg check (views >= 0),
  constraint post_daily_metrics_unique_nonneg check (unique_viewers >= 0)
);

alter table public.post_daily_metrics enable row level security;
revoke all on public.post_daily_metrics from public, anon, authenticated;

create table if not exists public.specialist_profile_views (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  unique (profile_id, viewer_id)
);

create index if not exists idx_specialist_profile_views_profile_viewed
  on public.specialist_profile_views (profile_id, viewed_at desc);
create index if not exists idx_specialist_profile_views_viewed
  on public.specialist_profile_views (viewed_at desc);

alter table public.specialist_profile_views enable row level security;
revoke all on public.specialist_profile_views from public, anon, authenticated;

create or replace function public.increment_post_views(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_viewer uuid := auth.uid();
  v_owner uuid;
  v_was_unique boolean := false;
begin
  if v_viewer is null or p_post_id is null then
    return;
  end if;

  select po.author_id into v_owner from public.posts po where po.id = p_post_id;
  if v_owner is null or v_owner is not distinct from v_viewer then
    return;
  end if;

  update public.posts
     set views_count = views_count + 1
   where id = p_post_id;

  insert into public.post_views (post_id, viewer_id)
  values (p_post_id, v_viewer)
  on conflict (post_id, viewer_id) do update
    set viewed_at = now()
  returning (xmax = 0) into v_was_unique;

  insert into public.post_daily_metrics (post_id, day, views, unique_viewers)
  values (
    p_post_id,
    (now() at time zone 'utc')::date,
    1,
    case when v_was_unique then 1 else 0 end
  )
  on conflict (post_id, day) do update
    set views = public.post_daily_metrics.views + 1,
        unique_viewers = public.post_daily_metrics.unique_viewers
          + case when excluded.unique_viewers > 0 then 1 else 0 end;
end;
$$;

revoke all on function public.increment_post_views(uuid) from public, anon;
grant execute on function public.increment_post_views(uuid) to authenticated;

create or replace function public.record_post_views_batch(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_id uuid;
  v_count integer := 0;
  v_ids uuid[];
begin
  if auth.uid() is null or p_ids is null then
    return 0;
  end if;
  -- Cap a hand-made request; the Feed sends a short visible page.
  v_ids := (select array_agg(distinct x) from unnest(p_ids[1:40]) as x where x is not null);
  if v_ids is null then
    return 0;
  end if;
  foreach v_id in array v_ids loop
    perform public.increment_post_views(v_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.record_post_views_batch(uuid[]) from public, anon;
grant execute on function public.record_post_views_batch(uuid[]) to authenticated;

create or replace function public.increment_specialist_profile_view(p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_viewer uuid := auth.uid();
begin
  if v_viewer is null or p_profile_id is null or p_profile_id is not distinct from v_viewer then
    return;
  end if;
  -- Only count when the profile owns a specialist page (Hub creator metrics).
  if not exists (
    select 1 from public.business_profiles bp
     where bp.owner_id = p_profile_id and bp.status = 'active'
  ) then
    return;
  end if;

  insert into public.specialist_profile_views (profile_id, viewer_id)
  values (p_profile_id, v_viewer)
  on conflict (profile_id, viewer_id) do update
    set viewed_at = now()
  where public.specialist_profile_views.viewed_at < now() - interval '1 day';
end;
$$;

revoke all on function public.increment_specialist_profile_view(uuid) from public, anon;
grant execute on function public.increment_specialist_profile_view(uuid) to authenticated;

-- ── hub_analytics: Creator content metrics ───────────────────────────────────────────────

create or replace function public.hub_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid := public.hub_require_business();
  v_uid uuid := auth.uid();
  v_zone text := (select coalesce(bp.timezone, 'UTC') from public.business_profiles bp where bp.id = v_business_id);
  v_week_start timestamptz := date_trunc('week', timezone(v_zone, now())) at time zone v_zone;
  v_today date := (timezone(v_zone, now()))::date;
  v_day_7 date := v_today - 6;
  v_day_28 date := v_today - 27;
  v_day_56 date := v_today - 55;
  v_day_prev_end date := v_today - 28;
begin
  return jsonb_build_object(
    'followers', (
      select count(*) from public.business_followers f where f.business_id = v_business_id
    ),
    'posts', (
      select count(*) from public.posts po where po.author_id = v_uid
    ),
    'services', (
      select count(*) from public.services s where s.business_id = v_business_id
    ),
    'bookings_total', (
      select count(*) from public.bookings b where b.business_id = v_business_id
    ),
    'bookings_approved', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status in ('approved', 'completed')
    ),
    'bookings_pending', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'distinct_clients', (
      select count(distinct b.user_id) from public.bookings b
       where b.business_id = v_business_id and b.user_id is not null
    ),
    'reviews_count', (
      select count(*) from public.reviews r where r.business_id = v_business_id
    ),
    'rating', (
      select round(avg(r.rating)::numeric, 1) from public.reviews r
       where r.business_id = v_business_id and r.rating is not null
    ),
    'bookings_by_month', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select to_char(date_trunc('month', b.starts_at at time zone v_zone), 'YYYY-MM') as month,
               count(*) as total,
               count(*) filter (where b.status in ('approved', 'completed')) as approved
          from public.bookings b
         where b.business_id = v_business_id
           and b.starts_at >= ((now() at time zone v_zone)::date - interval '6 months') at time zone v_zone
         group by 1 order by 1
      ) x
    ), '[]'::jsonb),

    'shorts', (
      select count(*) from public.shorts s
       where s.author_user_id = v_uid and s.status = 'published' and s.deleted_at is null
    ),
    'stories', (
      select count(*) from public.turismo_posts tp
       where tp.user_id = v_uid and tp.status = 'ready'
    ),
    'posts_this_week', (
      select count(*) from public.posts po
       where po.author_id = v_uid and po.status = 'approved' and po.created_at >= v_week_start
    ),
    'stories_this_week', (
      select count(*) from public.turismo_posts tp
       where tp.user_id = v_uid and tp.status = 'ready' and tp.created_at >= v_week_start
    ),
    'comments_this_week', (
      select count(*) from public.comments c
       where c.created_at >= v_week_start
         and c.author_id is distinct from v_uid
         and (
           exists (select 1 from public.posts po where po.id = c.post_id and po.author_id = v_uid)
           or exists (select 1 from public.shorts s where s.id = c.short_id and s.author_user_id = v_uid and s.deleted_at is null)
           or exists (select 1 from public.turismo_posts tp where tp.id = c.story_id and tp.user_id = v_uid)
         )
    ),
    'unanswered_comments', (
      select count(*) from public.comments c
      join public.posts po on po.id = c.post_id and po.author_id = v_uid
       where c.parent_id is null
         and c.author_id is distinct from v_uid
         and not exists (
           select 1 from public.comments r
            where r.parent_id = c.id and r.author_id = v_uid
         )
    ),
    'views', (
      coalesce((select sum(po.views_count) from public.posts po where po.author_id = v_uid), 0)
      + coalesce((select sum(s.views_count) from public.shorts s where s.author_user_id = v_uid and s.status = 'published' and s.deleted_at is null), 0)
      + coalesce((select sum(tp.views_count) from public.turismo_posts tp where tp.user_id = v_uid), 0)
      + coalesce((select count(*) from public.specialist_profile_views spv where spv.profile_id = v_uid), 0)
    ),
    'views_28d', (
      coalesce((
        select sum(m.views) from public.post_daily_metrics m
        join public.posts po on po.id = m.post_id
         where po.author_id = v_uid and m.day between v_day_28 and v_today
      ), 0)
      + coalesce((
        select sum(m.views) from public.short_daily_metrics m
        join public.shorts s on s.id = m.short_id
         where s.author_user_id = v_uid and s.deleted_at is null and m.day between v_day_28 and v_today
      ), 0)
      + coalesce((
        select count(*) from public.turismo_post_views tv
        join public.turismo_posts tp on tp.id = tv.post_id
         where tp.user_id = v_uid and tv.viewed_at >= (v_day_28::timestamp at time zone v_zone)
      ), 0)
      + coalesce((
        select count(*) from public.specialist_profile_views spv
         where spv.profile_id = v_uid and spv.viewed_at >= (v_day_28::timestamp at time zone v_zone)
      ), 0)
    ),
    'views_7d', (
      coalesce((
        select sum(m.views) from public.post_daily_metrics m
        join public.posts po on po.id = m.post_id
         where po.author_id = v_uid and m.day between v_day_7 and v_today
      ), 0)
      + coalesce((
        select sum(m.views) from public.short_daily_metrics m
        join public.shorts s on s.id = m.short_id
         where s.author_user_id = v_uid and s.deleted_at is null and m.day between v_day_7 and v_today
      ), 0)
      + coalesce((
        select count(*) from public.turismo_post_views tv
        join public.turismo_posts tp on tp.id = tv.post_id
         where tp.user_id = v_uid and tv.viewed_at >= (v_day_7::timestamp at time zone v_zone)
      ), 0)
      + coalesce((
        select count(*) from public.specialist_profile_views spv
         where spv.profile_id = v_uid and spv.viewed_at >= (v_day_7::timestamp at time zone v_zone)
      ), 0)
    ),
    'views_today', (
      coalesce((
        select sum(m.views) from public.post_daily_metrics m
        join public.posts po on po.id = m.post_id
         where po.author_id = v_uid and m.day = v_today
      ), 0)
      + coalesce((
        select sum(m.views) from public.short_daily_metrics m
        join public.shorts s on s.id = m.short_id
         where s.author_user_id = v_uid and s.deleted_at is null and m.day = v_today
      ), 0)
      + coalesce((
        select count(*) from public.turismo_post_views tv
        join public.turismo_posts tp on tp.id = tv.post_id
         where tp.user_id = v_uid and tv.viewed_at >= (v_today::timestamp at time zone v_zone)
      ), 0)
      + coalesce((
        select count(*) from public.specialist_profile_views spv
         where spv.profile_id = v_uid and spv.viewed_at >= (v_today::timestamp at time zone v_zone)
      ), 0)
    ),
    'views_prev_28d', (
      coalesce((
        select sum(m.views) from public.post_daily_metrics m
        join public.posts po on po.id = m.post_id
         where po.author_id = v_uid and m.day between v_day_56 and v_day_prev_end
      ), 0)
      + coalesce((
        select sum(m.views) from public.short_daily_metrics m
        join public.shorts s on s.id = m.short_id
         where s.author_user_id = v_uid and s.deleted_at is null and m.day between v_day_56 and v_day_prev_end
      ), 0)
      + coalesce((
        select count(*) from public.turismo_post_views tv
        join public.turismo_posts tp on tp.id = tv.post_id
         where tp.user_id = v_uid
           and tv.viewed_at >= (v_day_56::timestamp at time zone v_zone)
           and tv.viewed_at < (v_day_28::timestamp at time zone v_zone)
      ), 0)
      + coalesce((
        select count(*) from public.specialist_profile_views spv
         where spv.profile_id = v_uid
           and spv.viewed_at >= (v_day_56::timestamp at time zone v_zone)
           and spv.viewed_at < (v_day_28::timestamp at time zone v_zone)
      ), 0)
    ),
    'engagement', (
      coalesce((
        select sum(po.likes_count + po.comments_count + po.reposts_count)
          from public.posts po where po.author_id = v_uid
      ), 0)
      + coalesce((
        select sum(s.likes_count + s.comments_count)
          from public.shorts s
         where s.author_user_id = v_uid and s.status = 'published' and s.deleted_at is null
      ), 0)
      + coalesce((
        select sum(tp.reactions_count + tp.comments_count)
          from public.turismo_posts tp where tp.user_id = v_uid
      ), 0)
    ),
    'engagement_28d', (
      coalesce((
        select count(*) from public.stamps st
        join public.posts po on po.id = st.post_id
         where po.author_id = v_uid and st.created_at >= (v_day_28::timestamp at time zone v_zone)
      ), 0)
      + coalesce((
        select count(*) from public.comments c
         where c.created_at >= (v_day_28::timestamp at time zone v_zone)
           and c.author_id is distinct from v_uid
           and (
             exists (select 1 from public.posts po where po.id = c.post_id and po.author_id = v_uid)
             or exists (select 1 from public.shorts s where s.id = c.short_id and s.author_user_id = v_uid and s.deleted_at is null)
             or exists (select 1 from public.turismo_posts tp where tp.id = c.story_id and tp.user_id = v_uid)
           )
      ), 0)
    ),
    'engagement_prev_28d', (
      coalesce((
        select count(*) from public.stamps st
        join public.posts po on po.id = st.post_id
         where po.author_id = v_uid
           and st.created_at >= (v_day_56::timestamp at time zone v_zone)
           and st.created_at < (v_day_28::timestamp at time zone v_zone)
      ), 0)
      + coalesce((
        select count(*) from public.comments c
         where c.created_at >= (v_day_56::timestamp at time zone v_zone)
           and c.created_at < (v_day_28::timestamp at time zone v_zone)
           and c.author_id is distinct from v_uid
           and (
             exists (select 1 from public.posts po where po.id = c.post_id and po.author_id = v_uid)
             or exists (select 1 from public.shorts s where s.id = c.short_id and s.author_user_id = v_uid and s.deleted_at is null)
             or exists (select 1 from public.turismo_posts tp where tp.id = c.story_id and tp.user_id = v_uid)
           )
      ), 0)
    ),
    'follows_28d', (
      select count(*) from public.business_followers f
       where f.business_id = v_business_id
         and f.created_at >= (v_day_28::timestamp at time zone v_zone)
    ),
    'follows_prev_28d', (
      select count(*) from public.business_followers f
       where f.business_id = v_business_id
         and f.created_at >= (v_day_56::timestamp at time zone v_zone)
         and f.created_at < (v_day_28::timestamp at time zone v_zone)
    ),
    'latest_post', (
      select jsonb_build_object(
        'id', po.id,
        'title', po.title,
        'content', left(coalesce(po.content, ''), 180),
        'image_url', po.image_url,
        'youtube_url', po.youtube_url,
        'background_id', po.background_id,
        'created_at', po.created_at,
        'likes_count', po.likes_count,
        'comments_count', po.comments_count,
        'views_count', po.views_count
      )
      from public.posts po
      where po.author_id = v_uid and po.status = 'approved'
      order by po.created_at desc nulls last
      limit 1
    ),
    'unanswered_comment_rows', coalesce((
      select jsonb_agg(row_to_json(x) order by x.created_at desc) from (
        select c.id,
               c.content,
               c.created_at,
               c.post_id,
               p.full_name as author_name,
               p.avatar_url as author_avatar
          from public.comments c
          join public.posts po on po.id = c.post_id and po.author_id = v_uid
          join public.profiles p on p.id = c.author_id
         where c.parent_id is null
           and c.author_id is distinct from v_uid
           and not exists (
             select 1 from public.comments r
              where r.parent_id = c.id and r.author_id = v_uid
           )
         order by c.created_at desc
         limit 8
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.hub_analytics() from public, anon;
grant execute on function public.hub_analytics() to authenticated;
