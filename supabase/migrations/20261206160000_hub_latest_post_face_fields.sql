-- Hub Creator latest post face (2026-12-06).
-- latest_post also returns text_align / vertical_align / slide_count so the Content
-- preview can draw the feed PostCover face without remorphing.
-- Browser still calls only hub_analytics() — no new direct database call.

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
  v_week_end timestamptz := v_week_start + interval '7 days';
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
      select count(*) from (
        select c.id from public.comments c
          join public.posts po on po.id = c.post_id and po.author_id = v_uid
         where c.created_at >= v_week_start and c.author_id is distinct from v_uid
        union all
        select c.id from public.comments c
          join public.shorts s on s.id = c.short_id and s.author_user_id = v_uid and s.deleted_at is null
         where c.created_at >= v_week_start and c.author_id is distinct from v_uid
        union all
        select c.id from public.comments c
          join public.turismo_posts tp on tp.id = c.story_id and tp.user_id = v_uid
         where c.created_at >= v_week_start and c.author_id is distinct from v_uid
      ) owned_comments_week
    ),
    'unanswered_comments', (
      select count(*) from public.comments c
      join public.posts po on po.id = c.post_id and po.author_id = v_uid
       where c.parent_id is null
         and c.created_at >= v_week_start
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
        select count(*) from (
          select c.id from public.comments c
            join public.posts po on po.id = c.post_id and po.author_id = v_uid
           where c.created_at >= (v_day_28::timestamp at time zone v_zone)
             and c.author_id is distinct from v_uid
          union all
          select c.id from public.comments c
            join public.shorts s on s.id = c.short_id and s.author_user_id = v_uid and s.deleted_at is null
           where c.created_at >= (v_day_28::timestamp at time zone v_zone)
             and c.author_id is distinct from v_uid
          union all
          select c.id from public.comments c
            join public.turismo_posts tp on tp.id = c.story_id and tp.user_id = v_uid
           where c.created_at >= (v_day_28::timestamp at time zone v_zone)
             and c.author_id is distinct from v_uid
        ) owned_comments_28d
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
        select count(*) from (
          select c.id from public.comments c
            join public.posts po on po.id = c.post_id and po.author_id = v_uid
           where c.created_at >= (v_day_56::timestamp at time zone v_zone)
             and c.created_at < (v_day_28::timestamp at time zone v_zone)
             and c.author_id is distinct from v_uid
          union all
          select c.id from public.comments c
            join public.shorts s on s.id = c.short_id and s.author_user_id = v_uid and s.deleted_at is null
           where c.created_at >= (v_day_56::timestamp at time zone v_zone)
             and c.created_at < (v_day_28::timestamp at time zone v_zone)
             and c.author_id is distinct from v_uid
          union all
          select c.id from public.comments c
            join public.turismo_posts tp on tp.id = c.story_id and tp.user_id = v_uid
           where c.created_at >= (v_day_56::timestamp at time zone v_zone)
             and c.created_at < (v_day_28::timestamp at time zone v_zone)
             and c.author_id is distinct from v_uid
        ) owned_comments_prev_28d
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
        'id', x.id,
        'kind', x.kind,
        'title', x.title,
        'content', x.content,
        'image_url', x.image_url,
        'youtube_url', x.youtube_url,
        'background_id', x.background_id,
        'text_align', x.text_align,
        'vertical_align', x.vertical_align,
        'slide_count', x.slide_count,
        'poster_path', x.poster_path,
        'thumbnail_path', x.thumbnail_path,
        'created_at', x.created_at,
        'likes_count', x.likes_count,
        'comments_count', x.comments_count,
        'views_count', x.views_count
      )
      from (
        select
          po.id,
          'post'::text as kind,
          po.title,
          left(coalesce(po.content, ''), 180) as content,
          po.image_url,
          po.youtube_url,
          po.background_id,
          po.text_align,
          po.vertical_align,
          (select count(*)::integer from public.post_slides ps where ps.post_id = po.id) as slide_count,
          null::text as poster_path,
          null::text as thumbnail_path,
          po.created_at,
          po.likes_count,
          po.comments_count,
          po.views_count
        from public.posts po
        where po.author_id = v_uid and po.status = 'approved'
        union all
        select
          s.id,
          'short'::text as kind,
          null::text as title,
          left(coalesce(s.caption, ''), 180) as content,
          null::text as image_url,
          null::text as youtube_url,
          null::text as background_id,
          null::text as text_align,
          null::text as vertical_align,
          0 as slide_count,
          s.poster_path,
          s.thumbnail_path,
          s.created_at,
          s.likes_count,
          s.comments_count,
          s.views_count
        from public.shorts s
        where s.author_user_id = v_uid
          and s.status = 'published'
          and s.deleted_at is null
      ) x
      order by x.created_at desc nulls last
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
           and c.created_at >= v_week_start
           and c.author_id is distinct from v_uid
           and not exists (
             select 1 from public.comments r
              where r.parent_id = c.id and r.author_id = v_uid
           )
         order by c.created_at desc
         limit 8
      ) x
    ), '[]'::jsonb),
    'appointments_this_week', coalesce((
      select jsonb_agg(row_to_json(x) order by x.starts_at, x.id) from (
        select b.id,
               b.status,
               b.starts_at,
               b.ends_at,
               b.time_zone,
               b.zone_assumed,
               b.mode,
               b.user_id as client_id,
               p.full_name as client_name,
               p.avatar_url as client_avatar,
               coalesce(s.title, '') as service_title
          from public.bookings b
          left join public.profiles p on p.id = b.user_id
          left join public.services s on s.id = b.service_id
         where b.business_id = v_business_id
           and b.status in ('pending', 'approved')
           and b.starts_at >= greatest(now(), v_week_start)
           and b.starts_at < v_week_end
         order by b.starts_at, b.id
         limit 8
      ) x
    ), '[]'::jsonb)
  );
end;
$$;


revoke all on function public.hub_analytics() from public, anon;
grant execute on function public.hub_analytics() to authenticated;
