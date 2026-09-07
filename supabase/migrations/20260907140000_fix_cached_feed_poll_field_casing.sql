-- Bugfix: get_cached_feed_page's poll sub-select (20260907105809_polls_cached_reads_mirror.sql)
-- was built with camelCase JSON keys (allowMultiple/expiresAt/creatorId/votesCount) instead of
-- matching the slides sub-select's own convention right above it (snake_case, same names as the
-- columns). mapPollRow (src/lib/pollDraft.ts) — the single place that normalizes a poll embed
-- regardless of which path it came from — expects snake_case, same as the direct `poll:polls(...)`
-- PostgREST embed already returns. Through the cached path this mismatch left every option's
-- votes_count reading as undefined, so totalVotes (a reduce starting at 0) rendered as "null" in
-- the UI. Re-created here with the same field names slides already uses.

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
      select p.id, p.title, p.content, p.image_url, p.youtube_url, p.created_at,
             p.author_id, p.business_id, p.text_align, p.vertical_align,
             p.likes_count, p.comments_count, p.reposts_count,
             p.status, p.moderation_note,
             jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role) as author,
             case when b.id is null then null else jsonb_build_object(
               'id', b.id, 'name', b.business_name, 'avatar', b.logo_url,
               'is_verified', b.is_verified, 'public_id', b.public_id
             ) end as business,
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
      cross join bounds z
      -- Invariant across callers on purpose (status = 'approved' only, never
      -- auth.uid()/is_admin()) — this function's result is a shared, global
      -- Redis-backed cache key (see the module header comment). A viewer-dependent
      -- WHERE clause here would let one admin's pending post get cached and then
      -- served to a completely different, unauthorized viewer requesting the same
      -- page. A pending post is visible to its own author only through the
      -- separate, uncached, RLS-backed direct query Feed.tsx falls back to.
      where p.status = 'approved' and p.youtube_url is null
      order by p.created_at desc
      limit 20 offset ((select page from bounds) * 20)
    ) x
  ),
  turismo as (
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) as value
    from public.get_paginated_turismo_posts(p_turismo_cursor, 10) t
  ),
  journeys as (
    select coalesce(jsonb_agg(
      to_jsonb(j) || jsonb_build_object('profiles', jsonb_build_object(
        'full_name', p.full_name, 'avatar_url', p.avatar_url, 'role', p.role
      )) order by j.created_at desc
    ), '[]'::jsonb) as value
    from (
      select tj.*
      from public.turismo_journeys tj
      cross join bounds
      where (tj.status = 'published' or tj.status is null)
      order by tj.created_at desc
      limit 5 offset ((select page from bounds) * 5)
    ) j
    left join public.profiles p on p.id = j.user_id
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
  )
  select jsonb_build_object(
    'posts', feed_posts.value,
    'turismo', turismo.value,
    'journeys', journeys.value,
    'events', feed_events.value
  )
  from feed_posts, turismo, journeys, feed_events;
$function$;

create or replace function public.get_cached_profile_view(p_profile_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  with profile_row as (
    select jsonb_build_object(
      'id', p.id, 'full_name', p.full_name, 'created_at', p.created_at, 'role', p.role,
      'avatar_url', p.avatar_url, 'continent', p.continent, 'country', p.country,
      'language', p.language, 'preferred_language', p.preferred_language, 'theme', p.theme,
      'bio', p.bio, 'origin_continent', p.origin_continent, 'origin_country', p.origin_country,
      'origin_city', p.origin_city, 'current_city', p.current_city,
      'spoken_languages', p.spoken_languages, 'profession', p.profession,
      'interests', p.interests, 'platform_role', p.platform_role,
      'leadership_country_id', p.leadership_country_id, 'leadership_city', p.leadership_city,
      'appointed_at', p.appointed_at, 'appointed_by', p.appointed_by,
      'community_visas', p.community_visas,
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
        'stamps', coalesce((select jsonb_agg(jsonb_build_object('author_id', s.author_id)) from public.stamps s where s.post_id = p.id), '[]'::jsonb),
        'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id)) from public.comments c where c.post_id = p.id), '[]'::jsonb),
        'reposts', coalesce((select jsonb_agg(jsonb_build_object('author_id', r.author_id)) from public.reposts r where r.post_id = p.id), '[]'::jsonb),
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
      ) order by p.created_at desc
    ), '[]'::jsonb) as value
    from public.posts p
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
    -- Same invariance requirement as get_cached_feed_page above: this function's
    -- result is cached per p_profile_id, shared across every caller who views that
    -- profile — never conditioned on auth.uid()/is_admin(). ProfilePage.tsx already
    -- only routes here when viewing someone ELSE's profile (isOwnProfile is false);
    -- your own profile always uses the direct, uncached, RLS-backed query instead.
    where p.author_id = p_profile_id and p.business_id is null and p.status = 'approved'
  ),
  profile_reposts as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'created_at', r.created_at,
      'post', to_jsonb(p) || jsonb_build_object(
        'author', jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role),
        'business', case when b.id is null then null else jsonb_build_object(
          'id', b.id, 'name', b.business_name, 'avatar', b.logo_url, 'is_verified', b.is_verified
        ) end,
        'stamps', coalesce((select jsonb_agg(jsonb_build_object('author_id', s.author_id)) from public.stamps s where s.post_id = p.id), '[]'::jsonb),
        'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id)) from public.comments c where c.post_id = p.id), '[]'::jsonb),
        'reposts', coalesce((select jsonb_agg(jsonb_build_object('author_id', rr.author_id)) from public.reposts rr where rr.post_id = p.id), '[]'::jsonb),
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
    from public.reposts r
    join public.posts p on p.id = r.post_id and p.status = 'approved'
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
    where r.author_id = p_profile_id
  ),
  profile_journeys as (
    select coalesce(jsonb_agg(
      to_jsonb(j) || jsonb_build_object('profiles', jsonb_build_object(
        'full_name', p.full_name, 'avatar_url', p.avatar_url, 'role', p.role
      )) order by j.created_at desc
    ), '[]'::jsonb) as value
    from public.turismo_journeys j
    left join public.profiles p on p.id = j.user_id
    where j.user_id = p_profile_id and (j.status = 'published' or j.status is null)
  ),
  business as (
    select jsonb_build_object('id', b.id, 'public_id', b.public_id, 'status', b.status, 'owner_id', b.owner_id) as value
    from public.business_profiles b
    where b.owner_id = p_profile_id and b.status = 'active'
    limit 1
  )
  select jsonb_build_object(
    'profile', (select value from profile_row),
    'posts', profile_posts.value,
    'reposts', profile_reposts.value,
    'journeys', profile_journeys.value,
    'businessProfile', (select value from business)
  )
  from profile_posts, profile_reposts, profile_journeys;
$function$;

revoke all on function public.get_cached_feed_page(integer, timestamptz) from public, anon;
revoke all on function public.get_cached_profile_view(uuid) from public, anon;
grant execute on function public.get_cached_feed_page(integer, timestamptz) to authenticated;
grant execute on function public.get_cached_profile_view(uuid) to authenticated;

notify pgrst, 'reload schema';
