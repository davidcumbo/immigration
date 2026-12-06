-- Creator explorer: four content columns (2026-12-06).
-- Returns up to 5 of each kind so the explorer can show separate rails:
-- recommendable articles, high-interaction posts, external videos, high-interaction Shorts.
-- Requires 20261206181000_creator_explorer_articles_engagement.

create or replace function public.creator_explorer(p_limit integer default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := least(greatest(coalesce(p_limit, 12), 1), 24);
  -- Hard cap per content column (articles / posts / external videos / Shorts).
  v_col integer := 5;
  v_creators jsonb;
  v_content jsonb;
begin
  if v_uid is null then
    return jsonb_build_object(
      'creators', '[]'::jsonb,
      'content', '[]'::jsonb
    );
  end if;

  with specialists as (
    select
      bp.id as business_id,
      bp.owner_id,
      coalesce(nullif(btrim(bp.business_name), ''), nullif(btrim(bp.name), ''), p.full_name, p.username, '—') as display_name,
      p.username,
      coalesce(nullif(btrim(bp.logo_url), ''), nullif(btrim(p.avatar_url), '')) as avatar_url,
      bp.is_verified,
      (
        select count(*)::integer
        from public.bookings b
        where b.business_id = bp.id
          and b.status in ('approved', 'completed')
      ) as booking_count,
      (
        select count(*)::integer
        from public.business_followers f
        where f.business_id = bp.id
      ) as companion_count,
      coalesce((
        select sum(po.views_count)::bigint
        from public.posts po
        where po.author_id = bp.owner_id
          and po.status = 'approved'
      ), 0) + coalesce((
        select sum(s.views_count)::bigint
        from public.shorts s
        where s.author_user_id = bp.owner_id
          and s.status = 'published'
          and s.deleted_at is null
      ), 0) as content_views
    from public.business_profiles bp
    join public.profiles p on p.id = bp.owner_id
    where bp.owner_id is distinct from v_uid
      and coalesce(bp.status, 'active') = 'active'
      and (bp.deactivated_until is null or bp.deactivated_until < now())
      and not coalesce(p.is_banned, false)
      and coalesce(p.status, 'active') = 'active'
      and (p.deactivated_until is null or p.deactivated_until < now())
      and not public.users_are_blocked(v_uid, bp.owner_id)
      and exists (
        select 1 from public.services svc
        where svc.business_id = bp.id
          and svc.status = 'active'
          and not coalesce(svc.paused, false)
      )
  ),
  top_creators as (
    select *
    from specialists
    where booking_count > 0 or content_views > 0 or companion_count > 0
    order by booking_count desc, content_views desc, companion_count desc, display_name nulls last, owner_id
    limit v_limit
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.owner_id,
        'business_id', c.business_id,
        'full_name', left(c.display_name, 120),
        'username', left(coalesce(c.username, ''), 64),
        'avatar_url', c.avatar_url,
        'is_verified', coalesce(c.is_verified, false),
        'booking_count', c.booking_count,
        'companion_count', c.companion_count,
        'content_views', c.content_views
      )
      order by c.booking_count desc, c.content_views desc, c.companion_count desc, c.display_name nulls last, c.owner_id
    ),
    '[]'::jsonb
  )
  into v_creators
  from top_creators c;

  with owned as (
    select bp.owner_id
    from public.business_profiles bp
    join public.profiles p on p.id = bp.owner_id
    where coalesce(bp.status, 'active') = 'active'
      and (bp.deactivated_until is null or bp.deactivated_until < now())
      and not coalesce(p.is_banned, false)
      and coalesce(p.status, 'active') = 'active'
      and (p.deactivated_until is null or p.deactivated_until < now())
      and not public.users_are_blocked(v_uid, bp.owner_id)
  ),
  ranked_content as (
    -- Recommendable specialist articles (at least one Sim), when present.
    (
      select
        a.id,
        'article'::text as kind,
        a.author_id,
        left(coalesce(nullif(btrim(a.title), ''), '—'), 120) as title,
        left(coalesce(a.summary, a.content, ''), 180) as content,
        nullif(btrim(a.cover_image), '') as image_url,
        null::text as video_url,
        null::text as background_id,
        null::text as text_align,
        null::text as vertical_align,
        null::text as poster_path,
        null::text as thumbnail_path,
        left(coalesce(nullif(btrim(a.slug), ''), ''), 160) as slug,
        coalesce(a.recommend_yes_count, 0)::integer as recommend_yes_count,
        coalesce(a.recommend_yes_count, 0)::integer as engagement_score,
        coalesce(a.recommend_yes_count, 0)::integer as views_count,
        a.created_at
      from public.blog_posts a
      where coalesce(a.is_published, false) = true
        and coalesce(a.is_news, false) = false
        and a.author_id in (select owner_id from owned)
        and a.author_id is distinct from v_uid
        and coalesce(a.recommend_yes_count, 0) > 0
      order by a.recommend_yes_count desc, a.created_at desc nulls last, a.id
      limit v_col
    )
    union all
    -- Posts with the most interactions (no external video link).
    (
      select
        po.id,
        'post'::text as kind,
        po.author_id,
        left(coalesce(nullif(btrim(po.title), ''), left(coalesce(po.content, ''), 80), '—'), 120) as title,
        left(coalesce(po.content, ''), 180) as content,
        nullif(btrim(po.image_url), '') as image_url,
        null::text as video_url,
        nullif(btrim(po.background_id), '') as background_id,
        po.text_align,
        po.vertical_align,
        null::text as poster_path,
        null::text as thumbnail_path,
        null::text as slug,
        0::integer as recommend_yes_count,
        (
          coalesce(po.likes_count, 0)
          + 2 * coalesce(po.comments_count, 0)
          + 3 * coalesce(po.reposts_count, 0)
        )::integer as engagement_score,
        coalesce(po.views_count, 0)::integer as views_count,
        po.created_at
      from public.posts po
      where po.status = 'approved'
        and po.author_id in (select owner_id from owned)
        and po.author_id is distinct from v_uid
        and nullif(btrim(po.youtube_url), '') is null
        and (
          coalesce(po.likes_count, 0)
          + 2 * coalesce(po.comments_count, 0)
          + 3 * coalesce(po.reposts_count, 0)
          + coalesce(po.views_count, 0)
        ) > 0
      order by (
          coalesce(po.likes_count, 0)
          + 2 * coalesce(po.comments_count, 0)
          + 3 * coalesce(po.reposts_count, 0)
        ) desc,
        po.views_count desc,
        po.created_at desc nulls last,
        po.id
      limit v_col
    )
    union all
    -- External videos (posts with a stored video link), by engagement.
    (
      select
        po.id,
        'video'::text as kind,
        po.author_id,
        left(coalesce(nullif(btrim(po.title), ''), left(coalesce(po.content, ''), 80), '—'), 120) as title,
        left(coalesce(po.content, ''), 180) as content,
        nullif(btrim(po.image_url), '') as image_url,
        nullif(btrim(po.youtube_url), '') as video_url,
        nullif(btrim(po.background_id), '') as background_id,
        po.text_align,
        po.vertical_align,
        null::text as poster_path,
        null::text as thumbnail_path,
        null::text as slug,
        0::integer as recommend_yes_count,
        (
          coalesce(po.likes_count, 0)
          + 2 * coalesce(po.comments_count, 0)
          + 3 * coalesce(po.reposts_count, 0)
        )::integer as engagement_score,
        coalesce(po.views_count, 0)::integer as views_count,
        po.created_at
      from public.posts po
      where po.status = 'approved'
        and po.author_id in (select owner_id from owned)
        and po.author_id is distinct from v_uid
        and nullif(btrim(po.youtube_url), '') is not null
        and (
          coalesce(po.likes_count, 0)
          + 2 * coalesce(po.comments_count, 0)
          + 3 * coalesce(po.reposts_count, 0)
          + coalesce(po.views_count, 0)
        ) > 0
      order by (
          coalesce(po.likes_count, 0)
          + 2 * coalesce(po.comments_count, 0)
          + 3 * coalesce(po.reposts_count, 0)
        ) desc,
        po.views_count desc,
        po.created_at desc nulls last,
        po.id
      limit v_col
    )
    union all
    (
      select
        s.id,
        'short'::text as kind,
        s.author_user_id as author_id,
        left(coalesce(nullif(btrim(s.caption), ''), '—'), 120) as title,
        left(coalesce(s.caption, ''), 180) as content,
        null::text as image_url,
        null::text as video_url,
        null::text as background_id,
        null::text as text_align,
        null::text as vertical_align,
        nullif(btrim(s.poster_path), '') as poster_path,
        nullif(btrim(s.thumbnail_path), '') as thumbnail_path,
        null::text as slug,
        0::integer as recommend_yes_count,
        (
          coalesce(s.likes_count, 0)
          + 2 * coalesce(s.comments_count, 0)
          + 3 * coalesce(s.reposts_count, 0)
        )::integer as engagement_score,
        coalesce(s.views_count, 0)::integer as views_count,
        s.created_at
      from public.shorts s
      where s.status = 'published'
        and s.deleted_at is null
        and s.author_user_id in (select owner_id from owned)
        and s.author_user_id is distinct from v_uid
        and (
          coalesce(s.likes_count, 0)
          + 2 * coalesce(s.comments_count, 0)
          + 3 * coalesce(s.reposts_count, 0)
          + coalesce(s.views_count, 0)
        ) > 0
      order by (
          coalesce(s.likes_count, 0)
          + 2 * coalesce(s.comments_count, 0)
          + 3 * coalesce(s.reposts_count, 0)
        ) desc,
        s.views_count desc,
        s.created_at desc nulls last,
        s.id
      limit v_col
    )
  ),
  top_content as (
    select rc.*,
           p.full_name as author_name,
           p.username as author_username,
           p.avatar_url as author_avatar,
           -- Keep all four kinds (up to 5 each) for separate explorer columns.
           case rc.kind
             when 'article' then 0
             when 'post' then 1
             when 'video' then 2
             else 3
           end as kind_rank
    from ranked_content rc
    join public.profiles p on p.id = rc.author_id
    order by kind_rank,
             rc.engagement_score desc,
             rc.views_count desc,
             rc.created_at desc nulls last,
             rc.id
    limit (v_col * 4)
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'kind', t.kind,
        'title', t.title,
        'content', t.content,
        'image_url', t.image_url,
        'video_url', t.video_url,
        'background_id', t.background_id,
        'text_align', t.text_align,
        'vertical_align', t.vertical_align,
        'poster_path', t.poster_path,
        'thumbnail_path', t.thumbnail_path,
        'slug', nullif(t.slug, ''),
        'recommend_yes_count', t.recommend_yes_count,
        'engagement_score', t.engagement_score,
        'views_count', t.views_count,
        'author_id', t.author_id,
        'author_name', left(coalesce(nullif(btrim(t.author_name), ''), t.author_username, '—'), 120),
        'author_username', left(coalesce(t.author_username, ''), 64),
        'author_avatar', nullif(btrim(t.author_avatar), '')
      )
      order by t.kind_rank, t.engagement_score desc, t.views_count desc, t.created_at desc nulls last, t.id
    ),
    '[]'::jsonb
  )
  into v_content
  from top_content t;

  return jsonb_build_object(
    'creators', coalesce(v_creators, '[]'::jsonb),
    'content', coalesce(v_content, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.creator_explorer(integer) from public, anon;
grant execute on function public.creator_explorer(integer) to authenticated;

comment on function public.creator_explorer(integer) is
  'Specialist explorer: top creators + up to 5 each of recommendable articles, posts, external videos and Shorts.';

notify pgrst, 'reload schema';
