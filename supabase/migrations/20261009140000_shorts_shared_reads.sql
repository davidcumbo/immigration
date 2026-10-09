-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- The shared half of two more Shorts reads, so the Worker can cache them without ever holding
-- one viewer's state: the Search grid (shorts_browse_feed) and opening one Short (shorts_get_one).
-- ════════════════════════════════════════════════════════════════════════════════════════════════
--
-- WHY. Both of today's functions compute `viewer_liked`, `viewer_saved` and `viewer_following` from
-- `auth.uid()`, so neither can be cached as it stands: a shared entry holding those columns shows
-- one member's likes and saves to everybody. The split already used for the viral feed applies —
-- a viewer-independent half that caches, plus `shorts_viewer_overlay` (20261009120000) for the rest.
--
-- THE TRAP THESE FUNCTIONS ARE BUILT AROUND, and it is not obvious. `public.shorts_is_visible`
-- looks like a property of the Short, but it contains an `auth.uid()`:
--
--     visibility = 'public'
--     OR (visibility = 'followers' AND EXISTS (… business_followers … user_id = auth.uid()))
--
-- So "is this Short visible" is a per-viewer question whenever a Short is followers-only, and a
-- cache built on it would either hide a Short from a follower who may see it, or — far worse — put
-- a followers-only Short into an entry served to everyone.
--
-- These functions therefore return ONLY `visibility = 'public'` rows, which really are identical
-- for every viewer, AND a flag saying whether any followers-only Short exists at all. The Worker
-- refuses to serve from the edge while that flag is true and lets the client fall back to today's
-- SQL path, which answers correctly per viewer. Production has 0 followers-only Shorts out of 32
-- today (verified 2026-10-09), so the edge path serves everyone; the day someone publishes one, the
-- flag flips and the surface returns to the database on its own, with nothing to remember.
--
-- WHAT IS DELIBERATELY NOT HERE. The author's own unpublished Shorts and a moderator's view, which
-- `shorts_get_one` grants through `author_user_id = auth.uid() OR shorts_can_moderate()`. Those are
-- per-viewer by definition. `shorts_public_cards` simply does not return a non-public Short, so the
-- Worker finds nothing, answers 404, and the caller goes to the per-viewer path. No special case.
--
-- SECURITY. Both are SECURITY DEFINER, STABLE, with a pinned search_path, and take no viewer
-- parameter, so neither can be asked a question about somebody else. Both are, by construction,
-- answerable without knowing who is asking — that is the whole point. EXECUTE is revoked from
-- public and anon and granted to authenticated, matching feed_page_overlay and the overlay.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

-- ── The card, shared ───────────────────────────────────────────────────────────────────────────
-- One place defining the columns both functions return, so the two can never drift apart and both
-- match what shorts_get_one / shorts_browse_feed give the client, minus the three viewer booleans.
create or replace function public.shorts_public_card_json(p_short public.shorts, p_page public.business_profiles)
returns jsonb
language sql
immutable
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'id', p_short.id,
    'business_page_id', p_short.business_page_id,
    'page_name', coalesce(p_page.business_name, p_page.name),
    'page_logo_url', p_page.logo_url,
    'page_category', p_page.category,
    'page_public_id', p_page.public_id,
    'author_user_id', p_short.author_user_id,
    'caption', p_short.caption,
    'category', p_short.category,
    'language', p_short.language,
    'duration_seconds', p_short.duration_seconds,
    'width', p_short.width,
    'height', p_short.height,
    'aspect_ratio', p_short.aspect_ratio,
    'playback_type', p_short.playback_type,
    'video_path', p_short.video_path,
    'master_manifest_path', p_short.master_manifest_path,
    'poster_path', p_short.poster_path,
    'thumbnail_path', p_short.thumbnail_path,
    'likes_count', p_short.likes_count,
    'comments_count', p_short.comments_count,
    'shares_count', p_short.shares_count,
    'saves_count', p_short.saves_count,
    'views_count', p_short.views_count,
    'is_sponsored', p_short.is_sponsored,
    'published_at', p_short.published_at,
    'created_at', p_short.created_at,
    'score', p_short.quality_score
  );
$function$;

-- ── The Search grid's candidates, shared ───────────────────────────────────────────────────────
-- Mirrors shorts_browse_feed: recency order, sponsored excluded, same page size ceiling. What it
-- does NOT do is exclude the viewer's blocked authors — that is per-viewer and the Worker applies
-- it from `shorts_viewer_overlay`, which already returns `blocked`.
create or replace function public.shorts_public_recent(p_limit integer, p_before timestamptz)
returns jsonb
language sql
security definer
stable
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'restricted_exists', exists (
      select 1 from public.shorts s
       where s.visibility <> 'public'
         and s.status = 'published' and s.moderation_status = 'approved' and s.deleted_at is null
    ),
    'items', coalesce((
      select jsonb_agg(public.shorts_public_card_json(s, bp) order by s.published_at desc)
      from (
        select s.* from public.shorts s
         where s.status = 'published'
           and s.moderation_status = 'approved'
           and s.deleted_at is null
           and s.visibility = 'public'
           and not s.is_sponsored
           and (p_before is null or s.published_at < p_before)
         order by s.published_at desc
         limit greatest(1, least(coalesce(p_limit, 24), 50))
      ) s
      join public.business_profiles bp on bp.id = s.business_page_id
    ), '[]'::jsonb)
  );
$function$;

-- ── One Short by id, shared ────────────────────────────────────────────────────────────────────
-- Bounded like every other batch function here. Returns only public Shorts; an id that is a draft,
-- removed, rejected or followers-only simply does not come back, and the Worker falls back.
create or replace function public.shorts_public_cards(p_ids uuid[])
returns jsonb
language sql
security definer
stable
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'restricted_exists', exists (
      select 1 from public.shorts s
       where s.id = any ((coalesce(p_ids, '{}'::uuid[]))[1:50])
         and s.visibility <> 'public'
         and s.status = 'published' and s.moderation_status = 'approved' and s.deleted_at is null
    ),
    'items', coalesce((
      select jsonb_agg(public.shorts_public_card_json(s, bp))
      from public.shorts s
      join public.business_profiles bp on bp.id = s.business_page_id
      where s.id = any ((coalesce(p_ids, '{}'::uuid[]))[1:50])
        and s.status = 'published'
        and s.moderation_status = 'approved'
        and s.deleted_at is null
        and s.visibility = 'public'
    ), '[]'::jsonb)
  );
$function$;

revoke all on function public.shorts_public_card_json(public.shorts, public.business_profiles) from public, anon;
revoke all on function public.shorts_public_recent(integer, timestamptz) from public, anon;
revoke all on function public.shorts_public_cards(uuid[]) from public, anon;
grant execute on function public.shorts_public_card_json(public.shorts, public.business_profiles) to authenticated;
grant execute on function public.shorts_public_recent(integer, timestamptz) to authenticated;
grant execute on function public.shorts_public_cards(uuid[]) to authenticated;

comment on function public.shorts_public_recent(integer, timestamptz) is
  'The viewer-independent half of shorts_browse_feed: public Shorts by recency, plus a flag saying '
  'whether any followers-only Short exists. The Worker caches this and refuses the edge path while '
  'the flag is true, because shorts_is_visible() is per-viewer for followers-only content. 2026-10-09.';
comment on function public.shorts_public_cards(uuid[]) is
  'The viewer-independent half of shorts_get_one, for up to 50 ids. Public Shorts only: an author''s '
  'own draft and a moderator''s view are per-viewer and stay on the database path. 2026-10-09.';

notify pgrst, 'reload schema';
