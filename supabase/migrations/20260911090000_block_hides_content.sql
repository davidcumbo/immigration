-- Blocking now also hides CONTENT — stories, feed posts, and Shorts — not just
-- discovery/recommendation ranking and the profile page (20260906090000,
-- 20260910240000). Explicit product decision, superseding the "does not hide
-- already-visible authorship" stance documented in 20260906090000's header for
-- exactly these three surfaces: once two accounts block each other, neither can
-- see the other's stories, feed posts, or Shorts, mutually, full stop.
--
-- This does NOT touch comments, saved items, journeys, events, or Community
-- Help — those stay on the original "block removes discovery, not history"
-- rule. If that needs to change too, it is a separate, deliberate decision.
--
-- ---------------------------------------------------------------------------
-- 1. THE SHARED PRIMITIVE.
--
-- Every OTHER blocking check in this codebase (rec_blocked, the messaging RLS
-- policy, get_profile_by_id) already knows the viewer's identity from auth.uid()
-- and one of the two people being compared. What is missing is the shape Feed.tsx
-- and the Worker's cached feed page need: "here is a batch of author ids already
-- fetched from a shared/public source — tell me which ones to hide." Exposing the
-- viewer's raw excluded-ids array (rec_excluded_user_ids) would do that, but it
-- also reveals every account that has blocked the viewer, not just the ones
-- relevant to this batch — a real information leak rec_relationship_status's own
-- comment goes out of its way to avoid ("never reveals whether the OTHER party
-- blocked the viewer as a distinct fact"). Intersecting with the caller-supplied
-- batch first keeps the answer scoped to "of these specific people, who is
-- blocked" — the same thing the caller could already infer once that person's
-- content silently disappeared, and no more.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_blocked_among(p_ids uuid[])
RETURNS uuid[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT COALESCE(array_agg(DISTINCT a), '{}'::uuid[])
    -- Bounded: this batch is "ids already on one fetched page" from every
    -- call site, never user-controlled in size beyond that, but capped anyway
    -- so a malformed or malicious payload cannot turn this into an unbounded scan.
    FROM unnest(p_ids[1:500]) a
   WHERE a IS NOT NULL
     AND public.users_are_blocked((SELECT auth.uid()), a);
$function$;

REVOKE ALL ON FUNCTION public.rec_blocked_among(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_blocked_among(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.rec_blocked_among(uuid[]) IS
  'Given a batch of person ids already fetched from a shared/public source (a feed page, a story strip), returns the subset blocked with the viewer in EITHER direction. Used to filter already-cached, viewer-agnostic content per-request rather than folding a viewer-specific decision into a shared cache. Deliberately scoped to the caller-supplied batch, never the full exclusion set, to avoid revealing every account that has blocked the viewer.';

-- ---------------------------------------------------------------------------
-- 2. SHORTS.
--
-- shorts_for_you_feed already excludes blocked authors (20260906090200's unified
-- bridge). The other three read RPCs predate that migration and were never
-- updated. Same pattern, same v_excluded name, applied to each.
-- ---------------------------------------------------------------------------

-- browse (grid) — LANGUAGE sql, so the exclusion set is resolved once via a CTE
-- rather than once per row.
CREATE OR REPLACE FUNCTION public.shorts_browse_feed(p_limit integer DEFAULT 24, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH excluded AS (
    SELECT COALESCE(public.rec_excluded_user_ids(auth.uid()), '{}'::uuid[]) AS ids
  )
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
  CROSS JOIN excluded
  JOIN public.business_profiles bp ON bp.id = s.business_page_id
  WHERE public.shorts_is_visible(s)
    -- Paid placement stays out of organic browsing, same as the for-you feed.
    AND NOT s.is_sponsored
    AND (p_before IS NULL OR s.published_at < p_before)
    -- Blocking overrides relevance absolutely, same rule as every other Shorts
    -- surface: a blocked creator's Shorts are not candidates at all here either.
    AND (s.author_user_id IS NULL OR s.author_user_id <> ALL (excluded.ids))
  ORDER BY s.published_at DESC
  LIMIT greatest(1, least(COALESCE(p_limit, 24), 50));
$function$;

REVOKE ALL ON FUNCTION public.shorts_browse_feed(integer, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_browse_feed(integer, timestamp with time zone) TO authenticated;

-- following — same CTE pattern.
CREATE OR REPLACE FUNCTION public.shorts_following_feed(p_limit integer DEFAULT 10, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  WITH excluded AS (
    SELECT COALESCE(public.rec_excluded_user_ids(auth.uid()), '{}'::uuid[]) AS ids
  )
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
    true,
    s.quality_score
  FROM public.shorts s
  CROSS JOIN excluded
  JOIN public.business_profiles bp ON bp.id = s.business_page_id
  JOIN public.business_followers bf
    ON bf.business_id = s.business_page_id AND bf.user_id = auth.uid()
  WHERE s.status = 'published'
    AND s.moderation_status = 'approved'
    AND s.deleted_at IS NULL
    AND s.visibility IN ('public', 'followers')
    AND (p_before IS NULL OR s.published_at < p_before)
    -- A block still cuts a "following" relationship's visibility even though the
    -- business_followers row itself is untouched by block_user() — eligibility is
    -- re-checked at read time everywhere else in this codebase, and this surface
    -- is no exception.
    AND (s.author_user_id IS NULL OR s.author_user_id <> ALL (excluded.ids))
    AND NOT EXISTS (
      SELECT 1 FROM public.short_user_signals sig
       WHERE sig.short_id = s.id AND sig.user_id = auth.uid()
         AND (sig.not_interested OR sig.reported)
    )
  ORDER BY s.published_at DESC
  LIMIT greatest(1, least(COALESCE(p_limit, 10), 30));
$function$;

REVOKE ALL ON FUNCTION public.shorts_following_feed(integer, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_following_feed(integer, timestamp with time zone) TO authenticated;

-- viral — already plpgsql with a DECLARE block, so a plain local variable.
CREATE OR REPLACE FUNCTION public.shorts_viral_feed(
  p_limit integer DEFAULT 12,
  p_exclude uuid[] DEFAULT '{}'::uuid[]
)
RETURNS TABLE (
  id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text,
  page_public_id text, author_user_id uuid, caption text, category text, language text,
  duration_seconds numeric, width integer, height integer, aspect_ratio numeric,
  playback_type text, video_path text, master_manifest_path text,
  poster_path text, thumbnail_path text,
  likes_count integer, comments_count integer, shares_count integer, saves_count integer,
  views_count bigint, is_sponsored boolean, published_at timestamptz,
  viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  r jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 30));
  v_exclude uuid[] := COALESCE(p_exclude, '{}'::uuid[]);
  v_excluded uuid[];
  v_half_life numeric;
  v_window_days numeric;
  v_exceptional numeric;
  v_max_per_page integer;
BEGIN
  SELECT ranking INTO r FROM public.shorts_settings WHERE id;
  IF NOT (SELECT shorts_enabled FROM public.shorts_settings WHERE id) THEN RETURN; END IF;

  v_half_life   := greatest(1, COALESCE((r->>'freshness_half_life_hours')::numeric, 36));
  v_window_days := greatest(1, COALESCE((r->>'viral_window_days')::numeric, 30));
  v_exceptional := greatest(0, COALESCE((r->>'viral_exceptional_quality')::numeric, 0.30));
  v_max_per_page := greatest(1, least(COALESCE((r->>'viral_max_per_page')::integer, 1), 5));
  v_excluded := COALESCE(public.rec_excluded_user_ids(v_uid), '{}'::uuid[]);

  -- Bound the client-supplied session-dedup list: untrusted input on a hot path.
  IF array_length(v_exclude, 1) > 200 THEN v_exclude := v_exclude[1:200]; END IF;

  RETURN QUERY
  WITH viewer AS (
    SELECT p.country AS country_name FROM public.profiles p WHERE p.id = v_uid
  ),
  followed AS (
    SELECT bf.business_id FROM public.business_followers bf WHERE bf.user_id = v_uid
  ),
  -- The same lightweight interest profile the for-you feed builds: categories this
  -- viewer chose to watch through. No sensitive attribute is inferred.
  affinity_categories AS (
    SELECT s2.category
      FROM public.short_user_signals sig
      JOIN public.shorts s2 ON s2.id = sig.short_id
     WHERE sig.user_id = v_uid
       AND (sig.liked OR sig.saved OR sig.completed OR sig.max_percent >= 75)
       AND s2.category IS NOT NULL
     GROUP BY s2.category
     ORDER BY count(*) DESC
     LIMIT 5
  ),
  eligible AS (
    SELECT s.*
      FROM public.shorts s
     WHERE public.shorts_is_visible(s)
       -- Paid placement never competes in organic ranking, same as both other feeds.
       AND NOT s.is_sponsored
       AND s.id <> ALL (v_exclude)
       -- Blocking overrides relevance absolutely, same as for-you and browse/following.
       AND (s.author_user_id IS NULL OR s.author_user_id <> ALL (v_excluded))
       -- Recent, or exceptional enough that age stops mattering.
       AND (
         COALESCE(s.published_at, s.created_at) >= now() - make_interval(days => v_window_days::integer)
         OR s.quality_score >= v_exceptional
       )
       -- Only the viewer's EXPLICIT rejections are honoured here. Deliberately not the
       -- impressions/completed exclusion the swipe feed applies: a discovery row is
       -- expected to keep showing something already watched, and applying it is what
       -- emptied the browse grid.
       AND (
         v_uid IS NULL OR NOT EXISTS (
           SELECT 1 FROM public.short_user_signals sig
            WHERE sig.short_id = s.id AND sig.user_id = v_uid
              AND (sig.not_interested OR sig.reported)
         )
       )
     ORDER BY s.ranking_score DESC, s.published_at DESC
     LIMIT 250
  ),
  scored AS (
    SELECT
      e.*,
      (
        e.quality_score
        -- Exponential half-life decay, the same curve and the same configured half-life
        -- the for-you feed uses, so "fresh" means one thing platform-wide.
        + 0.5 * power(0.5, extract(epoch FROM now() - COALESCE(e.published_at, e.created_at))
                           / (v_half_life * 3600))
        + CASE WHEN EXISTS (SELECT 1 FROM followed f WHERE f.business_id = e.business_page_id)
               THEN COALESCE((r->>'affinity_following')::numeric, 0.45) ELSE 0 END
        + CASE WHEN e.category IS NOT NULL
                AND EXISTS (SELECT 1 FROM affinity_categories a WHERE a.category = e.category)
               THEN COALESCE((r->>'affinity_category')::numeric, 0.18) ELSE 0 END
        + CASE WHEN e.country_id IS NOT NULL AND EXISTS (
                 SELECT 1 FROM viewer v JOIN public.countries co ON co.id = e.country_id
                  WHERE co.name = v.country_name)
               THEN COALESCE((r->>'affinity_country')::numeric, 0.12) ELSE 0 END
      ) AS feed_score
      -- No exploration budget term, unlike the for-you feed. That budget is a
      -- distribution mechanic for an infinite swipe surface that has impressions to
      -- spend; this row is six cards asking "what is performing right now", and giving
      -- unproven content a boost here would make it answer a different question.
      FROM eligible e
  ),
  diversified AS (
    SELECT sc.*,
           row_number() OVER (PARTITION BY sc.business_page_id
                              ORDER BY sc.feed_score DESC, sc.published_at DESC) AS page_rank
      FROM scored sc
  ),
  ranked AS (
    SELECT d.*,
           -- Two tiers rather than a hard cut. Tier 0 is the diversified set, so the row
           -- LEADS with one card per page and no publisher can own the part of it people
           -- actually look at. Tier 1 backfills from the same pool, best-scored first,
           -- and only comes into play when the platform does not yet have enough distinct
           -- publishers to fill the row — today that is 12 eligible Shorts across 2 pages,
           -- where a strict cap renders two cards against a twelve-card request and the
           -- row reads as broken. Diversity is a preference to express, not a reason to
           -- ship an empty strip.
           CASE WHEN d.page_rank <= v_max_per_page THEN 0 ELSE 1 END AS tier
      FROM diversified d
  )
  SELECT
    d.id, d.business_page_id,
    COALESCE(bp.business_name, bp.name), bp.logo_url, bp.category, bp.public_id,
    d.author_user_id, d.caption, d.category, d.language,
    d.duration_seconds, d.width, d.height, d.aspect_ratio,
    d.playback_type, d.video_path, d.master_manifest_path, d.poster_path, d.thumbnail_path,
    d.likes_count, d.comments_count, d.shares_count, d.saves_count, d.views_count,
    d.is_sponsored, d.published_at,
    EXISTS (SELECT 1 FROM public.short_likes sl WHERE sl.short_id = d.id AND sl.user_id = v_uid),
    EXISTS (SELECT 1 FROM public.saved_items si WHERE si.short_id = d.id AND si.user_id = v_uid),
    EXISTS (SELECT 1 FROM public.business_followers bf
             WHERE bf.business_id = d.business_page_id AND bf.user_id = v_uid),
    round(d.feed_score, 6)
  FROM ranked d
  JOIN public.business_profiles bp ON bp.id = d.business_page_id
  ORDER BY d.tier, d.feed_score DESC, d.published_at DESC
  LIMIT v_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_viral_feed(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_viral_feed(integer, uuid[]) TO authenticated;

-- Single-short deep link. Unlike a profile page or a feed post — where this
-- platform deliberately keeps "already-reachable content" visible even across a
-- block — the user's explicit ask covers Shorts by name alongside stories and
-- feed posts, so this diverges from that older precedent on purpose: a direct
-- link to a blocked creator's Short now reads exactly like a Short that does not
-- exist, same as shorts_is_visible's other failure modes. Moderators keep seeing
-- it regardless (shorts_can_moderate short-circuits the new check, same as it
-- already does for the visibility check above it) — a personal block must not be
-- able to hide a Short from the person whose job is to review it.
CREATE OR REPLACE FUNCTION public.shorts_get_one(p_short_id uuid)
RETURNS TABLE (
  id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text,
  page_public_id text, author_user_id uuid, caption text, category text, language text,
  duration_seconds numeric, width integer, height integer, aspect_ratio numeric,
  playback_type text, video_path text, master_manifest_path text,
  poster_path text, thumbnail_path text,
  likes_count integer, comments_count integer, shares_count integer, saves_count integer,
  views_count bigint, is_sponsored boolean, published_at timestamptz,
  viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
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
  WHERE s.id = p_short_id
    AND (
      public.shorts_is_visible(s)
      OR s.author_user_id = auth.uid()
      OR public.shorts_can_moderate()
    )
    AND (
      s.author_user_id IS NULL
      OR s.author_user_id = auth.uid()
      OR public.shorts_can_moderate()
      OR NOT public.users_are_blocked(auth.uid(), s.author_user_id)
    );
$function$;

REVOKE ALL ON FUNCTION public.shorts_get_one(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_get_one(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
