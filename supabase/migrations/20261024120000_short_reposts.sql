-- ============================================================================
-- Reposts for Shorts (the owner, 2026-10-24: "ponha sistema de repostar no shorts também").
--
-- Mirrors short_likes exactly: one row per (short, user) IS the repost, written by the Worker's
-- rate-limited /api/social/short-repost with the user's JWT; RLS pins user_id to auth.uid(),
-- refuses a pending-compliance account and a Short the user may not see; a trigger keeps
-- shorts.reposts_count. Every Short read that carries saves_count/viewer_saved now carries
-- reposts_count/viewer_reposted too (the six RETURNS TABLE readers are dropped and re-created
-- from their LIVE bodies with the two columns appended last; the edge pool and the viewer vector
-- gain the same facts). No begin/commit of its own (rehearsals run it inside one).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.short_reposts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  short_id uuid NOT NULL REFERENCES public.shorts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (short_id, user_id)
);
CREATE INDEX IF NOT EXISTS short_reposts_user_created_idx ON public.short_reposts (user_id, created_at DESC);

ALTER TABLE public.shorts ADD COLUMN IF NOT EXISTS reposts_count integer NOT NULL DEFAULT 0 CHECK (reposts_count >= 0);
REVOKE UPDATE (reposts_count) ON public.shorts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_short_reposts_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.shorts SET reposts_count = reposts_count + 1 WHERE id = NEW.short_id;
  ELSE
    UPDATE public.shorts SET reposts_count = GREATEST(reposts_count - 1, 0) WHERE id = OLD.short_id;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$function$;
REVOKE ALL ON FUNCTION public.sync_short_reposts_count() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_short_reposts_sync_count ON public.short_reposts;
CREATE TRIGGER trg_short_reposts_sync_count
AFTER INSERT OR DELETE ON public.short_reposts
FOR EACH ROW EXECUTE FUNCTION public.sync_short_reposts_count();

-- Fail-closed: RLS on, nothing granted but what the Worker's toggle needs.
ALTER TABLE public.short_reposts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.short_reposts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.short_reposts TO authenticated;

DROP POLICY IF EXISTS short_reposts_select ON public.short_reposts;
CREATE POLICY short_reposts_select ON public.short_reposts
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS short_reposts_insert_own ON public.short_reposts;
CREATE POLICY short_reposts_insert_own ON public.short_reposts
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND NOT (SELECT public.has_pending_compliance())
    -- You can only repost something you are allowed to see.
    AND EXISTS (SELECT 1 FROM public.shorts s WHERE s.id = short_reposts.short_id AND public.shorts_is_visible(s))
  );

DROP POLICY IF EXISTS short_reposts_delete_own ON public.short_reposts;
CREATE POLICY short_reposts_delete_own ON public.short_reposts
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.is_admin()));

-- shorts_for_you_feed: the live body, with reposts_count and viewer_reposted appended.
DROP FUNCTION IF EXISTS public.shorts_for_you_feed(integer, uuid[]);
CREATE OR REPLACE FUNCTION public.shorts_for_you_feed(p_limit integer DEFAULT 10, p_exclude uuid[] DEFAULT '{}'::uuid[])
 RETURNS TABLE(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric, reposts_count integer, viewer_reposted boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
-- This function's RETURNS TABLE names (id, published_at, views_count, ...) are also
-- column names on the tables it queries. Without this, plpgsql resolves `WHERE id` to the
-- output variable and raises "column reference is ambiguous" at runtime. Preferring the
-- column is correct everywhere here: every OUT value is assigned positionally by the
-- final SELECT, never by name.
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  r jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 10), 30));
  v_exclude uuid[] := COALESCE(p_exclude, '{}'::uuid[]);
  v_half_life numeric;
  v_max_per_page integer;
  -- Unified profile, resolved once per request. Shorts keeps its own signals as the
  -- primary evidence; this imports intent learned on other surfaces.
  v_profile jsonb;
  v_w_topic numeric;
  v_w_country numeric;
  v_excluded uuid[];
BEGIN
  SELECT ranking INTO r FROM public.shorts_settings WHERE id;
  IF NOT (SELECT shorts_enabled FROM public.shorts_settings WHERE id) THEN RETURN; END IF;

  v_profile := public.rec_viewer_profile(v_uid);
  SELECT public.paths_knob(weights->'shorts', 'w_unified_topic', 0.30, 0, 5),
         public.paths_knob(weights->'shorts', 'w_unified_country', 0.20, 0, 5)
    INTO v_w_topic, v_w_country
    FROM public.recommendation_settings WHERE id;
  v_excluded := COALESCE(public.rec_excluded_user_ids(v_uid), '{}'::uuid[]);

  v_half_life := greatest(1, COALESCE((r->>'freshness_half_life_hours')::numeric, 36));
  v_max_per_page := greatest(1, least(COALESCE((r->>'max_per_page_in_page')::integer, 2), 5));
  -- Bound the client-supplied session-dedup list: it is untrusted input on a hot path.
  IF array_length(v_exclude, 1) > 200 THEN v_exclude := v_exclude[1:200]; END IF;

  RETURN QUERY
  WITH viewer AS (
    SELECT p.country AS country_name FROM public.profiles p WHERE p.id = v_uid
  ),
  followed AS (
    SELECT bf.business_id FROM public.business_followers bf WHERE bf.user_id = v_uid
  ),
  -- What this viewer has actually engaged with recently, used as a lightweight interest
  -- profile. No sensitive attribute is inferred — only categories they chose to watch.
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
     WHERE s.status = 'published'
       AND s.moderation_status = 'approved'
       AND s.deleted_at IS NULL
       AND s.visibility = 'public'
       AND NOT s.is_sponsored          -- paid placement never competes in organic ranking
       AND s.id <> ALL (v_exclude)
       -- Blocking overrides relevance absolutely: a blocked creator's Shorts are not
       -- ranked lower, they are not candidates at all.
       AND (s.author_user_id IS NULL OR s.author_user_id <> ALL (v_excluded))
       AND (
         v_uid IS NULL OR NOT EXISTS (
           SELECT 1 FROM public.short_user_signals sig
            WHERE sig.short_id = s.id AND sig.user_id = v_uid
              AND (sig.not_interested OR sig.reported)
         )
       )
  ),
  -- Two bounded candidate pools instead of one. Exploitation alone would starve every new
  -- short once enough scored content exists, which is exactly the failure the progressive
  -- distribution design exists to avoid.
  candidates AS (
    (SELECT * FROM eligible ORDER BY ranking_score DESC, published_at DESC LIMIT 250)
    UNION
    (SELECT * FROM eligible
      WHERE impressions_count < COALESCE((r->'exploration_stages'->>0)::numeric, 300)
      ORDER BY published_at DESC LIMIT 150)
  ),
  scored AS (
    SELECT
      c.*,
      (
        c.quality_score
        -- Freshness: exponential half-life decay, so today's good content outranks last
        -- month's equally good content without erasing the back catalogue.
        + 0.5 * power(0.5, extract(epoch FROM now() - COALESCE(c.published_at, c.created_at))
                           / (v_half_life * 3600))
        + CASE WHEN EXISTS (SELECT 1 FROM followed f WHERE f.business_id = c.business_page_id)
               THEN COALESCE((r->>'affinity_following')::numeric, 0.45) ELSE 0 END
        + CASE WHEN c.category IS NOT NULL
                AND EXISTS (SELECT 1 FROM affinity_categories a WHERE a.category = c.category)
               THEN COALESCE((r->>'affinity_category')::numeric, 0.18) ELSE 0 END
        + CASE WHEN c.country_id IS NOT NULL AND EXISTS (
                 SELECT 1 FROM viewer v JOIN public.countries co ON co.id = c.country_id
                  WHERE co.name = v.country_name)
               THEN COALESCE((r->>'affinity_country')::numeric, 0.12) ELSE 0 END
        -- Unified interest, imported from every other surface. Deliberately additive and
        -- small: it supplements the Shorts-native signals above rather than competing
        -- with them, so a user's actual watch behaviour still dominates its own surface.
        -- Both knobs are config; setting them to 0 disables the inbound path entirely.
        + v_w_topic * COALESCE((
            SELECT avg(COALESCE((v_profile->'topic'->>t)::numeric, 0))
              FROM unnest(COALESCE(ct.topics, '{}'::text[])) t), 0)
        + v_w_country * COALESCE(
            (v_profile->'country'->>c.country_id::text)::numeric, 0)
        -- Exploration budget: a boost that decays as the short consumes its current
        -- tier's impressions, and disappears once the tier is full.
        + CASE
            WHEN c.impressions_count < COALESCE(
                   (r->'exploration_stages'->>least(c.exploration_stage,
                      jsonb_array_length(COALESCE(r->'exploration_stages','[]'::jsonb)) - 1))::numeric, 300)
            THEN COALESCE((r->>'exploration_boost')::numeric, 0.35)
                 * (1 - c.impressions_count::numeric / greatest(1, COALESCE(
                     (r->'exploration_stages'->>least(c.exploration_stage,
                        jsonb_array_length(COALESCE(r->'exploration_stages','[]'::jsonb)) - 1))::numeric, 300)))
            -- Budget spent without clearing the bar: throttled, not deleted.
            ELSE -0.25
          END
        -- Already seen: a demotion, not a deletion. Graded, so the ordering inside
        -- the "seen" group stays meaningful (fewer impressions first, completed
        -- last), and large enough that anything unseen outranks anything seen while
        -- unseen content exists. Both knobs are config: raising penalty_seen_completed
        -- far enough reproduces the old hard cutoff, setting both to 0 disables it.
        - LEAST(COALESCE((SELECT sg.impressions FROM public.short_user_signals sg
                           WHERE sg.short_id = c.id AND sg.user_id = v_uid), 0), 20)
          * COALESCE((r->>'penalty_seen_impression')::numeric, 0.6)
        - CASE WHEN EXISTS (SELECT 1 FROM public.short_user_signals sg
                             WHERE sg.short_id = c.id AND sg.user_id = v_uid
                               AND sg.completed)
               THEN COALESCE((r->>'penalty_seen_completed')::numeric, 6) ELSE 0 END
      )::numeric AS feed_score
    FROM candidates c
    LEFT JOIN public.path_content_tags ct
      ON ct.kind = 'short' AND ct.target_id = c.id
  ),
  diversified AS (
    SELECT sc.*,
           row_number() OVER (PARTITION BY sc.business_page_id ORDER BY sc.feed_score DESC) AS page_rank
      FROM scored sc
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
    EXISTS (SELECT 1 FROM followed f WHERE f.business_id = d.business_page_id),
    round(d.feed_score, 6),
    d.reposts_count,
    EXISTS (SELECT 1 FROM public.short_reposts sr WHERE sr.short_id = d.id AND sr.user_id = v_uid)
  FROM diversified d
  JOIN public.business_profiles bp ON bp.id = d.business_page_id
  WHERE d.page_rank <= v_max_per_page
  ORDER BY d.feed_score DESC
  LIMIT v_limit;
END;
$function$;
REVOKE ALL ON FUNCTION public.shorts_for_you_feed(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_for_you_feed(integer, uuid[]) TO authenticated, service_role;

-- shorts_browse_feed: the live body, with reposts_count and viewer_reposted appended.
DROP FUNCTION IF EXISTS public.shorts_browse_feed(integer, timestamp with time zone);
CREATE OR REPLACE FUNCTION public.shorts_browse_feed(p_limit integer DEFAULT 24, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric, reposts_count integer, viewer_reposted boolean)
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
    s.quality_score,
    s.reposts_count,
    EXISTS (SELECT 1 FROM public.short_reposts sr WHERE sr.short_id = s.id AND sr.user_id = auth.uid())
  FROM public.shorts s
  CROSS JOIN excluded
  JOIN public.business_profiles bp ON bp.id = s.business_page_id
  WHERE public.shorts_is_visible(s)
    AND NOT s.is_sponsored
    AND (p_before IS NULL OR s.published_at < p_before)
    AND (s.author_user_id IS NULL OR s.author_user_id <> ALL (excluded.ids))
  ORDER BY s.published_at DESC
  LIMIT greatest(1, least(COALESCE(p_limit, 24), 50));
$function$;
REVOKE ALL ON FUNCTION public.shorts_browse_feed(integer, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_browse_feed(integer, timestamp with time zone) TO authenticated, service_role;

-- shorts_following_feed: the live body, with reposts_count and viewer_reposted appended.
DROP FUNCTION IF EXISTS public.shorts_following_feed(integer, timestamp with time zone);
CREATE OR REPLACE FUNCTION public.shorts_following_feed(p_limit integer DEFAULT 10, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric, reposts_count integer, viewer_reposted boolean)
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
    s.quality_score,
    s.reposts_count,
    EXISTS (SELECT 1 FROM public.short_reposts sr WHERE sr.short_id = s.id AND sr.user_id = auth.uid())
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
GRANT EXECUTE ON FUNCTION public.shorts_following_feed(integer, timestamp with time zone) TO authenticated, service_role;

-- shorts_viral_feed: the live body, with reposts_count and viewer_reposted appended.
DROP FUNCTION IF EXISTS public.shorts_viral_feed(integer, uuid[]);
CREATE OR REPLACE FUNCTION public.shorts_viral_feed(p_limit integer DEFAULT 12, p_exclude uuid[] DEFAULT '{}'::uuid[])
 RETURNS TABLE(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric, reposts_count integer, viewer_reposted boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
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
       AND NOT s.is_sponsored
       AND s.id <> ALL (v_exclude)
       AND (s.author_user_id IS NULL OR s.author_user_id <> ALL (v_excluded))
       AND (
         COALESCE(s.published_at, s.created_at) >= now() - make_interval(days => v_window_days::integer)
         OR s.quality_score >= v_exceptional
       )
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
    round(d.feed_score, 6),
    d.reposts_count,
    EXISTS (SELECT 1 FROM public.short_reposts sr WHERE sr.short_id = d.id AND sr.user_id = v_uid)
  FROM ranked d
  JOIN public.business_profiles bp ON bp.id = d.business_page_id
  ORDER BY d.tier, d.feed_score DESC, d.published_at DESC
  LIMIT v_limit;
END;
$function$;
REVOKE ALL ON FUNCTION public.shorts_viral_feed(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_viral_feed(integer, uuid[]) TO authenticated, service_role;

-- shorts_get_one: the live body, with reposts_count and viewer_reposted appended.
DROP FUNCTION IF EXISTS public.shorts_get_one(uuid);
CREATE OR REPLACE FUNCTION public.shorts_get_one(p_short_id uuid)
 RETURNS TABLE(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric, reposts_count integer, viewer_reposted boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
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
    s.quality_score,
    s.reposts_count,
    EXISTS (SELECT 1 FROM public.short_reposts sr WHERE sr.short_id = s.id AND sr.user_id = auth.uid())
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
GRANT EXECUTE ON FUNCTION public.shorts_get_one(uuid) TO authenticated, service_role;

-- shorts_page_feed: the live body, with reposts_count and viewer_reposted appended.
DROP FUNCTION IF EXISTS public.shorts_page_feed(uuid, integer, timestamp with time zone);
CREATE OR REPLACE FUNCTION public.shorts_page_feed(p_business_page_id uuid, p_limit integer DEFAULT 12, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric, reposts_count integer, viewer_reposted boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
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
    s.quality_score,
    s.reposts_count,
    EXISTS (SELECT 1 FROM public.short_reposts sr WHERE sr.short_id = s.id AND sr.user_id = auth.uid())
  FROM public.shorts s
  JOIN public.business_profiles bp ON bp.id = s.business_page_id
  WHERE s.business_page_id = p_business_page_id
    AND public.shorts_is_visible(s)
    AND (p_before IS NULL OR s.published_at < p_before)
  ORDER BY s.published_at DESC
  LIMIT greatest(1, least(COALESCE(p_limit, 12), 30));
$function$;
REVOKE ALL ON FUNCTION public.shorts_page_feed(uuid, integer, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_page_feed(uuid, integer, timestamp with time zone) TO authenticated, service_role;

-- The edge pool (no viewer state) carries the count; grants are kept by CREATE OR REPLACE.
CREATE OR REPLACE FUNCTION public.feed_pool_shorts_viral(p_limit integer DEFAULT 60)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
        'reposts_count', s.reposts_count,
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

-- The viewer vector carries this viewer's reposted Shorts, as it does their liked and saved ones.
CREATE OR REPLACE FUNCTION public.feed_viewer_vector()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
    'repostedShorts', coalesce((
      select jsonb_agg(x.short_id)
        from (select sr.short_id from public.short_reposts sr
               where sr.user_id = v_uid order by sr.created_at desc limit 500) x), '[]'::jsonb),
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

NOTIFY pgrst, 'reload schema';
