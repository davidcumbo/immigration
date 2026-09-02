-- Paths — RPCs: classification, signal ingestion, intent scoring, related videos.
--
-- Every function here is SECURITY DEFINER with a pinned search_path and re-checks
-- authorization in its own body. No function trusts a caller-supplied user id: identity
-- always comes from auth.uid(), which is what makes it impossible to write into, or read
-- out of, another user's intent profile (§20).
--
-- Nothing here is scheduled. Decay and rescoring are amortised inside the ingestion call
-- that already happens, because the free-tier instance cannot carry pg_cron.

-- ---------------------------------------------------------------------------
-- Helpers (internal — never granted to a client role).
-- ---------------------------------------------------------------------------

-- Lowercase, accent-stripped text for keyword matching, so "Diária"/"diaria" match.
-- unaccent() is not installed on this project; NFD normalisation is not available in
-- plain SQL either, so the mapping is explicit. Deliberately covers only the Latin-1
-- range the platform's four languages (pt/en/fr/es) actually use.
CREATE OR REPLACE FUNCTION public.paths_normalize_text(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT lower(translate(
    COALESCE(p_text, ''),
    'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÇçÑñÝÿý',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnYyy'
  ));
$function$;

REVOKE ALL ON FUNCTION public.paths_normalize_text(text) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.paths_normalize_text(text) IS
  'Accent-stripped lowercase text for deterministic keyword matching. Mirrored in TypeScript by src/lib/paths/contentTaxonomy.ts.';

-- Escapes a keyword for safe use inside a regular expression. Keywords are admin-authored
-- rather than user-supplied, but they are still DATA flowing into a pattern, so they are
-- escaped rather than trusted (§20 — treat all Path inputs as untrusted).
CREATE OR REPLACE FUNCTION public.paths_regex_quote(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT regexp_replace(COALESCE(p_text, ''), '([\.\^\$\*\+\?\(\)\[\]\{\}\|\\\-])', '\\\1', 'g');
$function$;

REVOKE ALL ON FUNCTION public.paths_regex_quote(text) FROM PUBLIC, anon, authenticated;

-- Reads one numeric knob out of a settings jsonb payload, clamped to a sane range.
-- Every consumer clamps: a bad admin edit must degrade the ranking, never break the page.
CREATE OR REPLACE FUNCTION public.paths_knob(
  p_config jsonb, p_key text, p_default numeric, p_min numeric, p_max numeric
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT greatest(p_min, least(p_max,
    COALESCE(NULLIF(p_config->>p_key, '')::numeric, p_default)
  ));
$function$;

REVOKE ALL ON FUNCTION public.paths_knob(jsonb, text, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Rollout gate (§28). Staged: internal/staff -> percentage -> everyone.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_is_enabled_for(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  s public.paths_settings;
BEGIN
  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.paths_enabled OR p_user_id IS NULL THEN
    RETURN false;
  END IF;

  IF s.staff_always_enabled AND public.is_admin() THEN
    RETURN true;
  END IF;

  IF s.rollout_percent >= 100 THEN RETURN true; END IF;
  IF s.rollout_percent <= 0 THEN RETURN false; END IF;

  -- Stable per-user bucket: the same user is always on the same side of the line, so a
  -- rollout does not flicker between page loads. hashtextextended is signed, hence abs().
  RETURN (abs(hashtextextended(p_user_id::text, 42)) % 100) < s.rollout_percent;
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_is_enabled_for(uuid) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.paths_is_enabled_for(uuid) IS
  'Staged rollout gate. Stable per-user bucketing so a user does not flip in and out of the experiment between page loads.';

-- Viewer-facing configuration. Returns only resolved flags — never the scoring weights,
-- which would publish exactly how to game the ranking.
CREATE OR REPLACE FUNCTION public.paths_get_config()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  v_enabled boolean;
BEGIN
  IF v_uid IS NULL THEN
    -- Guests get a well-formed "everything off" answer rather than an error, so the
    -- video page never has to special-case a failure here.
    RETURN jsonb_build_object(
      'paths_enabled', false, 'related_videos_enabled', false,
      'path_suggestions_enabled', false, 'max_events_per_batch', 20
    );
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'paths_enabled', false, 'related_videos_enabled', false,
      'path_suggestions_enabled', false, 'max_events_per_batch', 20
    );
  END IF;

  v_enabled := public.paths_is_enabled_for(v_uid);

  RETURN jsonb_build_object(
    'paths_enabled', v_enabled,
    -- Both sub-features are ANDed with the master gate, so one flag turns everything off.
    'related_videos_enabled', v_enabled AND s.related_videos_enabled,
    'path_suggestions_enabled', v_enabled AND s.path_suggestions_enabled,
    'max_events_per_batch', s.max_events_per_batch
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_get_config() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_get_config() TO authenticated;

-- ---------------------------------------------------------------------------
-- CONTENT GRAPH — classify one post. Idempotent, cached, no LLM (§16).
--
-- Classification runs once per post and is reused forever after; it re-runs only when
-- classifier_version moves. Callers treat a missing row as "not classified yet" and
-- degrade to an unclassified candidate rather than blocking a page render.
-- ---------------------------------------------------------------------------
-- SUPERSEDED by 20260903... no — by 20260902140000_paths_classifier_origin_vs_destination,
-- which replaces this function with a version-2 classifier that distinguishes destination
-- from origin. A chronological replay applies that one after this one and ends up correct.
--
-- BUT: re-running THIS file by hand after the fact silently reverts the classifier to v1,
-- because both use CREATE OR REPLACE on the same name. That happened once and was caught
-- by the CLASSIFIER group in supabase/tests/paths_authorization.mjs. If you re-apply this
-- migration manually, re-apply 20260902140000 straight afterwards.
CREATE OR REPLACE FUNCTION public.paths_classify_post(p_post_id uuid, p_force boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_classifier_version constant smallint := 1;
  v_post public.posts;
  v_text text;
  v_topics text[] := '{}';
  v_intents text[] := '{}';
  v_country uuid;
  v_city text;
  v_industry text;
  v_stage text;
  v_strength numeric := 0;
  k record;
BEGIN
  IF p_post_id IS NULL THEN RETURN; END IF;

  IF NOT p_force AND EXISTS (
    SELECT 1 FROM public.path_content_tags
    WHERE post_id = p_post_id AND classifier_version >= v_classifier_version
  ) THEN
    RETURN;  -- Already classified by this version or newer. Never reclassify (§16).
  END IF;

  SELECT * INTO v_post FROM public.posts WHERE id = p_post_id;
  IF NOT FOUND THEN RETURN; END IF;

  v_text := public.paths_normalize_text(
    COALESCE(v_post.title, '') || ' ' || COALESCE(v_post.content, '')
  );

  -- Highest-weight match wins each single-valued dimension; multi-valued dimensions
  -- accumulate. Ordering by weight makes the result deterministic rather than dependent
  -- on physical row order.
  FOR k IN
    SELECT * FROM public.path_keywords
    WHERE is_active
    ORDER BY weight DESC, keyword
  LOOP
    CONTINUE WHEN v_text !~ ('\m' || public.paths_regex_quote(public.paths_normalize_text(k.keyword)) || '\M');

    v_strength := v_strength + k.weight;

    IF k.topic IS NOT NULL AND NOT (k.topic = ANY (v_topics)) THEN
      v_topics := v_topics || k.topic;
    END IF;
    IF k.intent_type IS NOT NULL AND NOT (k.intent_type = ANY (v_intents)) THEN
      v_intents := v_intents || k.intent_type;
    END IF;
    v_country  := COALESCE(v_country, k.country_id);
    v_city     := COALESCE(v_city, k.city);
    v_industry := COALESCE(v_industry, k.industry);
    v_stage    := COALESCE(v_stage, k.immigration_stage);
  END LOOP;

  INSERT INTO public.path_content_tags AS t (
    post_id, topics, intent_types, country_id, city, industry, immigration_stage,
    match_strength, classifier_version, classified_at
  )
  VALUES (
    p_post_id, v_topics, v_intents, v_country, v_city, v_industry, v_stage,
    least(v_strength, 999.99), v_classifier_version, now()
  )
  ON CONFLICT (post_id) DO UPDATE SET
    topics = EXCLUDED.topics,
    intent_types = EXCLUDED.intent_types,
    country_id = EXCLUDED.country_id,
    city = EXCLUDED.city,
    industry = EXCLUDED.industry,
    immigration_stage = EXCLUDED.immigration_stage,
    match_strength = EXCLUDED.match_strength,
    classifier_version = EXCLUDED.classifier_version,
    classified_at = now();
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_classify_post(uuid, boolean) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.paths_classify_post(uuid, boolean) IS
  'Deterministic keyword classification of one video post. Idempotent and version-gated: classify once, persist, reuse.';

-- Classify a bounded batch of unclassified video posts. Called opportunistically from the
-- read path with a small budget, so the content graph fills in as videos are actually
-- viewed rather than needing a scheduled job the free tier cannot afford.
CREATE OR REPLACE FUNCTION public.paths_classify_pending(p_limit integer DEFAULT 10)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_id uuid;
  v_done integer := 0;
BEGIN
  FOR v_id IN
    SELECT p.id
    FROM public.posts p
    LEFT JOIN public.path_content_tags t ON t.post_id = p.id
    WHERE p.youtube_url IS NOT NULL
      AND p.status = 'approved'
      AND t.post_id IS NULL
    ORDER BY p.created_at DESC
    LIMIT greatest(0, least(COALESCE(p_limit, 10), 50))
  LOOP
    PERFORM public.paths_classify_post(v_id);
    v_done := v_done + 1;
  END LOOP;
  RETURN v_done;
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_classify_pending(integer) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- INTENT — decay + confidence. Internal; called from the ingestion RPC.
--
-- The formula is mirrored, and unit-tested, in src/lib/paths/intentScoring.ts. The
-- weights themselves are read from paths_settings so there is exactly one source of
-- truth for the numbers; only the shape of the formula exists in two places.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_recompute_intent(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  s public.paths_settings;
  cfg jsonb;
  th jsonb;
  v_half_life numeric;
  v_k numeric;
  v_max numeric;
  v_medium numeric;
  v_high numeric;
  v_min_signals numeric;
  v_min_entities numeric;
  r record;
  v_decayed numeric;
  v_effective numeric;
  v_confidence text;
BEGIN
  IF p_user_id IS NULL THEN RETURN; END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND THEN RETURN; END IF;
  cfg := s.scoring;
  th  := s.thresholds;

  v_half_life   := public.paths_knob(cfg, 'half_life_days', 21, 0.5, 3650);
  v_k           := public.paths_knob(cfg, 'confidence_k', 6, 0.1, 1000);
  v_max         := public.paths_knob(cfg, 'max_score', 100, 1, 100000);
  v_medium      := public.paths_knob(th, 'medium', 12, 0, 100000);
  v_high        := public.paths_knob(th, 'high', 30, 0, 100000);
  v_min_signals := public.paths_knob(th, 'min_signals_for_high', 5, 1, 10000);
  v_min_entities:= public.paths_knob(th, 'min_entities_for_high', 3, 1, 10000);

  FOR r IN
    SELECT * FROM public.user_intent_scores WHERE user_id = p_user_id FOR UPDATE
  LOOP
    -- Exponential decay since the last recompute. Applied lazily and exactly once per
    -- pass by advancing decayed_at, so repeated calls in the same second are a no-op
    -- rather than compounding the decay.
    v_decayed := r.score * power(
      0.5,
      greatest(0, EXTRACT(EPOCH FROM (now() - r.decayed_at)) / 86400.0) / v_half_life
    );
    v_decayed := greatest(0, least(v_max, v_decayed));

    -- Confidence discounts a high score built from very few signals: watching one video
    -- five times must not read as strongly as five different videos (§9).
    v_effective := v_decayed * (r.signal_count::numeric / (r.signal_count + v_k));

    v_confidence := CASE
      WHEN v_effective >= v_high
        AND r.signal_count >= v_min_signals
        AND r.entity_count >= v_min_entities THEN 'high'
      WHEN v_effective >= v_medium THEN 'medium'
      ELSE 'low'
    END;

    UPDATE public.user_intent_scores
    SET score = v_decayed,
        confidence = v_confidence,
        decayed_at = now(),
        updated_at = now()
    WHERE user_id = r.user_id
      AND intent_type = r.intent_type
      AND country_id = r.country_id;
  END LOOP;

  -- Rows that have decayed to nothing are removed: stale intent must not linger and
  -- keep influencing recommendations forever (§10).
  DELETE FROM public.user_intent_scores
  WHERE user_id = p_user_id
    AND score < 0.5
    AND last_signal_at < now() - interval '90 days';
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_recompute_intent(uuid) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.paths_recompute_intent(uuid) IS
  'Applies time decay and recomputes confidence for one user. Idempotent within a moment: decayed_at advances so repeated calls do not compound decay.';

-- ---------------------------------------------------------------------------
-- SIGNAL INGESTION — the one write path clients call.
--
-- Batched, clamped, and rate-limited by the Worker upstream. Everything about the
-- caller's identity comes from auth.uid(); the payload carries only what happened.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_record_signals(
  p_events jsonb,
  p_surface text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  cfg jsonb;
  ev jsonb;
  v_type text;
  v_post uuid;
  v_path uuid;
  v_country uuid;
  v_intent text;
  v_watch integer;
  v_percent smallint;
  v_surface text;
  v_tags public.path_content_tags;
  v_weight numeric;
  v_accepted integer := 0;
  v_seen integer := 0;
  v_max_events integer;
  v_max_watch integer;
  v_is_new_entity boolean;
  v_gain numeric;
  v_target_country uuid;
  v_target_intent text;
  v_intents text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.paths_enabled THEN
    -- Flag off: accept the call and do nothing. The client must never see an error for
    -- a disabled optional feature (§27).
    RETURN jsonb_build_object('accepted', 0, 'enabled', false);
  END IF;

  IF NOT public.paths_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('accepted', 0, 'enabled', false);
  END IF;

  IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
    RAISE EXCEPTION 'events must be a JSON array' USING ERRCODE = '22023';
  END IF;

  cfg := s.scoring;
  v_max_events := s.max_events_per_batch;
  v_max_watch := s.max_watch_seconds;
  v_surface := NULLIF(left(btrim(COALESCE(p_surface, '')), 40), '');

  FOR ev IN SELECT * FROM jsonb_array_elements(p_events)
  LOOP
    v_seen := v_seen + 1;
    EXIT WHEN v_seen > v_max_events;             -- Clamp, never trust batch size.
    CONTINUE WHEN jsonb_typeof(ev) <> 'object';

    v_type := NULLIF(btrim(COALESCE(ev->>'type', '')), '');
    CONTINUE WHEN v_type IS NULL;

    -- Closed vocabulary. A malformed or unknown event is skipped silently rather than
    -- failing the batch: one bad event must not discard the good ones alongside it.
    -- This allowlist is SEPARATE from the table's CHECK constraint and both must be kept
    -- in sync. Widening only the constraint silently drops the new events here instead of
    -- rejecting them, which is exactly what happened when the contextual types were added
    -- (caught by supabase/tests/paths_authorization.mjs). If you add an event type, add it
    -- in BOTH places.
    CONTINUE WHEN v_type NOT IN (
      'video_impression', 'video_open', 'video_watch', 'video_complete', 'video_repeat',
      'video_save', 'video_share', 'related_click', 'quick_abandon',
      'related_impression',
      'search', 'country_view',
      'job_view', 'accommodation_view', 'specialist_view', 'community_view', 'event_view',
      -- Personalized Path product events.
      'path_impression', 'path_open', 'path_dismiss', 'path_action_click', 'path_return',
      -- Thematic Path product events. Accepted and logged for analytics, but the scoring
      -- CASE below has no branch for them, so they contribute exactly zero intent weight —
      -- being shown a topic label says nothing about what anyone is trying to accomplish.
      'path_contextual_impression', 'path_contextual_open',
      'not_interested'
    );

    -- Validate every reference. A bad uuid cast would abort the whole batch, so each is
    -- parsed defensively and dropped rather than raised.
    BEGIN
      v_post := NULLIF(ev->>'postId', '')::uuid;
    EXCEPTION WHEN others THEN v_post := NULL;
    END;
    BEGIN
      v_path := NULLIF(ev->>'pathId', '')::uuid;
    EXCEPTION WHEN others THEN v_path := NULL;
    END;
    BEGIN
      v_country := NULLIF(ev->>'countryId', '')::uuid;
    EXCEPTION WHEN others THEN v_country := NULL;
    END;

    v_intent := NULLIF(btrim(COALESCE(ev->>'intentType', '')), '');
    IF v_intent IS NOT NULL AND v_intent NOT IN (
      'move_to_country', 'work_in_country', 'study_in_country', 'visit_country',
      'find_accommodation', 'prepare_documents', 'understand_visa', 'settle_in_country',
      'start_business', 'integrate_locally'
    ) THEN
      v_intent := NULL;
    END IF;

    -- Referential integrity is checked rather than assumed: a client could name a post
    -- or path that does not exist, and an FK violation would abort the batch.
    IF v_post IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.posts WHERE id = v_post) THEN
      v_post := NULL;
    END IF;
    IF v_path IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.paths WHERE id = v_path) THEN
      v_path := NULL;
    END IF;
    IF v_country IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.countries WHERE id = v_country) THEN
      v_country := NULL;
    END IF;

    v_watch := greatest(0, least(v_max_watch, COALESCE((ev->>'watchSeconds')::integer, 0)));
    IF v_watch = 0 THEN v_watch := NULL; END IF;
    v_percent := greatest(0, least(100, COALESCE((ev->>'percentWatched')::smallint, -1)));
    IF (ev->>'percentWatched') IS NULL THEN v_percent := NULL; END IF;

    -- Is this the first time this user has engaged with this specific video? Computed
    -- BEFORE the event is written, because afterwards the row itself would answer "no".
    -- This is the guard that stops one video watched five times from counting as five
    -- independent pieces of evidence (§9).
    v_is_new_entity := v_post IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.path_signal_events e
      WHERE e.user_id = v_uid AND e.post_id = v_post
    );

    INSERT INTO public.path_signal_events (
      user_id, event_type, post_id, path_id, country_id, intent_type,
      watch_seconds, percent_watched, surface
    ) VALUES (
      v_uid, v_type, v_post, v_path, v_country, v_intent,
      v_watch, v_percent, COALESCE(NULLIF(btrim(COALESCE(ev->>'surface','')),''), v_surface)
    );
    v_accepted := v_accepted + 1;

    -- ---- Turn the event into intent evidence -------------------------------
    -- Product/analytics-only events (path_impression, path_return) carry no intent
    -- weight: showing someone a card is not evidence about their goals.
    v_weight := CASE v_type
      WHEN 'video_impression'    THEN public.paths_knob(cfg, 'weight_impression', 0, 0, 100)
      WHEN 'video_open'          THEN public.paths_knob(cfg, 'weight_open', 1, 0, 100)
      -- Watch depth. The platform embeds YouTube as a plain <iframe> with no IFrame API,
      -- so percent_watched is genuinely unmeasurable there and arrives NULL. Rather than
      -- fabricating a completion figure (§19), the fallback is honest dwell time: how long
      -- the player stayed open, saturating at dwell_full_seconds. percent_watched is still
      -- honoured when a surface can actually report it.
      WHEN 'video_watch'         THEN public.paths_knob(cfg, 'weight_watch', 2, 0, 100)
                                      * CASE
                                          WHEN v_percent IS NOT NULL THEN v_percent::numeric / 100.0
                                          ELSE least(1.0, COALESCE(v_watch, 0)::numeric
                                               / public.paths_knob(cfg, 'dwell_full_seconds', 300, 10, 7200))
                                        END
      WHEN 'video_complete'      THEN public.paths_knob(cfg, 'weight_completion', 3, 0, 100)
      WHEN 'video_repeat'        THEN public.paths_knob(cfg, 'weight_repeat', 2, 0, 100)
      WHEN 'video_save'          THEN public.paths_knob(cfg, 'weight_save', 5, 0, 100)
      WHEN 'video_share'         THEN public.paths_knob(cfg, 'weight_share', 4, 0, 100)
      WHEN 'related_click'       THEN public.paths_knob(cfg, 'weight_related_click', 2.5, 0, 100)
      WHEN 'search'              THEN public.paths_knob(cfg, 'weight_search', 4, 0, 100)
      WHEN 'country_view'        THEN public.paths_knob(cfg, 'weight_open', 1, 0, 100)
      WHEN 'job_view'            THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'accommodation_view'  THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'specialist_view'     THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'community_view'      THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'event_view'          THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'path_open'           THEN public.paths_knob(cfg, 'weight_path_open', 6, 0, 100)
      WHEN 'path_action_click'   THEN public.paths_knob(cfg, 'weight_module_view', 6, 0, 100)
      WHEN 'quick_abandon'       THEN -public.paths_knob(cfg, 'penalty_quick_abandon', 1.5, 0, 100)
      WHEN 'not_interested'      THEN -public.paths_knob(cfg, 'penalty_not_interested', 4, 0, 100)
      WHEN 'path_dismiss'        THEN -public.paths_knob(cfg, 'penalty_dismiss', 12, 0, 1000)
      ELSE 0
    END;

    CONTINUE WHEN v_weight = 0;

    -- Which objective and destination does this event speak to? The event may say so
    -- directly (a job view carries its country); otherwise it is read off the content
    -- graph for the video in question.
    v_tags := NULL;
    IF v_post IS NOT NULL THEN
      SELECT * INTO v_tags FROM public.path_content_tags WHERE post_id = v_post;
      IF NOT FOUND THEN
        -- Classify on demand, once. This is what fills the content graph in without a job.
        PERFORM public.paths_classify_post(v_post);
        SELECT * INTO v_tags FROM public.path_content_tags WHERE post_id = v_post;
      END IF;
    END IF;

    v_target_country := COALESCE(v_country, v_tags.country_id, '00000000-0000-0000-0000-000000000000'::uuid);
    v_intents := CASE
      WHEN v_intent IS NOT NULL THEN ARRAY[v_intent]
      WHEN v_tags.intent_types IS NOT NULL AND array_length(v_tags.intent_types, 1) > 0
        THEN v_tags.intent_types
      ELSE ARRAY[]::text[]
    END;

    -- An event we cannot attribute to any objective is still logged (it is real
    -- behaviour and useful for analytics) but contributes no intent evidence. Guessing
    -- here is exactly the "aggressive inference" the brief forbids (§9).
    CONTINUE WHEN array_length(v_intents, 1) IS NULL;

    -- A video about several objectives splits its evidence rather than counting fully
    -- for each, so a broad "moving to X" video cannot inflate five scores at once.
    v_gain := v_weight / array_length(v_intents, 1)::numeric;

    FOREACH v_target_intent IN ARRAY v_intents
    LOOP
      INSERT INTO public.user_intent_scores AS u (
        user_id, intent_type, country_id, score, signal_count, entity_count,
        negative_count, first_signal_at, last_signal_at, decayed_at, updated_at
      ) VALUES (
        v_uid, v_target_intent, v_target_country,
        greatest(0, v_gain), 1, CASE WHEN v_is_new_entity THEN 1 ELSE 0 END,
        CASE WHEN v_gain < 0 THEN 1 ELSE 0 END,
        now(), now(), now(), now()
      )
      ON CONFLICT (user_id, intent_type, country_id) DO UPDATE SET
        score = greatest(0, least(
          public.paths_knob(cfg, 'max_score', 100, 1, 100000),
          u.score + v_gain
        )),
        signal_count = u.signal_count + 1,
        entity_count = u.entity_count + CASE WHEN v_is_new_entity THEN 1 ELSE 0 END,
        negative_count = u.negative_count + CASE WHEN v_gain < 0 THEN 1 ELSE 0 END,
        last_signal_at = now(),
        updated_at = now();

      -- Contradictory signals (§10): committing to one destination weakens the others
      -- for the SAME objective. This is what makes "user starts exploring Spain instead"
      -- actually reduce the Portugal score rather than just adding a second one.
      IF v_gain > 0 AND v_target_country <> '00000000-0000-0000-0000-000000000000'::uuid THEN
        UPDATE public.user_intent_scores
        SET score = greatest(0, score - v_gain * public.paths_knob(
              cfg, 'penalty_competing_destination', 0.35, 0, 1
            )),
            updated_at = now()
        WHERE user_id = v_uid
          AND intent_type = v_target_intent
          AND country_id <> v_target_country
          AND country_id <> '00000000-0000-0000-0000-000000000000'::uuid;
      END IF;
    END LOOP;
  END LOOP;

  -- Amortised maintenance, on the call that already happened. No cron.
  IF v_accepted > 0 THEN
    PERFORM public.paths_recompute_intent(v_uid);
  END IF;

  RETURN jsonb_build_object('accepted', v_accepted, 'enabled', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_record_signals(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_record_signals(jsonb, text) TO authenticated;

COMMENT ON FUNCTION public.paths_record_signals(jsonb, text) IS
  'Batched behavioural signal ingestion for the calling user only. Validates and clamps every field; unknown or malformed events are skipped rather than failing the batch.';

-- ---------------------------------------------------------------------------
-- READ — the user's own Path state. The only way private intent data leaves the DB.
--
-- Returns aggregates and eligible Paths, never the raw behavioural log (§20).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_my_state()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  v_cooldown integer;
  v_suggestions jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('enabled', false, 'paths', '[]'::jsonb);
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT public.paths_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('enabled', false, 'paths', '[]'::jsonb);
  END IF;

  PERFORM public.paths_recompute_intent(v_uid);
  v_cooldown := public.paths_knob(s.thresholds, 'dismiss_cooldown_days', 90, 0, 3650)::integer;

  -- Match high-confidence intent onto the SEEDED Path taxonomy. Paths are never created
  -- from user behaviour — inference selects among existing objectives, so a user cannot
  -- mint rows and the set of Paths stays an editorial decision.
  INSERT INTO public.user_path_state AS ups (user_id, path_id, confidence, score, status, last_activity_at)
  SELECT v_uid, p.id, i.confidence, i.score, 'suggested', now()
  FROM public.user_intent_scores i
  JOIN public.paths p
    ON p.type = i.intent_type
   AND p.status = 'active'
   AND COALESCE(p.destination_country_id, '00000000-0000-0000-0000-000000000000'::uuid) = i.country_id
  WHERE i.user_id = v_uid
    AND i.confidence = 'high'
  ON CONFLICT (user_id, path_id) DO UPDATE SET
    -- A dismissed Path is NOT resurrected by this: status is only refreshed while the
    -- row is still merely 'suggested'. Re-suggesting something the user rejected is the
    -- single most annoying thing this feature could do (§11).
    confidence = EXCLUDED.confidence,
    score = EXCLUDED.score,
    last_activity_at = now(),
    updated_at = now()
  WHERE ups.status IN ('suggested', 'active');

  SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.sort_rank, x.score DESC), '[]'::jsonb)
  INTO v_suggestions
  FROM (
    SELECT
      p.id, p.slug, p.type, p.title_pt, p.title_en, p.icon,
      p.destination_country_id, p.destination_city, p.industry,
      c.name AS destination_country,
      ups.status, ups.confidence, ups.score, ups.opened_at,
      -- The user's own choice sorts above inference, always.
      CASE ups.status WHEN 'active' THEN 0 ELSE 1 END AS sort_rank
    FROM public.user_path_state ups
    JOIN public.paths p ON p.id = ups.path_id AND p.status = 'active'
    LEFT JOIN public.countries c ON c.id = p.destination_country_id
    WHERE ups.user_id = v_uid
      AND ups.status IN ('suggested', 'active')
      -- Only expose what the user opted into, or what we are genuinely confident about.
      AND (ups.status = 'active' OR (
        s.path_suggestions_enabled AND ups.confidence = 'high'
      ))
      -- Respect a dismissal even if a different row for the same Path is re-derived.
      AND NOT EXISTS (
        SELECT 1 FROM public.user_path_state d
        WHERE d.user_id = v_uid AND d.path_id = ups.path_id
          AND d.status = 'dismissed'
          AND d.dismissed_at > now() - make_interval(days => v_cooldown)
      )
    LIMIT 5
  ) x;

  RETURN jsonb_build_object(
    'enabled', true,
    'suggestions_enabled', s.path_suggestions_enabled,
    'paths', v_suggestions
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_my_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_my_state() TO authenticated;

COMMENT ON FUNCTION public.paths_my_state() IS
  'The calling user''s eligible Paths. Never returns the raw behavioural log, and never resurrects a Path the user dismissed within the cooldown.';

-- User control (§11): open, dismiss, or complete one's own Path.
CREATE OR REPLACE FUNCTION public.paths_set_state(p_path_id uuid, p_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_score numeric := 0;
  v_confidence text := 'low';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('active', 'dismissed', 'completed', 'suggested') THEN
    RAISE EXCEPTION 'Unsupported status' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.paths WHERE id = p_path_id AND status = 'active') THEN
    RAISE EXCEPTION 'Unknown path' USING ERRCODE = '22023';
  END IF;

  SELECT i.score, i.confidence INTO v_score, v_confidence
  FROM public.user_intent_scores i
  JOIN public.paths p ON p.type = i.intent_type
   AND COALESCE(p.destination_country_id, '00000000-0000-0000-0000-000000000000'::uuid) = i.country_id
  WHERE i.user_id = v_uid AND p.id = p_path_id;

  -- The row is keyed by (user_id, path_id) and user_id is bound to auth.uid() here, so
  -- there is no writable path to another user's state at all.
  INSERT INTO public.user_path_state AS ups (
    user_id, path_id, status, score, confidence, last_activity_at,
    opened_at, dismissed_at
  ) VALUES (
    v_uid, p_path_id, p_status, COALESCE(v_score, 0), COALESCE(v_confidence, 'low'), now(),
    CASE WHEN p_status = 'active' THEN now() END,
    CASE WHEN p_status = 'dismissed' THEN now() END
  )
  ON CONFLICT (user_id, path_id) DO UPDATE SET
    status = EXCLUDED.status,
    last_activity_at = now(),
    opened_at = CASE WHEN EXCLUDED.status = 'active' THEN COALESCE(ups.opened_at, now()) ELSE ups.opened_at END,
    dismissed_at = CASE WHEN EXCLUDED.status = 'dismissed' THEN now() ELSE ups.dismissed_at END,
    updated_at = now();

  RETURN jsonb_build_object('ok', true, 'status', p_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_set_state(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_set_state(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- RELATED VIDEOS — the ranking (§4, §17).
--
-- Two-part score: a BASELINE content relatedness that works with no intent data at all,
-- plus a bounded Path/intent boost. With Paths disabled, unavailable, or simply unknown
-- for this user, the baseline still returns a sensible rail — which is precisely the
-- graceful-degradation requirement (§27).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_related_videos(
  p_post_id uuid,
  p_limit integer DEFAULT 6
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  r jsonb;
  v_limit integer;
  v_current public.path_content_tags;
  v_current_post public.posts;
  v_result jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('videos', '[]'::jsonb, 'personalized', false);
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.related_videos_enabled OR NOT public.paths_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('videos', '[]'::jsonb, 'personalized', false);
  END IF;

  r := s.ranking;
  v_limit := greatest(1, least(COALESCE(p_limit, 6), 20));

  SELECT * INTO v_current_post FROM public.posts WHERE id = p_post_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('videos', '[]'::jsonb, 'personalized', false);
  END IF;

  SELECT * INTO v_current FROM public.path_content_tags WHERE post_id = p_post_id;

  WITH
  -- The viewer's intent, at MEDIUM or better. Low confidence stays internal and never
  -- influences what is shown (§8).
  intent AS (
    SELECT i.intent_type, i.country_id, i.score
    FROM public.user_intent_scores i
    WHERE i.user_id = v_uid AND i.confidence IN ('medium', 'high')
  ),
  -- Videos this user already engaged with, for the repetition penalty.
  seen AS (
    SELECT DISTINCT e.post_id
    FROM public.path_signal_events e
    WHERE e.user_id = v_uid
      AND e.post_id IS NOT NULL
      AND e.event_type IN ('video_open', 'video_watch', 'video_complete')
  ),
  -- Bounded candidate pool. Newest video posts only — this never scans a full history.
  candidates AS (
    SELECT p.id, p.title, p.content, p.youtube_url, p.author_id, p.business_id, p.created_at,
           t.topics, t.intent_types, t.country_id, t.industry, t.immigration_stage, t.match_strength
    FROM public.posts p
    LEFT JOIN public.path_content_tags t ON t.post_id = p.id
    WHERE p.youtube_url IS NOT NULL
      AND p.status = 'approved'
      AND p.id <> p_post_id
    ORDER BY p.created_at DESC
    LIMIT 200
  ),
  scored AS (
    SELECT
      c.*,
      -- ---- BASELINE: content relatedness, no personalization -----------------
      (
        -- Shared topics, capped so a heavily-tagged video cannot win on volume alone.
        public.paths_knob(r, 'weight_shared_topic', 3, 0, 100) * least(
          public.paths_knob(r, 'max_topic_matches', 3, 1, 20),
          COALESCE(cardinality(ARRAY(
            SELECT unnest(c.topics) INTERSECT SELECT unnest(v_current.topics)
          )), 0)
        )
        -- Every comparison requires BOTH sides to be set: sharing a NULL is not
        -- relatedness, or every unclassified video would look related to every other.
        + CASE WHEN v_current.country_id IS NOT NULL AND c.country_id = v_current.country_id
               THEN public.paths_knob(r, 'weight_same_country', 4, 0, 100) ELSE 0 END
        + CASE WHEN v_current.industry IS NOT NULL AND c.industry = v_current.industry
               THEN public.paths_knob(r, 'weight_same_industry', 2, 0, 100) ELSE 0 END
        + CASE WHEN v_current.immigration_stage IS NOT NULL AND c.immigration_stage = v_current.immigration_stage
               THEN public.paths_knob(r, 'weight_same_stage', 1.5, 0, 100) ELSE 0 END
        + CASE WHEN v_current.intent_types IS NOT NULL AND c.intent_types && v_current.intent_types
               THEN public.paths_knob(r, 'weight_same_intent', 3, 0, 100) ELSE 0 END
        + CASE WHEN v_current_post.author_id IS NOT NULL AND c.author_id = v_current_post.author_id
               THEN public.paths_knob(r, 'weight_same_author', 1, 0, 100) ELSE 0 END
        -- Freshness, decaying on its own half-life so an old but highly relevant video
        -- still outranks a fresh irrelevant one.
        + public.paths_knob(r, 'weight_freshness', 1.5, 0, 100) * power(
            0.5,
            greatest(0, EXTRACT(EPOCH FROM (now() - c.created_at)) / 86400.0)
              / public.paths_knob(r, 'freshness_half_life_days', 90, 1, 3650)
          )
      ) AS base_score,
      -- ---- PATH / INTENT boost: bounded, additive, never a filter ------------
      (
        COALESCE((
          SELECT public.paths_knob(r, 'weight_intent_relevance', 3, 0, 100)
                 * least(1.0, max(i.score) / 100.0)
          FROM intent i
          WHERE c.intent_types IS NOT NULL AND i.intent_type = ANY (c.intent_types)
        ), 0)
        + COALESCE((
          SELECT public.paths_knob(r, 'weight_path_relevance', 4, 0, 100)
          FROM public.user_path_state ups
          JOIN public.paths pa ON pa.id = ups.path_id AND pa.status = 'active'
          WHERE ups.user_id = v_uid
            AND ups.status = 'active'
            AND c.intent_types IS NOT NULL
            AND pa.type = ANY (c.intent_types)
            AND COALESCE(pa.destination_country_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE(c.country_id, '00000000-0000-0000-0000-000000000000'::uuid)
          LIMIT 1
        ), 0)
      ) AS path_score,
      CASE WHEN c.id IN (SELECT post_id FROM seen)
           THEN public.paths_knob(r, 'penalty_already_seen', 3, 0, 100) ELSE 0 END AS seen_penalty
    FROM candidates c
  ),
  ranked AS (
    SELECT
      sc.*,
      (sc.base_score + sc.path_score - sc.seen_penalty) AS total_score,
      -- Diversity guard (§17): rank within each primary topic so a single subject cannot
      -- take every slot and turn the rail into a filter bubble.
      row_number() OVER (
        PARTITION BY COALESCE(sc.topics[1], '~none')
        ORDER BY (sc.base_score + sc.path_score - sc.seen_penalty) DESC, sc.created_at DESC
      ) AS topic_rank
    FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(row_to_json(y)::jsonb ORDER BY y.final_score DESC, y.created_at DESC), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT
      rk.id, rk.title, rk.youtube_url, rk.created_at, rk.author_id, rk.business_id,
      rk.topics, rk.country_id,
      -- Over-represented topics are DAMPED, not dropped — the fourth good video on the
      -- right subject should still be reachable, just not ahead of a fresh angle.
      (rk.total_score - CASE
        WHEN rk.topic_rank > public.paths_knob(r, 'max_per_topic', 3, 1, 20)
        THEN public.paths_knob(r, 'penalty_topic_repeat', 2, 0, 100) * (rk.topic_rank - public.paths_knob(r, 'max_per_topic', 3, 1, 20))
        ELSE 0
      END) AS final_score
    FROM ranked rk
    -- Anything with no relatedness at all is not "related"; showing it would be worse
    -- than showing fewer results.
    WHERE rk.total_score > 0
    ORDER BY final_score DESC, rk.created_at DESC
    LIMIT v_limit
  ) y;

  RETURN jsonb_build_object(
    'videos', v_result,
    -- Tells the client whether Path context actually contributed, purely so the UI can
    -- label the rail honestly. It is never used as an authorization signal.
    'personalized', EXISTS (SELECT 1 FROM public.user_intent_scores
                            WHERE user_id = v_uid AND confidence IN ('medium','high'))
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_related_videos(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_related_videos(uuid, integer) TO authenticated;

COMMENT ON FUNCTION public.paths_related_videos(uuid, integer) IS
  'Related videos for one video post. Baseline content relatedness plus a bounded Path/intent boost, with a diversity guard so the rail never collapses to one subject.';

-- ---------------------------------------------------------------------------
-- PATH DETAIL — stages plus dynamically-resolved content per stage (§5, §12).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_detail(p_slug text, p_per_stage integer DEFAULT 3)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_path public.paths;
  v_per integer;
  v_stages jsonb;
  v_state public.user_path_state;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.paths_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO v_path FROM public.paths WHERE slug = p_slug AND status = 'active';
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;

  v_per := greatest(1, least(COALESCE(p_per_stage, 3), 10));
  SELECT * INTO v_state FROM public.user_path_state
   WHERE user_id = v_uid AND path_id = v_path.id;

  SELECT COALESCE(jsonb_agg(row_to_json(st)::jsonb ORDER BY st.position), '[]'::jsonb)
  INTO v_stages
  FROM (
    SELECT
      ps.id, ps.slug, ps.title_pt, ps.title_en, ps.position, ps.topics,
      -- Progress is DERIVED from behaviour, never stored as a step counter — which is
      -- what keeps a Path an objective rather than a checklist (§5).
      EXISTS (
        SELECT 1
        FROM public.path_signal_events e
        JOIN public.path_content_tags t ON t.post_id = e.post_id
        WHERE e.user_id = v_uid
          AND e.event_type IN ('video_open', 'video_watch', 'video_complete')
          AND t.topics && ps.topics
      ) AS visited,
      -- Content inside a stage is resolved fresh on every read, so two users on the
      -- same Path genuinely see different videos.
      COALESCE((
        SELECT jsonb_agg(row_to_json(v)::jsonb)
        FROM (
          SELECT p.id, p.title, p.youtube_url, p.created_at
          FROM public.posts p
          JOIN public.path_content_tags t ON t.post_id = p.id
          WHERE p.youtube_url IS NOT NULL
            AND p.status = 'approved'
            AND t.topics && ps.topics
            AND (v_path.destination_country_id IS NULL
                 OR t.country_id IS NULL
                 OR t.country_id = v_path.destination_country_id)
          ORDER BY
            -- Unseen content first: a Path should keep moving the user forward.
            (EXISTS (SELECT 1 FROM public.path_signal_events e2
                     WHERE e2.user_id = v_uid AND e2.post_id = p.id
                       AND e2.event_type IN ('video_open','video_watch','video_complete'))),
            t.match_strength DESC,
            p.created_at DESC
          LIMIT v_per
        ) v
      ), '[]'::jsonb) AS videos
    FROM public.path_stages ps
    WHERE ps.path_id = v_path.id
  ) st;

  RETURN jsonb_build_object(
    'found', true,
    'path', jsonb_build_object(
      'id', v_path.id, 'slug', v_path.slug, 'type', v_path.type,
      'title_pt', v_path.title_pt, 'title_en', v_path.title_en,
      'description_pt', v_path.description_pt, 'description_en', v_path.description_en,
      'icon', v_path.icon,
      'destination_country_id', v_path.destination_country_id,
      'destination_country', (SELECT name FROM public.countries WHERE id = v_path.destination_country_id),
      'destination_city', v_path.destination_city,
      'industry', v_path.industry
    ),
    'state', jsonb_build_object(
      'status', COALESCE(v_state.status, 'suggested'),
      'confidence', COALESCE(v_state.confidence, 'low')
    ),
    'stages', v_stages
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_detail(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_detail(text, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- ADMIN OBSERVABILITY (§34) — aggregate only. Never an individual's history.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_overview(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_days integer;
  v_since timestamptz;
BEGIN
  -- Authorization re-checked in the body, not merely via RLS.
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;

  v_days := greatest(1, least(COALESCE(p_days, 30), 365));
  v_since := now() - make_interval(days => v_days);

  RETURN jsonb_build_object(
    'since', v_since,
    -- Event volume by type. Counts of PEOPLE and ACTIONS, never who did what.
    'events', COALESCE((
      SELECT jsonb_agg(row_to_json(e)::jsonb ORDER BY e.total DESC)
      FROM (
        SELECT event_type, count(*) AS total, count(DISTINCT user_id) AS users
        FROM public.path_signal_events
        WHERE created_at >= v_since
        GROUP BY event_type
      ) e
    ), '[]'::jsonb),
    -- Per-Path performance: impressions, opens, dismissals, action clicks + CTR.
    'paths', COALESCE((
      SELECT jsonb_agg(row_to_json(p)::jsonb ORDER BY p.impressions DESC)
      FROM (
        SELECT
          pa.slug, pa.type, pa.title_pt,
          count(*) FILTER (WHERE e.event_type = 'path_impression') AS impressions,
          count(*) FILTER (WHERE e.event_type = 'path_open') AS opens,
          count(*) FILTER (WHERE e.event_type = 'path_dismiss') AS dismissals,
          count(*) FILTER (WHERE e.event_type = 'path_action_click') AS action_clicks,
          round(
            count(*) FILTER (WHERE e.event_type = 'path_open')::numeric
            / greatest(1, count(*) FILTER (WHERE e.event_type = 'path_impression')), 4
          ) AS open_rate
        FROM public.paths pa
        LEFT JOIN public.path_signal_events e
          ON e.path_id = pa.id AND e.created_at >= v_since
        GROUP BY pa.id, pa.slug, pa.type, pa.title_pt
      ) p
    ), '[]'::jsonb),
    -- Scoring health: is the engine producing usable confidence at all?
    'intent_health', COALESCE((
      SELECT jsonb_agg(row_to_json(h)::jsonb)
      FROM (
        SELECT confidence, count(*) AS rows, count(DISTINCT user_id) AS users,
               round(avg(score), 2) AS avg_score
        FROM public.user_intent_scores
        GROUP BY confidence
      ) h
    ), '[]'::jsonb),
    'content_graph', (
      SELECT jsonb_build_object(
        'classified', count(*) FILTER (WHERE t.post_id IS NOT NULL),
        'unclassified', count(*) FILTER (WHERE t.post_id IS NULL),
        'no_signal', count(*) FILTER (WHERE t.post_id IS NOT NULL AND t.match_strength = 0)
      )
      FROM public.posts p
      LEFT JOIN public.path_content_tags t ON t.post_id = p.id
      WHERE p.youtube_url IS NOT NULL AND p.status = 'approved'
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_overview(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_overview(integer) TO authenticated;

COMMENT ON FUNCTION public.paths_admin_overview(integer) IS
  'Aggregate Path performance for admins: CTR, dismissals, scoring health, content-graph coverage. Deliberately exposes no individual behavioural history.';

-- Admin: flags and weights. Kept as an RPC because paths_settings has no client grant.
CREATE OR REPLACE FUNCTION public.paths_admin_update_settings(p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'patch must be a JSON object' USING ERRCODE = '22023';
  END IF;

  UPDATE public.paths_settings SET
    paths_enabled = COALESCE((p_patch->>'paths_enabled')::boolean, paths_enabled),
    related_videos_enabled = COALESCE((p_patch->>'related_videos_enabled')::boolean, related_videos_enabled),
    path_suggestions_enabled = COALESCE((p_patch->>'path_suggestions_enabled')::boolean, path_suggestions_enabled),
    rollout_percent = COALESCE(
      greatest(0, least(100, (p_patch->>'rollout_percent')::smallint)), rollout_percent
    ),
    staff_always_enabled = COALESCE((p_patch->>'staff_always_enabled')::boolean, staff_always_enabled),
    -- Weight payloads are MERGED, so a partial edit cannot blank the rest of the config.
    scoring = CASE WHEN p_patch ? 'scoring' THEN scoring || (p_patch->'scoring') ELSE scoring END,
    thresholds = CASE WHEN p_patch ? 'thresholds' THEN thresholds || (p_patch->'thresholds') ELSE thresholds END,
    ranking = CASE WHEN p_patch ? 'ranking' THEN ranking || (p_patch->'ranking') ELSE ranking END,
    updated_by = v_uid
  WHERE id;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_update_settings(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_update_settings(jsonb) TO authenticated;
