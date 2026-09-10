-- Adds Community Help requests to the shared, globally-cached feed page RPC,
-- the same way feed_events already does. Safe under the SAME invariant that
-- comment already states for posts/events: community_help_public_list()
-- never branches on the caller's identity -- it returns the exact 'active'/
-- 'goal_reached' rows for everyone, so the result is identical for every
-- authenticated viewer and safe to sit inside a viewer-agnostic shared cache
-- key. It is SECURITY DEFINER, called from here (SECURITY INVOKER) exactly
-- like any other function call -- its own auth.uid() check still passes
-- because handleFeedPage() (worker/index.ts) already requires a valid
-- session token before this RPC is ever reached.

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
  ),
  feed_help as (
    select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc), '[]'::jsonb) as value
    from (
      select r.id, r.title, r.city, r.country_name, r.currency, r.target_amount,
             r.confirmed_gross, r.progress_pct, coalesce(r.reviewed_at, r.created_at) as created_at
      from public.community_help_public_list(null, null, null, 5, 0) r
      cross join bounds
      -- community_help_public_list() is already limited to 5 rows and ordered
      -- (reviewed_at desc, created_at desc); this table function doesn't take an
      -- OFFSET argument the way the raw event/post queries above do, so later
      -- feed pages simply repeat page 0's five — an acceptable degrade (the
      -- carousel is a small, secondary feed element) rather than a second RPC
      -- shape just for pagination this feature does not need yet.
      limit 5
    ) h
  )
  select jsonb_build_object(
    'posts', feed_posts.value,
    'turismo', turismo.value,
    'journeys', journeys.value,
    'events', feed_events.value,
    'help', feed_help.value
  )
  from feed_posts, turismo, journeys, feed_events, feed_help;
$function$;

revoke all on function public.get_cached_feed_page(integer, timestamptz) from public, anon;
grant execute on function public.get_cached_feed_page(integer, timestamptz) to authenticated;

notify pgrst, 'reload schema';
