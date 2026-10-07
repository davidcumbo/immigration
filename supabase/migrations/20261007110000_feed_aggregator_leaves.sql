-- Home aggregator — the "leaves" the Worker assembles a Home page from.
-- Architecture plan (2026-10-06/07), phases 2, 10 and 11; the owner's brief of 2026-10-07
-- ("Aggregator + Leaves, listas de IDs pré-ordenadas em segundo plano, hidratação por cache").
-- Written, NOT applied: apply only with the owner's explicit go, after a begin…rollback rehearsal.
--
-- WHAT CHANGES AND WHY
--   Today a Home open asks Postgres to RANK for the viewer (rec_recommend inside
--   feed_viewer_overlay, 74 ms on average, 6 751 calls since 2 Sept), to re-rank the stories
--   (rec_surface_stories: 400 candidates × 3 correlated counts) and to rank the viral Shorts
--   (shorts_viral_feed) — per request, per viewer. Ranking in the database is work proportional
--   to viewers × candidates, and it is the first thing that cannot scale.
--
--   The Facebook shape: each source ("leaf") keeps a PRE-RANKED candidate list that is the same
--   for everyone and is refreshed in the background; the request only orders those ids for one
--   viewer, in memory, with the viewer's own small interest vector; content is then HYDRATED
--   from a cache by id; counters and the viewer's own likes come separately.
--
--   These functions are that split, on the database side:
--     feed_ranker_settings()        the knobs (weights, limits, surfaces) — one row, same for all
--     feed_pool_posts(limit)        candidate posts with their features — same for all
--     feed_pool_stories(limit)      candidate stories with their features — same for all
--     feed_pool_shorts_viral(limit) candidate public Shorts with their features — same for all
--     feed_hydrate_posts(ids)       the rows a page draws, exactly as get_cached_feed_page
--                                   builds them — same for all, cacheable per id
--     feed_viewer_vector()          the ONE per-viewer read: rec_viewer_profile() plus what the
--                                   viewer has already seen and hidden — cached by the Worker
--
--   Scoring itself moves to worker/feed/ranker.ts, a line-by-line port of rec_feed_posts,
--   rec_surface_stories and shorts_viral_feed; the SQL functions stay untouched and keep
--   serving every surface that still calls them, so the two can be compared.
--
-- SAFETY
--   Every pool/hydrate/settings function is VIEWER-INDEPENDENT BY CONSTRUCTION: no auth.uid(),
--   explicit public filters (status = 'approved', visibility = 'public', expires_at > now()),
--   so a shared cache entry warmed by any caller is safe for every caller — the rule every
--   module under worker/cache/ follows. Blocking, likes, "already seen" and followers-only
--   content are applied PER VIEWER after the cache, never stored in it.
--   feed_viewer_vector() is the only function that reads the caller, and it only returns the
--   caller's own data.
--
-- ROLLBACK (additive; nothing existing is altered):
--   drop function public.feed_viewer_vector();
--   drop function public.feed_hydrate_posts(uuid[]);
--   drop function public.feed_pool_shorts_viral(integer);
--   drop function public.feed_pool_stories(integer);
--   drop function public.feed_pool_posts(integer);
--   drop function public.feed_ranker_settings();

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 1. The knobs
-- ════════════════════════════════════════════════════════════════════════════════════════
create or replace function public.feed_ranker_settings()
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'recommendations_enabled', coalesce((select s.recommendations_enabled from public.recommendation_settings s where s.id), false),
    'weights', coalesce((select s.weights from public.recommendation_settings s where s.id), '{}'::jsonb),
    'limits', coalesce((select s.limits from public.recommendation_settings s where s.id), '{}'::jsonb),
    'surfaces', coalesce((select s.surfaces from public.recommendation_settings s where s.id), '{}'::jsonb),
    'shorts_enabled', coalesce((select ss.shorts_enabled from public.shorts_settings ss where ss.id), false),
    'shorts_ranking', coalesce((select ss.ranking from public.shorts_settings ss where ss.id), '{}'::jsonb)
  );
$function$;

revoke all on function public.feed_ranker_settings() from public, anon;
grant execute on function public.feed_ranker_settings() to authenticated, service_role;

comment on function public.feed_ranker_settings() is
  'Ranking knobs for the Worker-side feed ranker (worker/feed/ranker.ts): recommendation weights/limits/surfaces and the Shorts ranking config. Viewer-independent; cached by the Worker.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 2. Candidate pools (viewer-independent)
-- ════════════════════════════════════════════════════════════════════════════════════════
-- The same candidate set rec_feed_posts starts from (its first UNION branch): the newest
-- approved posts without a YouTube link, with the features the scorer reads. The two
-- follow-based branches (posts by followed businesses / followed users) are viewer-specific
-- and are served by the Worker from the viewer's own vector against this pool; a followed
-- author whose posts are older than the pool is the known gap, documented in the ranker.
create or replace function public.feed_pool_posts(p_limit integer default 400)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id,
      'author_id', x.author_id,
      'business_id', x.business_id,
      'created_at', x.created_at,
      'likes_count', coalesce(x.likes_count, 0),
      'comments_count', coalesce(x.comments_count, 0),
      'reposts_count', coalesce(x.reposts_count, 0),
      'topics', coalesce(to_jsonb(t.topics), '[]'::jsonb),
      'country_id', t.country_id
    ) order by x.created_at desc), '[]'::jsonb)
  from (
    select po.id, po.author_id, po.business_id, po.created_at,
           po.likes_count, po.comments_count, po.reposts_count
      from public.posts po
     where po.status = 'approved' and po.youtube_url is null
     order by po.created_at desc
     limit greatest(50, least(coalesce(p_limit, 400), 1000))
  ) x
  left join public.path_content_tags t on t.kind = 'post' and t.target_id = x.id;
$function$;

revoke all on function public.feed_pool_posts(integer) from public, anon;
grant execute on function public.feed_pool_posts(integer) to authenticated, service_role;

comment on function public.feed_pool_posts(integer) is
  'Home feed candidate pool: the newest approved posts with the features rec_feed_posts scores (counters, topics, country). Viewer-independent by construction; refreshed by the Worker in the background and shared by every viewer.';

-- Stories: what rec_surface_stories starts from, minus everything about the viewer. The
-- 30-minute view velocity is a property of the story, not the viewer, so it travels with it.
create or replace function public.feed_pool_stories(p_limit integer default 100)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', tp.id,
      'user_id', tp.user_id,
      'media_url', tp.media_url,
      'description', tp.description,
      'created_at', tp.created_at,
      'expires_at', tp.expires_at,
      'reactions_count', tp.reactions_count,
      'views_count', tp.views_count,
      'full_name', p.full_name,
      'avatar_url', p.avatar_url,
      'media_type', tp.media_type,
      'video_path', tp.video_path,
      'poster_path', tp.poster_path,
      'duration_seconds', tp.duration_seconds,
      'width', tp.width,
      'height', tp.height,
      'background_id', tp.background_id,
      'help_request_id', tp.help_request_id,
      'topics', coalesce(to_jsonb(t.topics), '[]'::jsonb),
      'country_id', t.country_id,
      'recent_views', coalesce(v.n, 0),
      -- The author's groups (at most 20 per account — check_group_limit), so the Worker can
      -- compute rec_surface_stories's shared_groups against the viewer's own list without a
      -- per-candidate join. Group ids are opaque; membership itself is public to signed-in users.
      'author_groups', coalesce(g.ids, '[]'::jsonb)
    ) order by tp.created_at desc), '[]'::jsonb)
  from (
    select *
      from public.turismo_posts tp0
     where (tp0.expires_at is null or tp0.expires_at > now())
       and tp0.status = 'ready'
     order by tp0.created_at desc
     limit greatest(12, least(coalesce(p_limit, 100), 400))
  ) tp
  left join public.profiles p on p.id = tp.user_id
  left join public.path_content_tags t on t.kind = 'story' and t.target_id = tp.id
  left join lateral (
    select count(*)::integer as n
      from public.turismo_post_views tv
     where tv.post_id = tp.id and tv.viewed_at > now() - interval '30 minutes'
  ) v on true
  left join lateral (
    select jsonb_agg(gm.group_id) as ids
      from (select group_id from public.group_members where user_id = tp.user_id limit 20) gm
  ) g on true;
$function$;

revoke all on function public.feed_pool_stories(integer) from public, anon;
grant execute on function public.feed_pool_stories(integer) to authenticated, service_role;

comment on function public.feed_pool_stories(integer) is
  'Stories candidate pool: active ready stories (the rows get_paginated_turismo_posts returns) plus topics, country and 30-minute view velocity. Viewer-independent; the Worker orders them per viewer.';

-- Public Shorts eligible for the viral row: the `eligible` CTE of shorts_viral_feed restricted
-- to visibility = 'public' (followers-only visibility depends on the viewer and stays on the
-- direct path), without the viewer's exclusions, with the features the scorer reads.
create or replace function public.feed_pool_shorts_viral(p_limit integer default 60)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  with r as (
    select ss.ranking, ss.shorts_enabled from public.shorts_settings ss where ss.id
  ),
  knobs as (
    select greatest(1, coalesce((r.ranking->>'viral_window_days')::numeric, 30))::integer as window_days,
           greatest(0, coalesce((r.ranking->>'viral_exceptional_quality')::numeric, 0.30)) as exceptional,
           r.shorts_enabled
      from r
  )
  select case when not coalesce((select k.shorts_enabled from knobs k), false) then '[]'::jsonb else
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'business_page_id', s.business_page_id,
        'page_name', coalesce(bp.business_name, bp.name),
        'page_logo_url', bp.logo_url,
        'page_category', bp.category,
        'page_public_id', bp.public_id,
        'author_user_id', s.author_user_id,
        'caption', s.caption,
        'category', s.category,
        'language', s.language,
        'duration_seconds', s.duration_seconds,
        'width', s.width,
        'height', s.height,
        'aspect_ratio', s.aspect_ratio,
        'playback_type', s.playback_type,
        'video_path', s.video_path,
        'master_manifest_path', s.master_manifest_path,
        'poster_path', s.poster_path,
        'thumbnail_path', s.thumbnail_path,
        'likes_count', s.likes_count,
        'comments_count', s.comments_count,
        'shares_count', s.shares_count,
        'saves_count', s.saves_count,
        'views_count', s.views_count,
        'is_sponsored', s.is_sponsored,
        'published_at', s.published_at,
        'created_at', s.created_at,
        'quality_score', s.quality_score,
        'ranking_score', s.ranking_score,
        'country_id', s.country_id,
        'country_name', co.name
      ) order by s.ranking_score desc, s.published_at desc)
      from (
        select s0.*
          from public.shorts s0, knobs k
         where s0.status = 'published'
           and s0.moderation_status = 'approved'
           and s0.deleted_at is null
           and s0.visibility = 'public'
           and not s0.is_sponsored
           and (
             coalesce(s0.published_at, s0.created_at) >= now() - make_interval(days => k.window_days)
             or s0.quality_score >= k.exceptional
           )
         order by s0.ranking_score desc, s0.published_at desc
         limit greatest(6, least(coalesce(p_limit, 60), 250))
      ) s
      join public.business_profiles bp on bp.id = s.business_page_id
      left join public.countries co on co.id = s.country_id
    ), '[]'::jsonb)
  end;
$function$;

revoke all on function public.feed_pool_shorts_viral(integer) from public, anon;
grant execute on function public.feed_pool_shorts_viral(integer) to authenticated, service_role;

comment on function public.feed_pool_shorts_viral(integer) is
  'Viral Shorts candidate pool: public, published, approved, non-sponsored Shorts inside the viral window (or of exceptional quality), ranked by ranking_score, with the features shorts_viral_feed scores. Viewer-independent; exclusions and affinities are applied per viewer by the Worker.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 3. Hydration — the row a feed card is drawn from, by id
-- ════════════════════════════════════════════════════════════════════════════════════════
-- Byte-identical in shape to get_cached_feed_page's feed_posts rows (20261007101000), so a
-- hydrated post renders through exactly the code path the shared page already uses. SECURITY
-- INVOKER like that function, with the same explicit public filters on top of RLS, so a cache
-- entry warmed by an admin or the author never carries a pending post.
create or replace function public.feed_hydrate_posts(p_ids uuid[])
returns jsonb
language sql
stable
security invoker
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  from (
    select p.id, p.title, p.content, p.image_url, p.background_id, p.youtube_url, p.created_at,
           p.author_id, p.business_id, p.text_align, p.vertical_align,
           p.likes_count, p.comments_count, p.reposts_count,
           p.status, p.moderation_note,
           jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role) as author,
           case when b.id is null then null else jsonb_build_object(
             'id', b.id, 'name', b.business_name, 'avatar', b.logo_url,
             'is_verified', b.is_verified, 'public_id', b.public_id
           ) end as business,
           case when ra.id is null then null else jsonb_build_object(
             'id', ra.id, 'title', ra.title, 'slug', ra.slug,
             'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
           ) end as referenced_article,
           coalesce((
             select jsonb_agg(jsonb_build_object(
               'id', s.id, 'position', s.position, 'background_color', s.background_color,
               'title', s.title, 'content', s.content, 'text_align', s.text_align,
               'vertical_align', s.vertical_align, 'created_at', s.created_at
             ) order by s.position)
             from public.post_slides s where s.post_id = p.id
           ), '[]'::jsonb) as slides,
           coalesce((
             select jsonb_build_object(
               'id', pl.id, 'question', pl.question, 'allow_multiple', pl.allow_multiple,
               'expires_at', pl.expires_at, 'delete_at', pl.delete_at, 'creator_id', pl.creator_id,
               'options', (
                 select jsonb_agg(jsonb_build_object(
                   'id', o.id, 'position', o.position, 'label', o.label, 'votes_count', o.votes_count
                 ) order by o.position)
                 from public.poll_options o where o.poll_id = pl.id
               )
             )
             from public.polls pl where pl.post_id = p.id
           ), null) as poll
      from public.posts p
      left join public.profiles a on a.id = p.author_id
      left join public.business_profiles b on b.id = p.business_id
      left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
      -- Bounded: a page is 20 ids; a hand-made request cannot turn this into a scan.
     where p.id = any ((coalesce(p_ids, '{}'::uuid[]))[1:50])
       and p.status = 'approved' and p.youtube_url is null
  ) x;
$function$;

revoke all on function public.feed_hydrate_posts(uuid[]) from public, anon;
grant execute on function public.feed_hydrate_posts(uuid[]) to authenticated;

comment on function public.feed_hydrate_posts(uuid[]) is
  'Feed cards by id, in the exact shape get_cached_feed_page returns them (approved posts without a YouTube link). Up to 50 ids. Viewer-independent by construction; the Worker caches each row by id.';

-- ════════════════════════════════════════════════════════════════════════════════════════
-- 4. The viewer's vector — the one per-viewer read, cached by the Worker
-- ════════════════════════════════════════════════════════════════════════════════════════
create or replace function public.feed_viewer_vector()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_profile jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  v_profile := public.rec_viewer_profile(v_uid);
  return v_profile || jsonb_build_object(
    -- What the engine already showed this viewer (rec_feed_posts's already_seen / penalty_seen).
    -- Bounded to the most recent entries: the penalty only matters for candidates in the pool.
    'seenPosts', coalesce((
      select jsonb_agg(x.entity_id order by x.last_seen_at desc)
        from (select entity_id, last_seen_at from public.recommendation_exposures
               where user_id = v_uid and entity_kind = 'post'
               order by last_seen_at desc limit 500) x), '[]'::jsonb),
    'seenStories', coalesce((
      select jsonb_agg(x.entity_id order by x.last_seen_at desc)
        from (select entity_id, last_seen_at from public.recommendation_exposures
               where user_id = v_uid and entity_kind = 'story'
               order by last_seen_at desc limit 500) x), '[]'::jsonb),
    -- shorts_viral_feed's affinity_categories: the categories this viewer engaged with most.
    'shortCategories', coalesce((
      select jsonb_agg(x.category order by x.n desc)
        from (select s2.category, count(*) as n
                from public.short_user_signals sig
                join public.shorts s2 on s2.id = sig.short_id
               where sig.user_id = v_uid
                 and (sig.liked or sig.saved or sig.completed or sig.max_percent >= 75)
                 and s2.category is not null
               group by s2.category
               order by count(*) desc limit 5) x), '[]'::jsonb),
    -- Shorts this viewer said "not interested" to, or reported: never shown again.
    'shortsHidden', coalesce((
      select jsonb_agg(x.short_id)
        from (select sig.short_id from public.short_user_signals sig
               where sig.user_id = v_uid and (sig.not_interested or sig.reported)
               order by sig.updated_at desc limit 500) x), '[]'::jsonb),
    -- The viewer's own like/save state for Shorts a row may show, so a card never shows an
    -- empty heart for a Short this viewer liked. The Worker refreshes this entry on toggle.
    'likedShorts', coalesce((
      select jsonb_agg(x.short_id)
        from (select sl.short_id from public.short_likes sl
               where sl.user_id = v_uid order by sl.created_at desc limit 500) x), '[]'::jsonb),
    'savedShorts', coalesce((
      select jsonb_agg(x.short_id)
        from (select si.short_id from public.saved_items si
               where si.user_id = v_uid and si.short_id is not null
               order by si.created_at desc limit 500) x), '[]'::jsonb),
    -- rec_surface_stories's past_engagement: how often this viewer engaged with each story
    -- author's stories in the last 30 days.
    'storyAuthorsEngaged', coalesce((
      select jsonb_object_agg(x.author_id, x.n)
        from (select tp2.user_id as author_id, count(*) as n
                from public.path_signal_events e
                join public.turismo_posts tp2 on tp2.id = e.entity_id
               where e.user_id = v_uid and e.entity_kind = 'story'
                 and e.created_at > now() - interval '30 days'
               group by tp2.user_id
               order by count(*) desc limit 200) x), '{}'::jsonb)
  );
end;
$function$;

revoke all on function public.feed_viewer_vector() from public, anon;
grant execute on function public.feed_viewer_vector() to authenticated;

comment on function public.feed_viewer_vector() is
  'The caller''s own interest vector for the Worker-side feed ranker: rec_viewer_profile() plus recently seen posts/stories, Shorts categories engaged with and Shorts hidden. Only the caller''s data; cached by the Worker for a few minutes.';

notify pgrst, 'reload schema';
