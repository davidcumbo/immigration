-- Shorts — the Home Feed's viral discovery row.
--
-- Why a third feed function rather than reusing one of the two that already exist:
--
--   * shorts_for_you_feed ranks properly, but it is the SWIPE feed's function and
--     deliberately hides anything this viewer has already impressed twice or completed.
--     A discovery row that empties itself once someone has scrolled past it twice is the
--     exact failure 20260828090000 wrote up for the browse grid — with this project's
--     handful of published Shorts, one developer replaying each of them is enough to
--     empty it entirely.
--   * shorts_browse_feed keeps showing watched content, but orders by published_at
--     alone. Recency is not virality.
--
-- This takes the ranking half of the first and the "do not forget what I watched" half
-- of the second. It shares shorts_settings.ranking with the for-you feed rather than
-- carrying its own copy of the weights, so retuning the algorithm in the admin panel
-- retunes both surfaces at once and they cannot silently drift apart.
--
-- Follower count is not an input, here or anywhere upstream: quality_score is computed
-- from per-impression engagement RATES (shorts_recompute_score), so a page with 40
-- followers and a video people actually watch outranks a large page with a video they
-- skip. That is the whole point of the split, and this function must not undo it.

-- Three keys this surface needs, merged into the existing ranking config rather than
-- hardcoded at the call sites. `||` on the left keeps every value an operator has
-- already tuned and only fills in what is missing.
UPDATE public.shorts_settings
   SET ranking = jsonb_build_object(
         -- Strong preference for recent, without a cliff: anything published inside the
         -- window competes on score alone.
         'viral_window_days', 30,
         -- ...and the escape hatch that keeps the window from being a hard cutoff. An
         -- older Short still clearing this quality bar stays eligible indefinitely,
         -- which is what "allow older exceptional Shorts" means in practice.
         'viral_exceptional_quality', 0.30,
         -- Creator diversity. One card per page in the visible set: the row is ~6 cards
         -- wide, so a cap of 2 would let a single publisher own a third of it.
         'viral_max_per_page', 1
       ) || ranking
 WHERE id;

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
-- Same reason as shorts_for_you_feed: the RETURNS TABLE names collide with real column
-- names on the tables below, and plpgsql resolves the output variable first without this.
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  r jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 30));
  v_exclude uuid[] := COALESCE(p_exclude, '{}'::uuid[]);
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

-- Same posture as every other Shorts RPC: no anon, and an explicit revoke of the bare
-- PUBLIC grant Postgres auto-adds to a new function (see 20260827104942's postmortem).
REVOKE ALL ON FUNCTION public.shorts_viral_feed(integer, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_viral_feed(integer, uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
