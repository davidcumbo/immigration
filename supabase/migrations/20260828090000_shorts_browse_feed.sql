-- Shorts — a browse feed for the Feed's Shorts grid (Instagram Reels-tab style).
--
-- The grid was wired to shorts_for_you_feed(), which is the SWIPE feed's ranking
-- function. That function deliberately hides anything the viewer has already impressed
-- twice, completed, or marked not-interested in — correct for an infinite swipe feed,
-- where showing the same clip twice feels broken, but wrong for a browse grid, where
-- re-showing something already watched is completely normal (nobody expects Instagram's
-- own Reels tab to forget a video once they've watched it).
--
-- With this project's current handful of published Shorts, that mismatch was not a
-- theoretical edge case: a single test account that opened and replayed each one during
-- development had already pushed every published Short's impressions/completed signal
-- past the swipe feed's exclusion threshold, so the grid rendered "no Shorts to show yet"
-- with real, live, published content sitting in the table the whole time.
--
-- This function is deliberately NOT personalized: no exclusion, no per-viewer scoring,
-- just the same shorts_is_visible() boundary every other feed already trusts, ordered by
-- recency with the same before-cursor pagination shorts_page_feed already uses.

CREATE OR REPLACE FUNCTION public.shorts_browse_feed(
  p_limit integer DEFAULT 24,
  p_before timestamp with time zone DEFAULT NULL
)
RETURNS TABLE(
  id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text,
  page_public_id text, author_user_id uuid, caption text, category text, language text,
  duration_seconds numeric, width integer, height integer, aspect_ratio numeric,
  playback_type text, video_path text, master_manifest_path text, poster_path text,
  thumbnail_path text, likes_count integer, comments_count integer, shares_count integer,
  saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone,
  viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT
    s.id, s.business_page_id,
    COALESCE(bp.business_name, bp.name), bp.logo_url, bp.category, bp.public_id,
    s.author_user_id, s.caption, s.category, s.language,
    s.duration_seconds, s.width, s.height, s.aspect_ratio,
    s.playback_type, s.video_path, s.master_manifest_path, s.poster_path, s.thumbnail_path,
    s.likes_count, s.comments_count, s.shares_count, s.saves_count, s.views_count,
    s.is_sponsored, s.published_at,
    EXISTS (SELECT 1 FROM public.short_likes sl WHERE sl.short_id = s.id AND sl.user_id = auth.uid()),
    EXISTS (SELECT 1 FROM public.saved_items si WHERE si.short_id = s.id AND si.user_id = auth.uid()),
    EXISTS (SELECT 1 FROM public.business_followers bf
             WHERE bf.business_id = s.business_page_id AND bf.user_id = auth.uid()),
    s.quality_score
  FROM public.shorts s
  JOIN public.business_profiles bp ON bp.id = s.business_page_id
  WHERE public.shorts_is_visible(s)
    -- Paid placement stays out of organic browsing, same as the for-you feed.
    AND NOT s.is_sponsored
    AND (p_before IS NULL OR s.published_at < p_before)
  ORDER BY s.published_at DESC
  LIMIT greatest(1, least(COALESCE(p_limit, 24), 50));
$function$;

-- Same posture as every other Shorts RPC: no anon, no bare PUBLIC grant (Postgres
-- auto-grants EXECUTE to PUBLIC on a new function unless revoked — see the
-- 20260827104942 migration's postmortem on exactly this).
REVOKE ALL ON FUNCTION public.shorts_browse_feed(integer, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_browse_feed(integer, timestamp with time zone) TO authenticated;

NOTIFY pgrst, 'reload schema';
