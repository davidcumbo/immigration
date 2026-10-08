-- Restores the `help` key of get_cached_feed_page, lost to a migration collision — and with it,
-- the Home feed's Worker cache, which has failed on EVERY request since mid-September.
--
-- WHAT HAPPENED
--   20260910270000_cached_feed_page_add_help.sql added a `help` list (Community Help requests).
--   20260914160500_cached_feed_page_background_id.sql re-created the function "byte-for-byte
--   identical to the 20260907140000 version except for the one added column" — the version from
--   BEFORE `help` existed — and 20260926150000_post_article_reference.sql copied that body. The
--   live function (read with pg_get_functiondef on 2026-10-06) returns posts/turismo/journeys/
--   events only.
--
-- WHY IT MATTERS
--   worker/cache/feed.ts refuses a payload without `help` (isFeedPagePayload), so every
--   GET /api/feed/page ended in "Unhandled request error: /api/feed/page feed_page_rpc_shape".
--   Worker logs, 72 h to 2026-10-06 23:00 UTC: 102 × 500, 11 × 401, ZERO successful responses,
--   median 336 ms spent before failing. Each failure then made the browser fall back to five
--   direct PostgREST reads (src/hooks/useHomeFeed.ts) — so the feed's shared cache, the main
--   thing standing between Home and the database, was never used.
--
-- THE FIX
--   This body is the live one, unchanged, plus the feed_help CTE and key exactly as 20260910270000
--   defined them. The Worker side is hardened separately (a missing list now degrades to an
--   empty one instead of a 500), and worker/feedPage.test.ts now fails if the NEWEST migration
--   defining this function stops returning any key the Worker validates.
--
-- Safe at any time relative to the frontend and the Worker: it only adds a key.
-- ROLLBACK: re-run the body from 20260926150000_post_article_reference.sql (which has no `help`).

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
    -- community_help_public_list() never branches on the caller: it returns the same
    -- 'active'/'goal_reached' rows for everyone, so it is safe inside a shared cache entry
    -- (20260910270000). It takes no offset, so later pages repeat page 0's five; the client
    -- (lib/homeFeed.ts) never shows a help request twice.
    select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc), '[]'::jsonb) as value
    from (
      select r.id, r.title, r.city, r.country_name, r.currency, r.target_amount,
             r.confirmed_gross, r.progress_pct, coalesce(r.reviewed_at, r.created_at) as created_at
      from public.community_help_public_list(null, null, null, 5, 0) r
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
