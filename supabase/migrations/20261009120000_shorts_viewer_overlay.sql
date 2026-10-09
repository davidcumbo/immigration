-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- shorts_viewer_overlay — the per-viewer half of a Short card, so the shared half can be cached
-- ════════════════════════════════════════════════════════════════════════════════════════════════
--
-- WHY. Measured on production on 2026-10-09 over 36 days of pg_stat_statements, the Shorts feed is
-- the application's single heaviest cluster against the database:
--
--     shorts_get_one          24 202 calls   9.6 ms   232 394 ms
--     shorts_viral_feed       10 873 calls  17.5 ms   190 198 ms
--     shorts_for_you_feed      7 448 calls  24.6 ms   183 281 ms
--
-- Every one of those goes browser → PostgREST → Postgres, with no cache anywhere, and every viewer
-- re-runs the whole ranking query for themselves. At a million users that is the thing that breaks:
-- the ranking is identical for everyone and is being computed per request.
--
-- WHY THE OBVIOUS FIX IS FORBIDDEN. `shorts_viral_feed` and `shorts_get_one` cannot simply be
-- cached. Both return `viewer_liked`, `viewer_saved` and `viewer_following`, each computed from
-- `auth.uid()`, and both gate visibility on `auth.uid()` and `users_are_blocked(auth.uid(), …)`.
-- A shared cache entry holding those columns would show one member's likes, saves and follows to
-- every other member. AGENTS.md states the rule outright: a cache entry holds only what is
-- identical for every viewer.
--
-- WHAT THIS DOES. It splits the card the way the Home feed is already split:
--
--   shared half   `feed_pool_shorts_viral(p_limit)` — jsonb, ZERO auth.uid(), already cached by the
--                 Worker under cacheKeys.feedPool('shorts_viral') and already refreshed by the cron
--                 every five minutes. Nothing to build: it exists and is viewer-independent.
--   viewer half   this function — one call per REQUEST, not per Short, carrying everything that
--                 depends on who is asking.
--
-- It is deliberately modelled on `public.feed_page_overlay` (20261007120000), including folding the
-- block check in via `rec_blocked_among` so a request needs ONE round trip rather than two, and
-- carrying the live counters so a cached pool up to ten minutes old never shows a stale like count.
--
-- WHAT IT DOES NOT CHANGE. Nothing is dropped, altered or revoked. `shorts_get_one`,
-- `shorts_viral_feed` and the rest keep working exactly as they do today, so the client can be
-- switched over behind a flag and switched back without touching the database again.
--
-- SECURITY. SECURITY DEFINER with a pinned search_path, STABLE, and it answers only about
-- `auth.uid()` — there is no parameter for "which viewer", so it cannot be asked about anyone else.
-- A null `auth.uid()` returns null rather than leaking an anonymous view. EXECUTE is revoked from
-- public and anon and granted only to authenticated, matching the overlay it mirrors.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

create or replace function public.shorts_viewer_overlay(
  p_short_ids uuid[],
  p_author_ids uuid[],
  p_page_ids uuid[]
)
returns jsonb
language plpgsql
security definer
stable
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  -- Bounded like feed_page_overlay's: a caller cannot turn one request into an unbounded scan.
  v_shorts uuid[] := (coalesce(p_short_ids, '{}'::uuid[]))[1:200];
  v_authors uuid[] := (coalesce(p_author_ids, '{}'::uuid[]))[1:500];
  v_pages uuid[] := (coalesce(p_page_ids, '{}'::uuid[]))[1:200];
begin
  if v_uid is null then
    return null;
  end if;

  return jsonb_build_object(
    -- viewer_liked: matches shorts_get_one's EXISTS on short_likes, exactly.
    'liked', coalesce((
      select jsonb_agg(sl.short_id) from public.short_likes sl
       where sl.user_id = v_uid and sl.short_id = any (v_shorts)
    ), '[]'::jsonb),
    -- viewer_saved: shorts_get_one filters on short_id and user_id only, with no item_type
    -- predicate. Kept identical on purpose — adding one here would silently change behaviour.
    'saved', coalesce((
      select jsonb_agg(si.short_id) from public.saved_items si
       where si.user_id = v_uid and si.short_id = any (v_shorts)
    ), '[]'::jsonb),
    -- viewer_following is about the BUSINESS PAGE that published the Short, not its author.
    'following', coalesce((
      select jsonb_agg(bf.business_id) from public.business_followers bf
       where bf.user_id = v_uid and bf.business_id = any (v_pages)
    ), '[]'::jsonb),
    -- Folded in so one round trip serves the whole request, as feed_page_overlay does.
    'blocked', to_jsonb(public.rec_blocked_among(v_authors)),
    -- The live counters. The shared pool can be up to FEED_POOL (10 min) old; these are read now,
    -- so a like count never shows the cache's age. RLS applies to this read.
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.id,
               'likes_count', coalesce(s.likes_count, 0),
               'comments_count', coalesce(s.comments_count, 0),
               'shares_count', coalesce(s.shares_count, 0),
               'saves_count', coalesce(s.saves_count, 0),
               'views_count', coalesce(s.views_count, 0)))
        from public.shorts s
       where s.id = any (v_shorts)
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.shorts_viewer_overlay(uuid[], uuid[], uuid[]) from public, anon;
grant execute on function public.shorts_viewer_overlay(uuid[], uuid[], uuid[]) to authenticated;

comment on function public.shorts_viewer_overlay(uuid[], uuid[], uuid[]) is
  'The per-viewer half of a Short card: likes, saves, page follows, blocked authors and live '
  'counters for auth.uid(), in one call per request. Exists so the shared half '
  '(feed_pool_shorts_viral) can be cached without ever holding one viewer''s state. '
  'Mirrors feed_page_overlay. Added 2026-10-09.';

notify pgrst, 'reload schema';
