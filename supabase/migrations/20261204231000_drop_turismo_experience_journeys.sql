-- Remove the Turismo interactive journeys / teias / experiences system.
-- Stories (turismo_posts) and Painel de Viagem (journey_profiles / My Journey) stay.
--
-- Rewrite shared-cache RPCs first so they no longer read turismo_journeys, then drop
-- the journey viewer overlay helper and the tables.

create or replace function public.get_cached_feed_page(
  p_page integer default 0,
  p_turismo_cursor timestamptz default null
) returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  with bounds as (
    select greatest(0, least(coalesce(p_page, 0), 500)) as page
  ),
  feed_posts as (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) as value
    from (
      select p.id, p.title, p.content, p.image_url, p.background_id, p.youtube_url, p.created_at,
             p.author_id, p.business_id, p.text_align, p.vertical_align,
             p.likes_count, p.comments_count, p.reposts_count,
             p.status,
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
      cross join bounds z
      -- Invariant across callers on purpose (status = 'approved' only, never
      -- auth.uid()/is_admin()): this result is a shared, global cache entry.
      where p.status = 'approved' and p.youtube_url is null
      order by p.created_at desc
      limit 20 offset ((select page from bounds) * 20)
    ) x
  ),
  turismo as (
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) as value
    from public.get_paginated_turismo_posts(p_turismo_cursor, 10) t
  ),
  feed_events as (
    select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]'::jsonb) as value
    from (
      select ev.id, ev.title, ev.description, ev.category, ev.city, ev.event_date,
             ev.start_time, ev.max_participants, ev.participant_count, ev.created_at,
             case when c.id is null then null else jsonb_build_object('name', c.name) end as countries
      from public.events ev
      left join public.countries c on c.id = ev.country_id
      cross join bounds
      order by ev.created_at desc
      limit 5 offset ((select page from bounds) * 5)
    ) e
  ),
  feed_help as (
    -- community_help_public_list() never branches on the caller: it returns the same
    -- 'active'/'goal_reached' rows for everyone, so it is safe inside a shared cache entry
    -- (20260910270000). It takes no offset, so later pages repeat page 0's five; the client
    -- (lib/homeFeed.ts) never shows a help request twice.
    select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc), '[]'::jsonb) as value
    from (
      select r.id, r.title, r.city, r.country_name, r.currency, r.target_amount,
             r.confirmed_gross, r.progress_pct, r.description, coalesce(r.reviewed_at, r.created_at) as created_at
      from public.community_help_public_list(null, null, null, 5, 0) r
      limit 5
    ) h
  )
  select jsonb_build_object(
    'posts', feed_posts.value,
    'turismo', turismo.value,
    'events', feed_events.value,
    'help', feed_help.value
  )
  from feed_posts, turismo, feed_events, feed_help;
$function$;

revoke all on function public.get_cached_feed_page(integer, timestamptz) from public, anon;
grant execute on function public.get_cached_feed_page(integer, timestamptz) to authenticated;

create or replace function public.get_cached_profile_view(p_profile_id uuid)
returns jsonb
language sql
stable
set search_path = pg_catalog, public
as $$
  -- The only post columns a profile view shares: a column joins only by being named here.
  with post_rows as not materialized (
    select id, author_id, business_id, title, content, image_url, background_id, youtube_url,
           text_align, vertical_align, is_turismo, status, likes_count, comments_count, reposts_count,
           created_at, referenced_article_id, hashtags, route_phrase, route_origin_country_id,
           route_destination_country_id
      from public.posts
  ),
  profile_row as (
    select jsonb_build_object(
      'id', p.id, 'username', p.username, 'full_name', p.full_name, 'created_at', p.created_at, 'role', p.role,
      'avatar_url', p.avatar_url, 'poster_url', p.poster_url, 'poster_background_id', p.poster_background_id,
      'continent', p.continent, 'country', p.country,
      'language', p.language, 'preferred_language', p.preferred_language, 'theme', p.theme,
      'bio', p.bio, 'origin_continent', p.origin_continent, 'origin_country', p.origin_country,
      'origin_city', p.origin_city, 'current_city', p.current_city,
      'destination_country', p.destination_country,
      'spoken_languages', p.spoken_languages, 'profession', p.profession,
      'interests', p.interests, 'platform_role', p.platform_role,
      'leadership_country_id', p.leadership_country_id, 'leadership_city', p.leadership_city,
      'appointed_at', p.appointed_at, 'appointed_by', p.appointed_by,
      'community_visas', p.community_visas,
      'pinned_topic', p.pinned_topic,
      'leadership_country', case when c.id is null then null else jsonb_build_object('name', c.name) end
    ) as value
    from public.profiles p
    left join public.countries c on c.id = p.leadership_country_id
    where p.id = p_profile_id
    limit 1
  ),
  profile_posts as (
    select coalesce(jsonb_agg(
      to_jsonb(p) || jsonb_build_object(
        'author', jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role),
        'business', case when b.id is null then null else jsonb_build_object(
          'id', b.id, 'name', b.business_name, 'avatar', b.logo_url, 'is_verified', b.is_verified
        ) end,
        'referenced_article', case when ra.id is null then null else jsonb_build_object(
          'id', ra.id, 'title', ra.title, 'slug', ra.slug,
          'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
        ) end,
        'slides', coalesce((select jsonb_agg(to_jsonb(ps) order by ps.position) from public.post_slides ps where ps.post_id = p.id), '[]'::jsonb),
        'poll', coalesce((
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
        ), null)
      ) order by p.created_at desc, p.id desc
    ), '[]'::jsonb) as value
    -- The newest page only (PROFILE_GRID_PAGE_SIZE in ProfilePage.tsx); older posts are read
    -- directly, under the visitor's own RLS, as they ask for them.
    from (
      select * from post_rows
       where author_id = p_profile_id and status = 'approved'
       order by created_at desc, id desc
       limit 30
    ) p
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
    left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
    -- Same invariance requirement as get_cached_feed_page: this function's result is cached
    -- per p_profile_id, shared across every caller who views that profile — never
    -- conditioned on auth.uid()/is_admin(). ProfilePage.tsx already only routes here when
    -- viewing someone ELSE's profile (isOwnProfile is false); your own profile always uses
    -- the direct, uncached, RLS-backed query instead.
    where p.author_id = p_profile_id and p.status = 'approved'
  ),
  profile_reposts as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'created_at', r.created_at,
      'post', to_jsonb(p) || jsonb_build_object(
        'author', jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role),
        'business', case when b.id is null then null else jsonb_build_object(
          'id', b.id, 'name', b.business_name, 'avatar', b.logo_url, 'is_verified', b.is_verified
        ) end,
        'referenced_article', case when ra.id is null then null else jsonb_build_object(
          'id', ra.id, 'title', ra.title, 'slug', ra.slug,
          'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
        ) end,
        'slides', coalesce((select jsonb_agg(to_jsonb(ps) order by ps.position) from public.post_slides ps where ps.post_id = p.id), '[]'::jsonb),
        'poll', coalesce((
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
        ), null)
      )
    ) order by r.created_at desc), '[]'::jsonb) as value
    -- Likewise the newest page only.
    from (
      select rp.* from public.reposts rp
        join public.posts vp on vp.id = rp.post_id and vp.status = 'approved'
       where rp.author_id = p_profile_id
       order by rp.created_at desc
       limit 30
    ) r
    join post_rows p on p.id = r.post_id and p.status = 'approved'
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
    left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
    where r.author_id = p_profile_id
  ),
  posts_count as (
    select count(*) as value
    from public.posts
    where author_id = p_profile_id and status = 'approved'
  ),
  business as (
    -- The owner's ACTIVE page: SPECIALIST_SUMMARY_COLUMNS without the owner-only
    -- admin_message/deactivated_until, plus what the header shows (has_menu, rating, reviews).
    select jsonb_build_object(
      'id', b.id, 'owner_id', b.owner_id, 'public_id', b.public_id, 'status', b.status,
      'categories', b.categories, 'category', b.category, 'address', b.address,
      'email', b.email, 'phone', b.phone, 'continent_id', b.continent_id, 'country_id', b.country_id,
      'is_verified', b.is_verified,
      'has_menu', exists (select 1 from public.interactive_menus m where m.business_id = b.id and m.status = 'active'),
      'rating', (select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = b.id),
      'reviews', (select count(*) from public.reviews r where r.business_id = b.id)
    ) as value
    from public.business_profiles b
    where b.owner_id = p_profile_id and b.status = 'active'
    limit 1
  )
  select jsonb_build_object(
    'profile', (select value from profile_row),
    'posts', profile_posts.value,
    'postsCount', (select value from posts_count),
    'reposts', profile_reposts.value,
    'businessProfile', (select value from business)
  )
  from profile_posts, profile_reposts;
$$;

revoke all on function public.get_cached_profile_view(uuid) from public, anon;
grant execute on function public.get_cached_profile_view(uuid) to authenticated;

drop function if exists public.feed_page_overlay(uuid[], uuid[], uuid[]);
drop function if exists public.journey_viewer_state(uuid[]);

-- Saved-item links into journeys.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'saved_items' and column_name = 'journey_id'
  ) then
    delete from public.saved_items where item_type = 'journey' or journey_id is not null;
    alter table public.saved_items drop column journey_id;
  elsif exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'saved_items') then
    delete from public.saved_items where item_type = 'journey';
  end if;
end $$;

-- Search index rows for the removed type (table name varies across eras).
do $$
begin
  if to_regclass('public.search_documents') is not null then
    delete from public.search_documents where entity_type = 'turismo_journey';
  end if;
  if to_regclass('public.search_index') is not null then
    execute $q$delete from public.search_index where entity_type = 'turismo_journey'$q$;
  end if;
end $$;


-- Search no longer hydrates or projects interactive journeys (tables go next).
CREATE OR REPLACE FUNCTION public.search_hydrate_v1(p_candidates jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_excluded uuid[];
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_candidates IS NULL OR jsonb_typeof(p_candidates) <> 'array' THEN
    RETURN '[]'::jsonb;
  END IF;

  v_excluded := public.search_excluded_user_ids();

  WITH cand AS (
    SELECT (c.value ->> 't')::text AS t,
           (c.value ->> 'id')::uuid AS id,
           coalesce((c.value ->> 's')::numeric, 0) AS retrieval_score
      FROM jsonb_array_elements(p_candidates) WITH ORDINALITY AS c(value, ord)
     WHERE jsonb_typeof(c.value) = 'object'
       AND c.value ? 't' AND c.value ? 'id'
     ORDER BY c.ord
     LIMIT 200
  ),
  ids AS (
    SELECT t, array_agg(DISTINCT id) AS id_list FROM cand GROUP BY t
  ),
  bucket AS (
    SELECT
      (SELECT id_list FROM ids WHERE t = 'profile')         AS profile_ids,
      (SELECT id_list FROM ids WHERE t = 'post')            AS post_ids,
      (SELECT id_list FROM ids WHERE t = 'community_group') AS group_ids,
      (SELECT id_list FROM ids WHERE t = 'business')        AS business_ids,
      (SELECT id_list FROM ids WHERE t = 'service')         AS service_ids,
      (SELECT id_list FROM ids WHERE t = 'job')             AS job_ids,
      (SELECT id_list FROM ids WHERE t = 'accommodation')   AS accommodation_ids,
      (SELECT id_list FROM ids WHERE t = 'scholarship')     AS scholarship_ids,
      (SELECT id_list FROM ids WHERE t = 'event')           AS event_ids,
      (SELECT id_list FROM ids WHERE t = 'market_item')     AS market_ids,
      (SELECT id_list FROM ids WHERE t = 'short')           AS short_ids,
      (SELECT id_list FROM ids WHERE t = 'blog_post')       AS blog_ids,
      (SELECT id_list FROM ids WHERE t = 'help_request')    AS help_ids,
      (SELECT id_list FROM ids WHERE t = 'country')         AS country_ids
  ),
  suppressed AS (
    SELECT public.search_profiles_suppressed(coalesce((SELECT profile_ids FROM bucket), '{}'::uuid[])) AS profiles,
           public.search_help_requests_suppressed(coalesce((SELECT help_ids FROM bucket), '{}'::uuid[])) AS helps
  ),
  hydrated AS (
    SELECT 'profile'::text AS t, p.id, p.full_name AS title, p.bio AS description,
           p.avatar_url AS thumbnail, '/profile/' || p.id::text AS link,
           nullif(concat_ws(', ', p.current_city, p.country), '') AS location,
           p.profession AS category, p.created_at,
           p.id AS author_id,
           jsonb_build_object('companions', p.companions_count,
                              'accompanying', p.accompanying_count) AS metrics,
           '{}'::jsonb AS meta
      FROM public.profiles p, bucket b, suppressed s
     WHERE p.id = ANY (coalesce(b.profile_ids, '{}'::uuid[]))
       AND NOT (p.id = ANY (s.profiles))

    UNION ALL
    SELECT 'post', po.id,
           coalesce(nullif(btrim(po.title), ''), left(coalesce(po.content, ''), 120)),
           left(coalesce(po.content, ''), 400), po.image_url,
           '/post/' || po.id::text, NULL, NULL, po.created_at, po.author_id,
           jsonb_build_object('likes', po.likes_count, 'comments', po.comments_count,
                              'reposts', po.reposts_count),
           jsonb_build_object('isTurismo', coalesce(po.is_turismo, false))
      FROM public.posts po, bucket b
     WHERE po.id = ANY (coalesce(b.post_ids, '{}'::uuid[]))
       AND po.status = 'approved'

    UNION ALL
    SELECT 'community_group', g.id, g.name, g.description, g.banner_url,
           '/chat-group/' || g.id::text, g.country_code, g.category, g.created_at,
           g.created_by,
           jsonb_build_object('members', coalesce(g.members_count, g.member_count, 0)),
           jsonb_build_object('flag', g.flag)
      FROM public.community_groups g, bucket b
     WHERE g.id = ANY (coalesce(b.group_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'business', bp.id, coalesce(bp.business_name, bp.name), bp.bio, bp.logo_url,
           '/specialists/' || bp.id::text, bp.address,
           coalesce(bp.category, bp.categories[1]), bp.created_at, bp.owner_id,
           jsonb_build_object('followers', bp.followers_count, 'reviews', bp.reviews_count),
           jsonb_build_object('verified', coalesce(bp.is_verified, false),
                              'publicId', bp.public_id)
      FROM public.business_profiles bp, bucket b
     WHERE bp.id = ANY (coalesce(b.business_ids, '{}'::uuid[]))
       AND public.business_is_listed(bp.status, bp.deactivated_until)

    UNION ALL
    SELECT 'service', s.id, coalesce(nullif(btrim(s.title), ''), s.name), s.description,
           NULL, '/specialists/' || coalesce(s.business_id::text, '') || '?tab=services',
           NULL, NULL, s.created_at, bp2.owner_id,
           '{}'::jsonb,
           jsonb_build_object('price', s.price, 'currency', s.currency,
                              'duration', s.duration, 'businessId', s.business_id)
      FROM public.services s
      LEFT JOIN public.business_profiles bp2 ON bp2.id = s.business_id
      CROSS JOIN bucket b
     WHERE s.id = ANY (coalesce(b.service_ids, '{}'::uuid[]))
       AND public.service_is_listed(s.status, s.paused, s.archived_at)
       AND public.business_is_listed(bp2.status, bp2.deactivated_until)

    UNION ALL
    -- No author: this function runs as the member, and talent_jobs.created_by is not granted to
    -- members (section 1). Reading it would fail the whole search, not just the job rows.
    SELECT 'job', j.id, j.title, left(coalesce(j.description, ''), 400), NULL,
           '/jobs/' || j.id::text, nullif(concat_ws(', ', j.city, j.country_code), ''),
           NULL, coalesce(j.published_at, j.created_at), NULL::uuid, '{}'::jsonb, '{}'::jsonb
      FROM public.talent_jobs j, bucket b
     WHERE j.id = ANY (coalesce(b.job_ids, '{}'::uuid[]))
       AND public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at)

    UNION ALL
    SELECT 'accommodation', a.id, a.title, left(coalesce(a.description, ''), 400),
           (coalesce(a.images, '{}'::text[]))[1], '/accommodations/' || a.id::text,
           nullif(concat_ws(', ', a.location_city, a.location_country), ''),
           a.property_type, a.created_at, a.owner_id, '{}'::jsonb,
           jsonb_build_object('price', a.price, 'currency', a.currency,
                              'rooms', a.rooms, 'bathrooms', a.bathrooms)
      FROM public.accommodations a, bucket b
     WHERE a.id = ANY (coalesce(b.accommodation_ids, '{}'::uuid[]))
       AND a.status = 'active'

    UNION ALL
    SELECT 'scholarship', sc.id, sc.title, left(coalesce(sc.requirements, ''), 400), NULL,
           '/statistics/' || sc.id::text, sc.country, sc.education_level, sc.created_at,
           NULL, '{}'::jsonb,
           jsonb_build_object('provider', sc.provider, 'deadline', sc.deadline,
                              'fundingType', sc.funding_type)
      FROM public.scholarships sc, bucket b
     WHERE sc.id = ANY (coalesce(b.scholarship_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'event', e.id, e.title, left(coalesce(e.description, ''), 400), NULL,
           '/eventos/' || e.id::text, nullif(concat_ws(', ', e.city, co.name), ''),
           e.category, e.created_at, e.organizer_id,
           jsonb_build_object('participants', e.participant_count),
           jsonb_build_object('eventDate', e.event_date, 'venue', e.venue_name)
      FROM public.events e
      LEFT JOIN public.countries co ON co.id = e.country_id
      CROSS JOIN bucket b
     WHERE e.id = ANY (coalesce(b.event_ids, '{}'::uuid[]))

    UNION ALL
    SELECT 'market_item', m.id, m.name, left(coalesce(m.description, ''), 400), m.image,
           '/market/' || m.id::text, NULL, m.category, m.created_at, m.seller_id,
           jsonb_build_object('sales', m.sales_count, 'rating', m.rating),
           jsonb_build_object('price', m.price, 'isDigital', coalesce(m.is_digital, false))
      FROM public.market_items m, bucket b
     WHERE m.id = ANY (coalesce(b.market_ids, '{}'::uuid[]))
       AND m.status = 'active'

    UNION ALL
    SELECT 'short', sh.id, coalesce(nullif(btrim(sh.caption), ''), 'Short'),
           left(coalesce(sh.caption, ''), 400), NULL, '/shorts/' || sh.id::text,
           co2.name, sh.category, sh.created_at, sh.author_user_id,
           jsonb_build_object('views', sh.views_count, 'likes', sh.likes_count,
                              'comments', sh.comments_count),
           jsonb_build_object('durationSeconds', sh.duration_seconds, 'posterPath', sh.poster_path, 'videoPath', sh.video_path)
      FROM public.shorts sh
      LEFT JOIN public.countries co2 ON co2.id = sh.country_id
      CROSS JOIN bucket b
     WHERE sh.id = ANY (coalesce(b.short_ids, '{}'::uuid[]))
       AND sh.status = 'published'
       AND sh.moderation_status = 'approved'
       AND sh.deleted_at IS NULL
       AND sh.visibility = 'public'

    UNION ALL
    SELECT 'blog_post', bl.id, bl.title,
           coalesce(bl.summary, left(coalesce(bl.content, ''), 400)), bl.cover_image,
           '/blog?slug=' || coalesce(bl.slug, bl.id::text), NULL, bl.category,
           bl.created_at, bl.author_id, '{}'::jsonb,
           jsonb_build_object('isNews', coalesce(bl.is_news, false),
                              'readTime', bl.read_time, 'authorName', bl.author_name)
      FROM public.blog_posts bl, bucket b
     WHERE bl.id = ANY (coalesce(b.blog_ids, '{}'::uuid[]))
       AND bl.is_published = true

    UNION ALL
    SELECT 'help_request', h.id, h.title, left(coalesce(h.description, ''), 400), NULL,
           '/ajuda-comunidade/' || h.id::text, NULL,
           coalesce(h.category, h.category_other), h.created_at, h.requester_id,
           '{}'::jsonb,
           jsonb_build_object('targetAmount', h.target_amount, 'currency', h.currency,
                              'status', h.status)
      FROM public.community_help_requests h, bucket b, suppressed s
     WHERE h.id = ANY (coalesce(b.help_ids, '{}'::uuid[]))
       AND h.status IN ('active', 'goal_reached')
       AND NOT (h.id = ANY (s.helps))

    UNION ALL
    SELECT 'country', c.id, c.name, NULL, NULL, '/countries/' || c.id::text, c.name,
           NULL, NULL, NULL, '{}'::jsonb, '{}'::jsonb
      FROM public.countries c, bucket b
     WHERE c.id = ANY (coalesce(b.country_ids, '{}'::uuid[]))
  ),
  -- ONE moderation check covering every author across every content type at once.
  suppressed_authors AS (
    SELECT public.search_profiles_suppressed(
             coalesce((SELECT array_agg(DISTINCT h.author_id) FROM hydrated h
                        WHERE h.author_id IS NOT NULL), '{}'::uuid[])
           ) AS ids
  )
  SELECT coalesce(jsonb_agg(to_jsonb(r) - 'sort_type' - 'sort_id'
                            ORDER BY r.relevance DESC, r.sort_type, r.sort_id), '[]'::jsonb)
    INTO v_result
    FROM (
      SELECT h.t AS type, h.id, h.title, h.description, h.thumbnail, h.link,
             h.location, h.category, h.created_at AS "createdAt", h.metrics, h.meta,
             c.retrieval_score AS relevance,
             CASE WHEN au.id IS NULL THEN NULL ELSE
               jsonb_build_object('id', au.id, 'name', au.full_name, 'avatar', au.avatar_url)
             END AS author,
             h.t AS sort_type, h.id AS sort_id
        FROM hydrated h
        JOIN cand c ON c.t = h.t AND c.id = h.id
        LEFT JOIN public.profiles au
               ON au.id = h.author_id
              AND NOT ((SELECT ids FROM suppressed_authors) @> ARRAY[au.id])
       WHERE h.author_id IS NULL OR NOT (h.author_id = ANY (v_excluded))
    ) r;

  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.search_project_entity(p_entity_type text, p_entity_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_visible boolean := false;
  v_owner uuid;
  v_title text;
  v_summary text;
  v_extra text;
  v_category text;
  v_country text;
  v_city text;
  v_language text;
  v_thumb text;
  v_link text;
  v_created timestamptz;
  v_updated timestamptz;
BEGIN
  IF p_entity_id IS NULL THEN RETURN; END IF;

  -- Delegated: soft delete makes this branch's visibility rule non-trivial, and it is the
  -- one branch another team actively adds state columns to.
  IF p_entity_type = 'help_request' THEN
    PERFORM public.search_project_help_request(p_entity_id);
    RETURN;
  END IF;

  CASE p_entity_type
    WHEN 'profile' THEN
      SELECT p.id,
             NOT coalesce(p.is_banned, false)
               AND coalesce(p.status, 'active') = 'active'
               AND (p.deactivated_until IS NULL OR p.deactivated_until < now()),
             p.full_name, p.bio,
             concat_ws(' ', p.username, p.profession,
                       array_to_string(coalesce(p.interests, '{}'::text[]), ' '),
                       array_to_string(coalesce(p.spoken_languages, '{}'::text[]), ' ')),
             p.profession, coalesce(p.country, p.origin_country),
             coalesce(p.current_city, p.origin_city), p.preferred_language,
             p.avatar_url, '/profile/' || p.id::text, p.created_at, p.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_language, v_thumb, v_link, v_created, v_updated
        FROM public.profiles p WHERE p.id = p_entity_id;

    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content,
             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao publicacoes post conteudo content',
                       array_to_string(coalesce(p.hashtags, '{}'::text[]), ' '), p.route_phrase,
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video videos youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem imagens photo image picture' END),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce((select pm.moderated_at from public.post_moderation pm where pm.post_id = p.id), p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;

    WHEN 'community_group' THEN
      SELECT g.created_by, true, g.name, g.description,
             concat_ws(' ', g.category, g.country_code), g.category, g.country_code,
             g.banner_url, '/chat-group/' || g.id::text, g.created_at, g.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_thumb, v_link, v_created, v_updated
        FROM public.community_groups g WHERE g.id = p_entity_id;

    WHEN 'business' THEN
      SELECT b.owner_id,
             b.status = 'active'
               AND (b.deactivated_until IS NULL OR b.deactivated_until < now()),
             coalesce(b.business_name, b.name), b.bio,
             concat_ws(' ', b.category, array_to_string(coalesce(b.categories, '{}'::text[]), ' '),
                       b.address, b.public_id,
                       public.search_business_category_terms(array_append(coalesce(b.categories, '{}'::text[]), b.category))),
             coalesce(b.category, b.categories[1]), b.address, b.logo_url,
             '/specialists/' || b.id::text, b.created_at, coalesce(b.updated_at, b.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_city,
             v_thumb, v_link, v_created, v_updated
        FROM public.business_profiles b WHERE b.id = p_entity_id;

    WHEN 'service' THEN
      SELECT b.owner_id,
             public.service_is_listed(s.status, s.paused, s.archived_at)
             AND public.business_is_listed(b.status, b.deactivated_until),
             coalesce(nullif(btrim(s.title), ''), s.name), s.description,
             concat_ws(' ', s.duration, coalesce(b.business_name, b.name)),
             '/specialists/' || coalesce(s.business_id::text, '') || '?tab=services',
             s.created_at, coalesce(s.moderated_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_link, v_created, v_updated
        FROM public.services s
        LEFT JOIN public.business_profiles b ON b.id = s.business_id
       WHERE s.id = p_entity_id;

    WHEN 'job' THEN
      -- HIMMIH Talent: only open jobs of active organizations are visible.
      SELECT j.created_by, public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at), j.title, j.description,
             concat_ws(' ', j.city, j.country_code, o.name), j.country_code, j.city,
             '/jobs/' || j.id::text, coalesce(j.published_at, j.created_at), j.updated_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_country, v_city,
             v_link, v_created, v_updated
        FROM public.talent_jobs j JOIN public.organizations o ON o.id = j.organization_id
       WHERE j.id = p_entity_id;

    WHEN 'accommodation' THEN
      SELECT a.owner_id, a.status = 'active', a.title, a.description,
             concat_ws(' ', a.property_type, a.location_city, a.location_country,
                       array_to_string(coalesce(a.amenities, '{}'::text[]), ' ')),
             a.property_type, a.location_country, a.location_city,
             (coalesce(a.images, '{}'::text[]))[1],
             '/accommodations/' || a.id::text, a.created_at,
             coalesce(a.moderated_at, a.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_thumb, v_link, v_created, v_updated
        FROM public.accommodations a WHERE a.id = p_entity_id;

    WHEN 'scholarship' THEN
      SELECT true, s.title, s.requirements,
             concat_ws(' ', s.provider, s.education_level, s.funding_type, s.country),
             s.education_level, s.country, '/statistics/' || s.id::text,
             s.created_at, s.created_at
        INTO v_visible, v_title, v_summary, v_extra, v_category, v_country, v_link,
             v_created, v_updated
        FROM public.scholarships s WHERE s.id = p_entity_id;

    WHEN 'event' THEN
      SELECT e.organizer_id, true, e.title, e.description,
             concat_ws(' ', e.category, e.venue_name, e.address, e.city, c.name),
             e.category, c.name, e.city, '/eventos/' || e.id::text,
             e.created_at, e.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_link, v_created, v_updated
        FROM public.events e
        LEFT JOIN public.countries c ON c.id = e.country_id
       WHERE e.id = p_entity_id;

    WHEN 'market_item' THEN
      SELECT m.seller_id, m.status = 'active', m.name,
             regexp_replace(coalesce(m.description, ''), '\s*(\[cat:[a-z_]+\])?(\[cur:[A-Z]+\])?\s*$', ''),
             concat_ws(' ', m.category, m.subcategory, m.brand, o.name, p.full_name, p.username),
             m.category, m.image, '/market/' || m.id::text, m.created_at,
             coalesce(m.updated_at, m.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.market_items m
        LEFT JOIN public.profiles p ON p.id = m.seller_id
        LEFT JOIN public.organizations o ON o.id = m.organization_id
       WHERE m.id = p_entity_id;

    WHEN 'short' THEN
      SELECT s.author_user_id,
             s.status = 'published' AND s.moderation_status = 'approved'
               AND s.deleted_at IS NULL AND s.visibility = 'public',
             coalesce(nullif(btrim(s.caption), ''), 'Short'), s.caption,
             concat_ws(' ', s.category, c.name, array_to_string(coalesce(s.hashtags, '{}'::text[]), ' '),
                       s.route_phrase, 'short shorts video vídeo vídeos reels curto'),
             s.category, c.name, s.language,
             '/shorts/' || s.id::text, s.created_at, coalesce(s.published_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_language, v_link, v_created, v_updated
        FROM public.shorts s
        LEFT JOIN public.countries c ON c.id = s.country_id
       WHERE s.id = p_entity_id;

    WHEN 'blog_post' THEN
      SELECT b.author_id, coalesce(b.is_published, false), b.title,
             coalesce(b.summary, left(coalesce(b.content, ''), 300)),
             concat_ws(' ', b.category, left(coalesce(b.content, ''), 3000), 'artigo article conteudo content'),
             b.category, b.cover_image,
             '/blog?slug=' || coalesce(b.slug, b.id::text), b.created_at, b.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.blog_posts b WHERE b.id = p_entity_id;

    WHEN 'country' THEN
      SELECT true, c.name, c.name, '/countries/' || c.id::text
        INTO v_visible, v_title, v_country, v_link
        FROM public.countries c WHERE c.id = p_entity_id;

    ELSE
      RETURN;
  END CASE;

  IF NOT FOUND OR NOT coalesce(v_visible, false) THEN
    PERFORM public.search_doc_remove(p_entity_type, p_entity_id);
  ELSE
    PERFORM public.search_doc_upsert(
      p_entity_type, p_entity_id, v_owner, v_title, v_summary, v_extra,
      v_category, v_country, v_city, v_language, 'public', v_thumb, v_link,
      v_created, v_updated
    );
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.search_sync_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_type text;
  v_id uuid;
BEGIN
  v_type := CASE TG_TABLE_NAME
    WHEN 'profiles' THEN 'profile'
    WHEN 'posts' THEN 'post'
    WHEN 'community_groups' THEN 'community_group'
    WHEN 'business_profiles' THEN 'business'
    WHEN 'services' THEN 'service'
    WHEN 'talent_jobs' THEN 'job'
    WHEN 'accommodations' THEN 'accommodation'
    WHEN 'scholarships' THEN 'scholarship'
    WHEN 'events' THEN 'event'
    WHEN 'market_items' THEN 'market_item'
    WHEN 'shorts' THEN 'short'
    WHEN 'blog_posts' THEN 'blog_post'
    WHEN 'community_help_requests' THEN 'help_request'
    WHEN 'countries' THEN 'country'
    ELSE NULL
  END;
  IF v_type IS NULL THEN RETURN NULL; END IF;

  v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  PERFORM public.search_project_entity(v_type, v_id);
  RETURN NULL;
END;
$function$;

drop trigger if exists search_sync_turismo_journeys on public.turismo_journeys;
drop function if exists public.search_sync_turismo_journeys() cascade;

drop table if exists public.turismo_journey_comment_blog_mentions cascade;
drop table if exists public.turismo_journey_comment_mentions cascade;
drop table if exists public.turismo_journey_comment_dislikes cascade;
drop table if exists public.turismo_journey_comment_likes cascade;
drop table if exists public.turismo_journey_comments cascade;
drop table if exists public.turismo_journey_reposts cascade;
drop table if exists public.turismo_journey_stamps cascade;
drop table if exists public.turismo_journey_sub_steps cascade;
drop table if exists public.turismo_journey_steps cascade;
drop table if exists public.turismo_journeys cascade;

notify pgrst, 'reload schema';
