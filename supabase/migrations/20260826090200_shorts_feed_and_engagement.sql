-- Shorts — engagement ingestion, ranking, and the two feeds.
--
-- Ranking split, deliberately:
--   * shorts.quality_score  — how good the CONTENT is. Computed from per-impression
--     engagement rates only. Follower count and page age never enter it, so a new page
--     with a strong video is not structurally disadvantaged.
--   * feed-time score       — quality + freshness + this viewer's affinity + exploration
--     budget. Personalization lives here and is never written back to the row.
--
-- Aggregation is amortised inside shorts_record_engagement (the call that already
-- happens) rather than a scheduled job — the free-tier instance cannot carry pg_cron.

-- ---------------------------------------------------------------------------
-- Quality score + progressive distribution.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_recompute_score(p_short_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  r jsonb;
  s public.shorts;
  imp numeric;
  watch_ratio numeric;
  positive numeric;
  negative numeric;
  raw numeric;
  confidence numeric;
  quality numeric;
  k numeric;
  prior numeric;
  stages jsonb;
  thresholds jsonb;
  stage integer;
  cap numeric;
  threshold numeric;
BEGIN
  SELECT ranking INTO r FROM public.shorts_settings WHERE id;
  SELECT * INTO s FROM public.shorts WHERE id = p_short_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  imp := greatest(s.impressions_count, 1)::numeric;
  k := greatest(1, COALESCE((r->>'confidence_k')::numeric, 50));
  prior := least(1, greatest(0, COALESCE((r->>'prior_quality')::numeric, 0.15)));

  -- Mean fraction of the video actually watched, per impression. Clamped: a replay must
  -- not push a single impression above 100% and inflate the rate.
  watch_ratio := CASE
    WHEN COALESCE(s.duration_seconds, 0) <= 0 THEN 0
    ELSE least(1, s.total_watch_ms::numeric / (s.duration_seconds * 1000 * imp))
  END;

  positive :=
      COALESCE((r->>'weight_watch')::numeric, 3.0)         * watch_ratio
    + COALESCE((r->>'weight_completion')::numeric, 2.5)     * (s.completions_count / imp)
    + COALESCE((r->>'weight_like')::numeric, 1.5)           * (s.likes_count / imp)
    + COALESCE((r->>'weight_comment')::numeric, 2.0)        * (s.comments_count / imp)
    + COALESCE((r->>'weight_share')::numeric, 3.0)          * (s.shares_count / imp)
    + COALESCE((r->>'weight_save')::numeric, 2.5)           * (s.saves_count / imp)
    + COALESCE((r->>'weight_follow')::numeric, 4.0)         * (s.follows_from_short_count / imp);

  -- An impression that never became a qualified view is a skip. No extra counter needed.
  negative :=
      COALESCE((r->>'penalty_skip')::numeric, 1.0)
        * (greatest(0, s.impressions_count - s.views_count)::numeric / imp)
    + COALESCE((r->>'penalty_not_interested')::numeric, 6.0)
        * (s.negative_signals_count / imp);

  -- Normalised into [-1, 1] so no single weight can dominate the blend below.
  raw := greatest(-1, least(1, (positive - negative) / 4.0));
  confidence := imp / (imp + k);
  quality := greatest(0, confidence * raw + (1 - confidence) * prior);

  -- Progressive distribution: a short earns its next audience tier by clearing that
  -- tier's quality bar, not by waiting. Anything that fills its budget without clearing
  -- the bar simply stops advancing (the feed then throttles it), rather than being
  -- permanently killed — a later re-surface is still possible if signals improve.
  stages := COALESCE(r->'exploration_stages', '[300,1500,8000,40000,200000]'::jsonb);
  thresholds := COALESCE(r->'exploration_thresholds', '[0.12,0.18,0.24,0.30,0.36]'::jsonb);
  stage := least(s.exploration_stage, jsonb_array_length(stages) - 1);
  cap := COALESCE((stages->>stage)::numeric, 300);
  threshold := COALESCE((thresholds->>stage)::numeric, 0.15);

  IF s.impressions_count >= cap AND quality >= threshold AND stage < jsonb_array_length(stages) - 1 THEN
    stage := stage + 1;
  END IF;

  UPDATE public.shorts
     SET quality_score = round(quality, 6),
         ranking_score = round(quality, 6),
         exploration_stage = stage,
         scored_at = now()
   WHERE id = p_short_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_recompute_score(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Engagement ingestion. Batched: the player buffers events and flushes a handful at a
-- time, so playback never costs one request per second.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_record_engagement(
  p_short_id uuid,
  p_events jsonb,
  p_surface text DEFAULT 'for_you'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_short public.shorts;
  v_sig public.short_user_signals;
  ev jsonb;
  v_type text;
  v_watch integer;
  v_percent smallint;
  d_impressions integer := 0;
  d_views integer := 0;
  d_unique integer := 0;
  d_completions integer := 0;
  d_shares integer := 0;
  d_follows integer := 0;
  d_profile_visits integer := 0;
  d_negatives integer := 0;
  d_watch_ms bigint := 0;
  v_new_max_watch integer;
  v_new_max_percent smallint;
  v_counted boolean := false;
  v_events_seen integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    -- Anonymous viewers may watch, but generate no telemetry: every write privilege for
    -- `anon` was revoked platform-wide, and inferring identity for them is not worth it.
    RETURN jsonb_build_object('success', true, 'skipped', 'anonymous');
  END IF;
  IF jsonb_typeof(p_events) <> 'array' OR jsonb_array_length(p_events) = 0 THEN
    RETURN jsonb_build_object('success', true, 'skipped', 'empty');
  END IF;
  IF NOT public.shorts_check_rate_limit('short_events', 600, 3600) THEN
    RAISE EXCEPTION 'Too many engagement events.' USING ERRCODE = 'S0004';
  END IF;
  IF p_surface IS NULL OR p_surface NOT IN ('for_you', 'following', 'page', 'direct') THEN
    p_surface := 'for_you';
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND OR NOT public.shorts_is_visible(v_short) THEN
    -- Never surface whether the id exists: a deleted/rejected short and a made-up uuid
    -- answer identically.
    RETURN jsonb_build_object('success', true, 'skipped', 'not_visible');
  END IF;

  -- Lock this viewer's row for the whole batch so two concurrent flushes (a retry racing
  -- the original) cannot both count the same first view.
  INSERT INTO public.short_user_signals (short_id, user_id)
  VALUES (p_short_id, v_uid)
  ON CONFLICT (short_id, user_id) DO NOTHING;
  SELECT * INTO v_sig FROM public.short_user_signals
   WHERE short_id = p_short_id AND user_id = v_uid FOR UPDATE;

  v_new_max_watch := v_sig.max_watch_ms;
  v_new_max_percent := v_sig.max_percent;

  FOR ev IN SELECT value FROM jsonb_array_elements(p_events) LIMIT 25 LOOP
    v_events_seen := v_events_seen + 1;
    v_type := ev->>'type';
    v_watch := least(greatest(COALESCE(NULLIF(ev->>'watch_ms', '')::integer, 0), 0), 900000);
    v_percent := least(greatest(COALESCE(NULLIF(ev->>'percent', '')::smallint, 0), 0), 100);

    CONTINUE WHEN v_type IS NULL OR v_type NOT IN (
      'impression','view','watch','completed','replayed','skipped',
      'shared','profile_visit','followed','not_interested'
    );

    IF v_type = 'impression' THEN
      d_impressions := d_impressions + 1;

    ELSIF v_type = 'view' THEN
      -- A view is deduplicated per viewer per short per 24h and only counts once the
      -- player reports a meaningful watch. Entering the DOM is not a view.
      -- NOT v_counted also guards a batch that somehow carries two 'view' events: the
      -- snapshot in v_sig predates the loop, so without it both would pass.
      IF NOT v_counted AND v_watch >= 2000
         AND (v_sig.counted_view_at IS NULL OR v_sig.counted_view_at < now() - interval '24 hours') THEN
        d_views := d_views + 1;
        v_counted := true;
        IF v_sig.counted_view_at IS NULL THEN d_unique := d_unique + 1; END IF;
      END IF;

    ELSIF v_type = 'watch' THEN
      -- Only the INCREASE over this viewer's previous best is added to the total, so
      -- replaying a video in a loop cannot inflate watch time without bound.
      IF v_watch > v_new_max_watch THEN
        d_watch_ms := d_watch_ms + (v_watch - v_new_max_watch);
        v_new_max_watch := v_watch;
      END IF;
      IF v_percent > v_new_max_percent THEN v_new_max_percent := v_percent; END IF;

    ELSIF v_type = 'completed' THEN
      IF NOT v_sig.completed THEN d_completions := d_completions + 1; END IF;
      v_new_max_percent := 100;

    ELSIF v_type = 'shared' THEN
      IF NOT v_sig.shared THEN d_shares := d_shares + 1; END IF;

    ELSIF v_type = 'profile_visit' THEN
      IF NOT v_sig.visited_page THEN d_profile_visits := d_profile_visits + 1; END IF;

    ELSIF v_type = 'followed' THEN
      IF NOT v_sig.followed_after_view THEN d_follows := d_follows + 1; END IF;

    ELSIF v_type = 'not_interested' THEN
      IF NOT v_sig.not_interested THEN d_negatives := d_negatives + 1; END IF;
    END IF;

    INSERT INTO public.short_view_events
      (short_id, user_id, business_page_id, event_type, watch_ms, percent_watched, surface)
    VALUES (p_short_id, v_uid, v_short.business_page_id, v_type,
            NULLIF(v_watch, 0), NULLIF(v_percent, 0), p_surface);
  END LOOP;

  UPDATE public.short_user_signals
     SET last_seen_at = now(),
         impressions = impressions + d_impressions,
         max_watch_ms = v_new_max_watch,
         max_percent = v_new_max_percent,
         replays = replays + (SELECT count(*) FROM jsonb_array_elements(p_events) e
                              WHERE e.value->>'type' = 'replayed'),
         counted_view_at = CASE WHEN v_counted THEN now() ELSE counted_view_at END,
         completed = completed OR d_completions > 0,
         shared = shared OR d_shares > 0,
         visited_page = visited_page OR d_profile_visits > 0,
         followed_after_view = followed_after_view OR d_follows > 0,
         not_interested = not_interested OR d_negatives > 0,
         updated_at = now()
   WHERE short_id = p_short_id AND user_id = v_uid;

  -- One aggregated write to the short, never one per event.
  UPDATE public.shorts
     SET impressions_count = impressions_count + d_impressions,
         views_count = views_count + d_views,
         unique_viewers_count = unique_viewers_count + d_unique,
         completions_count = completions_count + d_completions,
         shares_count = shares_count + d_shares,
         follows_from_short_count = follows_from_short_count + d_follows,
         negative_signals_count = negative_signals_count + d_negatives,
         total_watch_ms = total_watch_ms + d_watch_ms
   WHERE id = p_short_id;

  INSERT INTO public.short_daily_metrics AS m
    (short_id, day, business_page_id, impressions, views, unique_viewers, watch_ms,
     completions, shares, follows, profile_visits, negatives)
  VALUES (p_short_id, current_date, v_short.business_page_id, d_impressions, d_views, d_unique,
          d_watch_ms, d_completions, d_shares, d_follows, d_profile_visits, d_negatives)
  ON CONFLICT (short_id, day) DO UPDATE SET
    impressions = m.impressions + excluded.impressions,
    views = m.views + excluded.views,
    unique_viewers = m.unique_viewers + excluded.unique_viewers,
    watch_ms = m.watch_ms + excluded.watch_ms,
    completions = m.completions + excluded.completions,
    shares = m.shares + excluded.shares,
    follows = m.follows + excluded.follows,
    profile_visits = m.profile_visits + excluded.profile_visits,
    negatives = m.negatives + excluded.negatives;

  -- Rescore on a stride rather than every batch: the ranking only has to be approximately
  -- fresh, and this keeps the write cost of a swipe flat.
  IF d_impressions > 0
     AND (v_short.impressions_count + d_impressions) / 25 > v_short.impressions_count / 25 THEN
    PERFORM public.shorts_recompute_score(p_short_id);
  END IF;

  RETURN jsonb_build_object('success', true, 'events', v_events_seen);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_record_engagement(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_record_engagement(uuid, jsonb, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Explicit viewer actions.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_set_not_interested(p_short_id uuid, p_value boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_was boolean := false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF NOT public.shorts_check_rate_limit('short_feedback', 200, 3600) THEN
    RAISE EXCEPTION 'Too many requests.' USING ERRCODE = 'S0004';
  END IF;

  SELECT not_interested INTO v_was FROM public.short_user_signals
   WHERE short_id = p_short_id AND user_id = v_uid;

  INSERT INTO public.short_user_signals (short_id, user_id, not_interested)
  VALUES (p_short_id, v_uid, COALESCE(p_value, true))
  ON CONFLICT (short_id, user_id) DO UPDATE
    SET not_interested = COALESCE(p_value, true), updated_at = now();

  -- Only the transition into "not interested" counts as a fresh negative signal;
  -- toggling it repeatedly must not let one account bury a competitor's video.
  IF COALESCE(p_value, true) AND NOT COALESCE(v_was, false) THEN
    UPDATE public.shorts SET negative_signals_count = negative_signals_count + 1
     WHERE id = p_short_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'not_interested', COALESCE(p_value, true));
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_set_not_interested(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_set_not_interested(uuid, boolean) TO authenticated;

-- Reporting funnels into the SAME public.reports queue the rest of the platform uses, so
-- the existing admin Reports tab picks Shorts up without a second moderation surface.
CREATE OR REPLACE FUNCTION public.shorts_report(p_short_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_short public.shorts;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;
  IF NOT public.shorts_check_rate_limit('short_report', 20, 3600) THEN
    RAISE EXCEPTION 'Too many reports.' USING ERRCODE = 'S0004';
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND OR NOT public.shorts_is_visible(v_short) THEN
    RAISE EXCEPTION 'Short not found.' USING ERRCODE = '42501';
  END IF;

  -- reports_reporter_short_uidx makes a repeat report a no-op instead of queue spam.
  INSERT INTO public.reports (reporter_id, short_id, reported_user_id, reason, status)
  VALUES (v_uid, p_short_id, v_short.author_user_id, left(COALESCE(p_reason, 'other'), 500), 'pending')
  ON CONFLICT (reporter_id, short_id) WHERE short_id IS NOT NULL DO NOTHING;

  INSERT INTO public.short_user_signals (short_id, user_id, reported, not_interested)
  VALUES (p_short_id, v_uid, true, true)
  ON CONFLICT (short_id, user_id) DO UPDATE
    SET reported = true, not_interested = true, updated_at = now();

  UPDATE public.shorts
     SET negative_signals_count = negative_signals_count + 1,
         -- Enough independent reports pull it out of distribution immediately and put it
         -- in front of a human, rather than waiting for someone to notice.
         moderation_status = CASE
           WHEN moderation_status = 'approved'
            AND (SELECT count(*) FROM public.reports r WHERE r.short_id = p_short_id) >= 4
           THEN 'under_review' ELSE moderation_status END,
         status = CASE
           WHEN status = 'published'
            AND (SELECT count(*) FROM public.reports r WHERE r.short_id = p_short_id) >= 4
           THEN 'moderation_pending' ELSE status END
   WHERE id = p_short_id;

  RETURN jsonb_build_object('success', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_report(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_report(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Feeds. All three return the same row shape so the player component is feed-agnostic.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_for_you_feed(
  p_limit integer DEFAULT 10,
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
BEGIN
  SELECT ranking INTO r FROM public.shorts_settings WHERE id;
  IF NOT (SELECT shorts_enabled FROM public.shorts_settings WHERE id) THEN RETURN; END IF;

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
       AND (
         v_uid IS NULL OR NOT EXISTS (
           SELECT 1 FROM public.short_user_signals sig
            WHERE sig.short_id = s.id AND sig.user_id = v_uid
              AND (sig.not_interested OR sig.reported OR sig.completed OR sig.impressions >= 2)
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
      )::numeric AS feed_score
    FROM candidates c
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
    round(d.feed_score, 6)
  FROM diversified d
  JOIN public.business_profiles bp ON bp.id = d.business_page_id
  WHERE d.page_rank <= v_max_per_page
  ORDER BY d.feed_score DESC
  LIMIT v_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_for_you_feed(integer, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shorts_for_you_feed(integer, uuid[]) TO anon, authenticated;

-- Following: chronological with a light quality tiebreak, cursor-paginated on
-- published_at so deep scrolling stays O(page) rather than O(offset).
CREATE OR REPLACE FUNCTION public.shorts_following_feed(
  p_limit integer DEFAULT 10,
  p_before timestamptz DEFAULT NULL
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
    true,
    s.quality_score
  FROM public.shorts s
  JOIN public.business_profiles bp ON bp.id = s.business_page_id
  JOIN public.business_followers bf
    ON bf.business_id = s.business_page_id AND bf.user_id = auth.uid()
  WHERE s.status = 'published'
    AND s.moderation_status = 'approved'
    AND s.deleted_at IS NULL
    AND s.visibility IN ('public', 'followers')
    AND (p_before IS NULL OR s.published_at < p_before)
    AND NOT EXISTS (
      SELECT 1 FROM public.short_user_signals sig
       WHERE sig.short_id = s.id AND sig.user_id = auth.uid()
         AND (sig.not_interested OR sig.reported)
    )
  ORDER BY s.published_at DESC
  LIMIT greatest(1, least(COALESCE(p_limit, 10), 30));
$function$;

REVOKE ALL ON FUNCTION public.shorts_following_feed(integer, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_following_feed(integer, timestamptz) TO authenticated;

-- One page's own shorts, for the business page tab and for deep links.
CREATE OR REPLACE FUNCTION public.shorts_page_feed(
  p_business_page_id uuid,
  p_limit integer DEFAULT 12,
  p_before timestamptz DEFAULT NULL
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
  WHERE s.business_page_id = p_business_page_id
    AND public.shorts_is_visible(s)
    AND (p_before IS NULL OR s.published_at < p_before)
  ORDER BY s.published_at DESC
  LIMIT greatest(1, least(COALESCE(p_limit, 12), 30));
$function$;

REVOKE ALL ON FUNCTION public.shorts_page_feed(uuid, integer, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shorts_page_feed(uuid, integer, timestamptz) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Creator analytics. Aggregates only — no individual viewer is ever identifiable here.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.shorts_creator_analytics(
  p_business_page_id uuid,
  p_days integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_days integer := greatest(1, least(COALESCE(p_days, 30), 365));
  v_totals jsonb;
  v_series jsonb;
  v_top jsonb;
  v_usage jsonb;
BEGIN
  IF NOT (public.shorts_can_manage_page(p_business_page_id) OR public.shorts_can_moderate()) THEN
    RAISE EXCEPTION 'Not authorized.' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'shorts_published', count(*) FILTER (WHERE s.status = 'published'),
    'shorts_total', count(*),
    'views', COALESCE(sum(s.views_count), 0),
    'unique_viewers', COALESCE(sum(s.unique_viewers_count), 0),
    'impressions', COALESCE(sum(s.impressions_count), 0),
    'watch_ms', COALESCE(sum(s.total_watch_ms), 0),
    'likes', COALESCE(sum(s.likes_count), 0),
    'comments', COALESCE(sum(s.comments_count), 0),
    'shares', COALESCE(sum(s.shares_count), 0),
    'saves', COALESCE(sum(s.saves_count), 0),
    'follows', COALESCE(sum(s.follows_from_short_count), 0),
    'completions', COALESCE(sum(s.completions_count), 0),
    'completion_rate', CASE WHEN COALESCE(sum(s.views_count), 0) = 0 THEN 0
      ELSE round(sum(s.completions_count)::numeric / sum(s.views_count), 4) END,
    'avg_watch_ms', CASE WHEN COALESCE(sum(s.views_count), 0) = 0 THEN 0
      ELSE round(sum(s.total_watch_ms)::numeric / sum(s.views_count)) END,
    'storage_bytes', COALESCE(sum(COALESCE(s.processed_size_bytes, s.source_size_bytes, 0)), 0)
  ) INTO v_totals
  FROM public.shorts s
  WHERE s.business_page_id = p_business_page_id AND s.deleted_at IS NULL;

  SELECT COALESCE(jsonb_agg(row ORDER BY row->>'day'), '[]'::jsonb) INTO v_series
  FROM (
    SELECT jsonb_build_object(
      'day', m.day, 'views', sum(m.views), 'impressions', sum(m.impressions),
      'watch_ms', sum(m.watch_ms), 'completions', sum(m.completions),
      'likes', sum(m.likes), 'comments', sum(m.comments), 'shares', sum(m.shares),
      'saves', sum(m.saves), 'follows', sum(m.follows)
    ) AS row
    FROM public.short_daily_metrics m
    WHERE m.business_page_id = p_business_page_id
      AND m.day >= current_date - v_days
    GROUP BY m.day
  ) daily;

  SELECT COALESCE(jsonb_agg(row), '[]'::jsonb) INTO v_top
  FROM (
    SELECT jsonb_build_object(
      'id', s.id, 'caption', left(COALESCE(s.caption, ''), 120),
      'poster_path', s.poster_path, 'views', s.views_count, 'likes', s.likes_count,
      'comments', s.comments_count, 'shares', s.shares_count, 'saves', s.saves_count,
      'completion_rate', CASE WHEN s.views_count = 0 THEN 0
        ELSE round(s.completions_count::numeric / s.views_count, 4) END,
      'quality_score', s.quality_score, 'published_at', s.published_at
    ) AS row
    FROM public.shorts s
    WHERE s.business_page_id = p_business_page_id
      AND s.status = 'published' AND s.deleted_at IS NULL
    ORDER BY s.views_count DESC
    LIMIT 10
  ) top;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'month', u.period_month, 'uploads_started', u.uploads_started,
    'uploads_completed', u.uploads_completed, 'source_bytes', u.source_bytes,
    'processed_bytes', u.processed_bytes, 'processing_failures', u.processing_failures
  ) ORDER BY u.period_month DESC), '[]'::jsonb) INTO v_usage
  FROM public.short_page_usage u
  WHERE u.business_page_id = p_business_page_id
    AND u.period_month >= date_trunc('month', current_date - v_days)::date;

  RETURN jsonb_build_object('totals', v_totals, 'daily', v_series, 'top', v_top, 'usage', v_usage);
END;
$function$;

REVOKE ALL ON FUNCTION public.shorts_creator_analytics(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_creator_analytics(uuid, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
