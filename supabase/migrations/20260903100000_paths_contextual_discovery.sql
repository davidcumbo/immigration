-- Paths — thematic (contextual) discovery, kept strictly separate from intent inference.
--
-- THE DISTINCTION THIS MIGRATION EXISTS TO ENFORCE:
--
--   CONTEXTUAL  "Explore: Moving to Luxembourg"     — a property of the VIDEO.
--               Derived only from what the content is about. Says nothing about the
--               viewer, works for someone who arrived thirty seconds ago, and is pure
--               navigation.
--
--   PERSONALIZED "You are exploring: Working in Portugal" — a claim about the PERSON.
--               Requires HIGH confidence from accumulated behaviour, and stays governed
--               by the existing thresholds, untouched here.
--
-- These must never be merged, in the data model or in the metrics. A contextual
-- impression is not evidence of intent and is deliberately given its own event types so
-- one CTR can never be mistaken for the other.
--
-- Nothing about the intent engine, the thresholds, or the personalized surface changes in
-- this migration. It only adds a second, content-derived way to reach an existing Path.

-- ---------------------------------------------------------------------------
-- 1. Its own flag, so thematic discovery can roll out independently of inference.
-- ---------------------------------------------------------------------------
ALTER TABLE public.paths_settings
  ADD COLUMN IF NOT EXISTS contextual_paths_enabled boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.paths_settings.contextual_paths_enabled IS
  'Thematic, content-derived Path discovery. Independent of path_suggestions_enabled, which governs personalized inference — the two surfaces make different claims and roll out separately.';

-- Coverage thresholds for the admin content-health view. Data, not hardcoded constants,
-- so the definition of "enough videos" can be retuned as the library grows (§36).
ALTER TABLE public.paths_settings
  ADD COLUMN IF NOT EXISTS coverage_thresholds jsonb NOT NULL DEFAULT jsonb_build_object(
    'very_low', 1,   -- 1-2 videos
    'low',      3,   -- 3-5
    'moderate', 6,   -- 6-10
    'strong',  11    -- 11+
  );

-- ---------------------------------------------------------------------------
-- 2. Two new event types, deliberately distinct from the personalized ones.
--
-- path_impression / path_open stay meaning "the personalized suggestion". The contextual
-- surface gets its own pair so the admin can compute two separate CTRs and never average
-- a navigation click together with a personalization click (§30).
-- ---------------------------------------------------------------------------
ALTER TABLE public.path_signal_events
  DROP CONSTRAINT IF EXISTS path_signal_events_event_type_check;

ALTER TABLE public.path_signal_events
  ADD CONSTRAINT path_signal_events_event_type_check CHECK (event_type IN (
    -- Content consumption
    'video_impression', 'video_open', 'video_watch', 'video_complete', 'video_repeat',
    'video_save', 'video_share', 'related_click', 'quick_abandon',
    -- Related-video rail, so its CTR has a real denominator (§16)
    'related_impression',
    -- Explicit exploration
    'search', 'country_view',
    -- Downstream module interest
    'job_view', 'accommodation_view', 'specialist_view', 'community_view', 'event_view',
    -- PERSONALIZED Path product events (a claim about the person)
    'path_impression', 'path_open', 'path_dismiss', 'path_action_click', 'path_return',
    -- THEMATIC Path product events (a property of the content). Carry NO intent weight.
    'path_contextual_impression', 'path_contextual_open',
    'not_interested'
  ));

-- ---------------------------------------------------------------------------
-- 3. Contextual Path matching.
--
-- Deliberately reads ONLY path_content_tags — never user_intent_scores, never
-- user_path_state. That is what makes the result identical for every viewer and safe to
-- describe as being about the video rather than about the person. It is also why a brand
-- new user with zero history still gets a useful answer (§5).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_contextual_for_post(p_post_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  t public.path_content_tags;
  v_path public.paths;
  v_match text;
  v_stages jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND
     OR NOT s.contextual_paths_enabled
     OR NOT public.paths_is_enabled_for(v_uid) THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO t FROM public.path_content_tags WHERE post_id = p_post_id;
  -- No classification, or classification with no destination, means there is no honest
  -- topic to offer. Showing a generic Path here would be noise pretending to be
  -- relevance, so we show nothing at all (§4, §5).
  IF NOT FOUND OR t.country_id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  -- Tier 1 — the most specific honest match: the objective the content is actually
  -- about, for the destination it names, narrowed by industry when both agree.
  SELECT * INTO v_path
  FROM public.paths p
  WHERE p.status = 'active'
    AND p.destination_country_id = t.country_id
    AND t.intent_types IS NOT NULL
    AND p.type = ANY (t.intent_types)
    AND t.industry IS NOT NULL
    AND p.industry IS NOT DISTINCT FROM t.industry
  ORDER BY p.type
  LIMIT 1;
  IF FOUND THEN v_match := 'exact_with_industry'; END IF;

  -- Tier 2 — same objective and destination, ignoring industry. This is the common case:
  -- "Jobs in Portugal" resolves to Working in Portugal rather than a generic Portugal
  -- Path, which is precisely the preference the brief asks for.
  IF v_path.id IS NULL THEN
    SELECT * INTO v_path
    FROM public.paths p
    WHERE p.status = 'active'
      AND p.destination_country_id = t.country_id
      AND t.intent_types IS NOT NULL
      AND p.type = ANY (t.intent_types)
      AND p.industry IS NULL
    ORDER BY
      -- Prefer the more specific objective over the catch-all "moving there" when the
      -- content supports one; move_to_country is the fallback meaning, not the best one.
      (p.type = 'move_to_country')::int,
      p.type
    LIMIT 1;
    IF FOUND THEN v_match := 'intent_and_destination'; END IF;
  END IF;

  -- Tier 3 — destination only. The content named a country but no objective we recognise,
  -- so the broadest truthful statement is "this is about moving to X" (§5 fallback).
  IF v_path.id IS NULL THEN
    SELECT * INTO v_path
    FROM public.paths p
    WHERE p.status = 'active'
      AND p.destination_country_id = t.country_id
      AND p.type = 'move_to_country'
      AND p.industry IS NULL
    LIMIT 1;
    IF FOUND THEN v_match := 'destination_fallback'; END IF;
  END IF;

  IF v_path.id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  -- The stage labels shown under the title ("Vistos · Documentos · Trabalho"). Capped at
  -- four so the card stays one compact line on a phone.
  SELECT COALESCE(jsonb_agg(x ORDER BY x.position), '[]'::jsonb) INTO v_stages
  FROM (
    SELECT ps.slug, ps.title_pt, ps.title_en, ps.position
    FROM public.path_stages ps
    WHERE ps.path_id = v_path.id
      -- 'Getting started' is filler in a preview; the specific topics are what tell a
      -- reader whether this Path is worth opening.
      AND ps.slug <> 'comecar'
    ORDER BY ps.position
    LIMIT 4
  ) x;

  RETURN jsonb_build_object(
    'found', true,
    'path', jsonb_build_object(
      'id', v_path.id,
      'slug', v_path.slug,
      'type', v_path.type,
      'title_pt', v_path.title_pt,
      'title_en', v_path.title_en,
      'icon', v_path.icon,
      'destination_country_id', v_path.destination_country_id,
      'destination_country', (SELECT name FROM public.countries WHERE id = v_path.destination_country_id),
      'destination_city', v_path.destination_city,
      'industry', v_path.industry
    ),
    'stages', v_stages,
    -- Exposed so the admin can see WHICH tier is doing the work. If almost everything is
    -- 'destination_fallback', the classifier is not extracting objectives well enough.
    'match', v_match
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_contextual_for_post(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_contextual_for_post(uuid) TO authenticated;

COMMENT ON FUNCTION public.paths_contextual_for_post(uuid) IS
  'The thematic Path for one video, derived ONLY from that video''s classification. Identical for every viewer, never reads behavioural data, and returns found=false rather than offering an unrelated Path.';

-- ---------------------------------------------------------------------------
-- 4. Config now advertises the contextual surface too.
-- ---------------------------------------------------------------------------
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
    RETURN jsonb_build_object(
      'paths_enabled', false, 'related_videos_enabled', false,
      'path_suggestions_enabled', false, 'contextual_paths_enabled', false,
      'max_events_per_batch', 20
    );
  END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'paths_enabled', false, 'related_videos_enabled', false,
      'path_suggestions_enabled', false, 'contextual_paths_enabled', false,
      'max_events_per_batch', 20
    );
  END IF;

  v_enabled := public.paths_is_enabled_for(v_uid);

  RETURN jsonb_build_object(
    'paths_enabled', v_enabled,
    'related_videos_enabled', v_enabled AND s.related_videos_enabled,
    'path_suggestions_enabled', v_enabled AND s.path_suggestions_enabled,
    'contextual_paths_enabled', v_enabled AND s.contextual_paths_enabled,
    'max_events_per_batch', s.max_events_per_batch
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_get_config() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_get_config() TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Admin settings RPC learns the new flag.
-- ---------------------------------------------------------------------------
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
    contextual_paths_enabled = COALESCE((p_patch->>'contextual_paths_enabled')::boolean, contextual_paths_enabled),
    rollout_percent = COALESCE(
      greatest(0, least(100, (p_patch->>'rollout_percent')::smallint)), rollout_percent
    ),
    staff_always_enabled = COALESCE((p_patch->>'staff_always_enabled')::boolean, staff_always_enabled),
    scoring = CASE WHEN p_patch ? 'scoring' THEN scoring || (p_patch->'scoring') ELSE scoring END,
    thresholds = CASE WHEN p_patch ? 'thresholds' THEN thresholds || (p_patch->'thresholds') ELSE thresholds END,
    ranking = CASE WHEN p_patch ? 'ranking' THEN ranking || (p_patch->'ranking') ELSE ranking END,
    coverage_thresholds = CASE WHEN p_patch ? 'coverage_thresholds'
                               THEN coverage_thresholds || (p_patch->'coverage_thresholds')
                               ELSE coverage_thresholds END,
    updated_by = v_uid
  WHERE id;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_update_settings(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_update_settings(jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Contextual events must carry NO intent weight.
--
-- paths_record_signals already scores by a CASE over event_type and falls through to 0
-- for anything unlisted, so the two new types are inert by construction. This index
-- exists because the admin reads them constantly and they share a table with the
-- high-volume video events.
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS path_signal_events_type_created_idx
  ON public.path_signal_events (event_type, created_at DESC);
