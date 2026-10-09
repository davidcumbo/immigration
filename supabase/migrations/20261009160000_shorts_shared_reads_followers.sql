-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- Shorts shared reads, second cut: carry followers-only Shorts instead of giving up on the edge
-- the moment one exists.
-- ════════════════════════════════════════════════════════════════════════════════════════════════
--
-- WHAT HAPPENED. 20261009140000 (applied an hour ago) answered the followers-only problem by
-- refusing: it returned only `visibility = 'public'` rows plus a `restricted_exists` flag, and the
-- Worker was to stay off the edge while that flag was true. Production had 0 followers-only Shorts
-- when it was written. Minutes later the owner published one to test exactly this, the flag flipped
-- to true, and the whole optimisation became permanently inert. A guard that disables the feature
-- the first time the product is used normally is not a guard, it is a cancellation.
--
-- WHAT THIS DOES INSTEAD. It returns followers-only Shorts too, each row carrying its own
-- `visibility` and `business_page_id`, and the Worker decides per REQUEST — a followers-only Short
-- is included only when the viewer's cached vector lists that page in `followedBusinesses`. The
-- payload is still byte-identical for every viewer, which is what makes it cacheable; the decision
-- about who may see what is made per request and is never cached. That is exactly how blocked
-- authors are already handled: the shared pool carries them and the edge drops them per viewer.
--
-- WHY THAT IS SAFE ENOUGH, stated plainly rather than assumed:
--   1. The Worker defaults to DENY. A row is emitted only if it is public, or if the viewer
--      positively follows its page. Anything it cannot justify is dropped, including a row whose
--      `visibility` it does not recognise — a new visibility value added later fails closed.
--   2. Playback has an independent gate. `handleShortsPlaybackToken` (worker/index.ts:5162)
--      re-checks visibility against the database through the CALLER'S OWN token, so an id the
--      caller may not watch gets no token and cannot play, even if a card somehow reached them.
--   3. The residual risk is metadata only (caption, page name, poster path) and only if the
--      per-request filter is wrong — which is what the tests on the route exist to prevent.
-- It is a real risk, not a zero one, and it is the reason the filter is default-deny rather than
-- a blocklist.
--
-- `restricted_exists` stays in the payload. It is no longer a kill switch, it is an observation:
-- the Worker logs it so there is a signal if the followers-only path ever starts carrying volume.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

-- The card gains `visibility`, so the edge can make a per-viewer decision from it.
create or replace function public.shorts_public_card_json(p_short public.shorts, p_page public.business_profiles)
returns jsonb
language sql
immutable
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'id', p_short.id,
    'business_page_id', p_short.business_page_id,
    'visibility', p_short.visibility,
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

-- Recency candidates: public AND followers-only. Over-fetches on purpose, because the edge drops
-- what this viewer may not see and the page would otherwise come up short for a non-follower.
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
       where s.visibility = 'followers'
         and s.status = 'published' and s.moderation_status = 'approved' and s.deleted_at is null
    ),
    'items', coalesce((
      select jsonb_agg(public.shorts_public_card_json(s, bp) order by s.published_at desc)
      from (
        select s.* from public.shorts s
         where s.status = 'published'
           and s.moderation_status = 'approved'
           and s.deleted_at is null
           and s.visibility in ('public', 'followers')
           and not s.is_sponsored
           and (p_before is null or s.published_at < p_before)
         order by s.published_at desc
         -- Twice the page, capped: enough slack that dropping a non-follower's restricted rows
         -- still fills the page, without turning one request into a scan.
         limit greatest(1, least(coalesce(p_limit, 24) * 2, 100))
      ) s
      join public.business_profiles bp on bp.id = s.business_page_id
    ), '[]'::jsonb)
  );
$function$;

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
         and s.visibility = 'followers'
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
        and s.visibility in ('public', 'followers')
    ), '[]'::jsonb)
  );
$function$;

comment on function public.shorts_public_recent(integer, timestamptz) is
  'Viewer-independent candidates for the Search grid: public AND followers-only Shorts by recency, '
  'each carrying its own visibility. Byte-identical for every caller, so it caches; the Worker '
  'decides per request, default-deny, including a followers-only row only for a viewer who follows '
  'that page. Over-fetches 2x so a non-follower still gets a full page. 2026-10-09.';
comment on function public.shorts_public_cards(uuid[]) is
  'The same, for up to 50 ids. An author''s own draft and a moderator''s view stay on the database '
  'path: neither is representable in a shared payload. 2026-10-09.';

notify pgrst, 'reload schema';
