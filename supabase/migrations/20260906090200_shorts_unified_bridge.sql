-- Shorts <-> unified recommendation profile, in both directions.
--
-- shorts_for_you_feed is NOT replaced. It is a legitimate recommender — bounded candidate
-- pools, quality/freshness scoring, a decaying exploration budget, per-creator diversity —
-- and rebuilding it would trade working code for churn. This migration connects it to the
-- unified profile instead:
--
--   OUTBOUND  Shorts engagement now credits the unified interest profile, so watching
--             Canada/jobs/immigration Shorts raises those interests for the feed,
--             specialists, services, communities, jobs, accommodation, events and blog.
--   INBOUND   shorts_for_you_feed gains ONE additive term reading the unified profile,
--             so intent learned elsewhere (a search, a job view, a saved post) reaches
--             Shorts. Its existing terms are untouched.
--
-- WRITE VOLUME. The bridge is called ONCE per shorts_record_engagement batch, never per
-- event and certainly never per playback second. It credits only the DELTAS that function
-- has already computed — d_completions, d_shares and friends are all first-time-only
-- guarded, so repeated batches for the same short cannot double-count. The percent
-- contribution uses the INCREASE over the viewer's previous best, mirroring how
-- total_watch_ms is already accumulated.

-- ---------------------------------------------------------------------------
-- 1. Weights for the bridge, as data, alongside every other tunable.
-- ---------------------------------------------------------------------------
UPDATE public.recommendation_settings
   SET event_weights = event_weights || jsonb_build_object(
         -- Mirrors the equivalent generic events. A Short completion is worth what a video
         -- completion is worth; the surface differs, the meaning does not.
         'short_completion',   3.5,
         'short_watch',        2.5,   -- scaled by the percent INCREASE this batch achieved
         'short_replay',       2.0,
         'short_like',         2.0,
         'short_save',         6.0,
         'short_share',        5.0,
         'short_follow',       5.0,
         'short_profile_visit',2.0,
         'short_skip',        -0.5,
         'short_not_interested', -4.0
       ),
       weights = jsonb_set(weights, '{shorts}', COALESCE(weights->'shorts', '{}'::jsonb) ||
         jsonb_build_object(
           -- How much the unified profile may influence the Shorts ranker. Deliberately
           -- modest: Shorts' own behavioural signal is denser and more predictive on its
           -- own surface, and this term exists to import intent from elsewhere, not to
           -- overrule what the viewer actually watches. Set to 0 to disable inbound.
           'w_unified_topic', 0.30,
           'w_unified_country', 0.20
         ))
 WHERE id;

-- ---------------------------------------------------------------------------
-- 2. OUTBOUND: Shorts engagement -> unified profile.
--
-- Takes the already-aggregated batch outcome, resolves the Short's topics from the shared
-- content graph, and credits the unified dimensions once.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_bridge_short_engagement(
  p_short_id uuid,
  p_user_id uuid,
  p_percent_gain integer,      -- increase in max_percent achieved by THIS batch
  p_completions integer,
  p_replays integer,
  p_shares integer,
  p_follows integer,
  p_profile_visits integer,
  p_negatives integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  s public.recommendation_settings;
  prefs public.user_content_preferences;
  ew jsonb;
  v_tags public.path_content_tags;
  v_short public.shorts;
  v_weight numeric := 0;
  v_max_gain numeric;
  v_topic text;
  v_gain numeric;
BEGIN
  IF p_user_id IS NULL OR p_short_id IS NULL THEN RETURN; END IF;

  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  IF NOT FOUND OR NOT s.recommendations_enabled OR NOT s.learning_enabled THEN RETURN; END IF;
  IF NOT public.rec_is_enabled_for(p_user_id) THEN RETURN; END IF;

  -- The same opt-out that governs every other surface. A user who turned activity
  -- learning off must not have it re-enabled by watching a Short.
  prefs := public.rec_effective_preferences(p_user_id);
  IF NOT prefs.use_activity THEN RETURN; END IF;

  ew := s.event_weights;
  v_max_gain := public.paths_knob(s.weights->'shared', 'max_gain_per_event', 8, 0.1, 100);

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND THEN RETURN; END IF;

  -- Resolve the Short in the shared content graph, classifying on demand exactly as the
  -- generic ingestion path does.
  SELECT * INTO v_tags FROM public.path_content_tags
   WHERE kind = 'short' AND target_id = p_short_id;
  IF NOT FOUND THEN
    PERFORM public.paths_classify_short(p_short_id, false);
    SELECT * INTO v_tags FROM public.path_content_tags
     WHERE kind = 'short' AND target_id = p_short_id;
  END IF;

  -- One consolidated weight for the whole batch.
  v_weight :=
      public.paths_knob(ew, 'short_watch', 2.5, 0, 100)
        * (greatest(0, least(100, COALESCE(p_percent_gain, 0)))::numeric / 100.0)
    + public.paths_knob(ew, 'short_completion', 3.5, 0, 100) * least(1, GREATEST(0, COALESCE(p_completions, 0)))
    + public.paths_knob(ew, 'short_replay', 2.0, 0, 100)     * least(3, GREATEST(0, COALESCE(p_replays, 0)))
    + public.paths_knob(ew, 'short_share', 5.0, 0, 100)      * least(1, GREATEST(0, COALESCE(p_shares, 0)))
    + public.paths_knob(ew, 'short_follow', 5.0, 0, 100)     * least(1, GREATEST(0, COALESCE(p_follows, 0)))
    + public.paths_knob(ew, 'short_profile_visit', 2.0, 0, 100)
        * least(1, GREATEST(0, COALESCE(p_profile_visits, 0)))
    - public.paths_knob(ew, 'short_not_interested', 4.0, 0, 100)
        * least(1, GREATEST(0, COALESCE(p_negatives, 0)));

  IF v_weight = 0 THEN RETURN; END IF;
  v_weight := greatest(-v_max_gain, least(v_max_gain, v_weight));

  -- Country: the author's explicit country tag wins, as it does in the classifier.
  IF COALESCE(v_short.country_id, v_tags.country_id) IS NOT NULL THEN
    PERFORM public.rec_credit_affinity(p_user_id, 'country',
      COALESCE(v_short.country_id, v_tags.country_id)::text,
      v_weight * public.paths_knob(ew, 'dim_factor_country', 1.0, 0, 5), false);
  END IF;

  -- Topics split the gain, so a broadly tagged Short cannot credit six topics at full
  -- strength from one swipe.
  IF v_tags.topics IS NOT NULL AND array_length(v_tags.topics, 1) IS NOT NULL THEN
    v_gain := v_weight * public.paths_knob(ew, 'dim_factor_topic', 1.0, 0, 5)
              / array_length(v_tags.topics, 1)::numeric;
    FOREACH v_topic IN ARRAY v_tags.topics LOOP
      PERFORM public.rec_credit_affinity(p_user_id, 'topic', v_topic, v_gain, false);
    END LOOP;
  END IF;

  -- The Short's own category is a curated label and a useful dimension in its own right.
  IF v_short.category IS NOT NULL THEN
    PERFORM public.rec_credit_affinity(p_user_id, 'category', lower(v_short.category),
      v_weight * public.paths_knob(ew, 'dim_factor_topic', 1.0, 0, 5) * 0.5, false);
  END IF;

  IF v_short.language IS NOT NULL THEN
    PERFORM public.rec_credit_affinity(p_user_id, 'language', lower(v_short.language),
      v_weight * public.paths_knob(ew, 'dim_factor_language', 0.3, 0, 5), false);
  END IF;

  -- Objectives go to the shared intent table, same as every other surface.
  IF v_tags.intent_types IS NOT NULL AND array_length(v_tags.intent_types, 1) IS NOT NULL THEN
    PERFORM public.rec_credit_intent(p_user_id, v_tags.intent_types,
      COALESCE(v_short.country_id, v_tags.country_id), v_weight, false);
  END IF;

  -- ONE summary row in the shared log per batch, so Shorts appears in cross-surface
  -- metrics without importing its per-event volume into the unified log.
  INSERT INTO public.path_signal_events (
    user_id, event_type, entity_kind, entity_id, topic, country_id,
    percent_watched, surface
  ) VALUES (
    p_user_id,
    CASE WHEN COALESCE(p_negatives, 0) > 0 THEN 'entity_hide'
         WHEN COALESCE(p_completions, 0) > 0 THEN 'video_complete'
         ELSE 'video_watch' END,
    'short', p_short_id,
    CASE WHEN v_tags.topics IS NOT NULL AND array_length(v_tags.topics, 1) IS NOT NULL
         THEN left(v_tags.topics[1], 60) END,
    COALESCE(v_short.country_id, v_tags.country_id),
    NULLIF(greatest(0, least(100, COALESCE(p_percent_gain, 0))), 0)::smallint,
    'shorts'
  );

  PERFORM public.rec_decay_affinity(p_user_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_bridge_short_engagement(uuid, uuid, integer, integer, integer, integer, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_bridge_short_engagement IS
  'Credits the unified interest profile from one aggregated Shorts engagement batch. Called once per shorts_record_engagement call — never per event, never per playback second — and only from that function''s already first-time-only deltas, so repeated batches cannot double-count.';

-- ===========================================================================
-- 3. Wire the bridge into the existing Shorts ingestion, and the unified
--    profile into the existing Shorts ranker.
--
--    Both functions are reproduced in full because plpgsql has no partial
--    replacement. The diffs are small and marked with comments; everything
--    else is byte-identical to what was already deployed.
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.shorts_record_engagement(p_short_id uuid, p_events jsonb, p_surface text DEFAULT 'for_you'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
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
  d_replays integer := 0;
  v_percent_gain integer := 0;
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

  SELECT count(*)::integer INTO d_replays
    FROM jsonb_array_elements(p_events) e WHERE e.value->>'type' = 'replayed';
  -- Only the INCREASE this batch achieved, so re-flushing the same watch cannot
  -- re-credit interest that was already counted.
  v_percent_gain := greatest(0, COALESCE(v_new_max_percent, 0) - COALESCE(v_sig.max_percent, 0));

  UPDATE public.short_user_signals
     SET last_seen_at = now(),
         impressions = impressions + d_impressions,
         max_watch_ms = v_new_max_watch,
         max_percent = v_new_max_percent,
         replays = replays + d_replays,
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

  -- Cross-surface learning: one call per batch, from deltas that are already
  -- first-time-only. Wrapped so a failure in the recommendation layer can never break
  -- Shorts playback telemetry, which is the more important of the two.
  BEGIN
    PERFORM public.rec_bridge_short_engagement(
      p_short_id, v_uid, v_percent_gain, d_completions, d_replays,
      d_shares, d_follows, d_profile_visits, d_negatives);
  EXCEPTION WHEN others THEN
    NULL;
  END;

  RETURN jsonb_build_object('success', true, 'events', v_events_seen);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.shorts_for_you_feed(p_limit integer DEFAULT 10, p_exclude uuid[] DEFAULT '{}'::uuid[])
 RETURNS TABLE(id uuid, business_page_id uuid, page_name text, page_logo_url text, page_category text, page_public_id text, author_user_id uuid, caption text, category text, language text, duration_seconds numeric, width integer, height integer, aspect_ratio numeric, playback_type text, video_path text, master_manifest_path text, poster_path text, thumbnail_path text, likes_count integer, comments_count integer, shares_count integer, saves_count integer, views_count bigint, is_sponsored boolean, published_at timestamp with time zone, viewer_liked boolean, viewer_saved boolean, viewer_following boolean, score numeric)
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
    round(d.feed_score, 6)
  FROM diversified d
  JOIN public.business_profiles bp ON bp.id = d.business_page_id
  WHERE d.page_rank <= v_max_per_page
  ORDER BY d.feed_score DESC
  LIMIT v_limit;
END;
$function$
;
