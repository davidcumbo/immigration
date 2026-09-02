-- Paths — teach the classifier the difference between where someone is FROM and where
-- they are GOING.
--
-- Caught on real production content. The post "Como Imigrar de Angola para Luxemburgo em
-- 2025" matched two country keywords, and the classifier took the higher-weighted one —
-- which, since every bare country name carries the same weight, meant "whichever sorted
-- first alphabetically". It filed a video about moving TO Luxembourg under Angola.
--
-- On an immigration platform this is not a cosmetic bug: destination country is what the
-- whole intent layer keys on, so misreading it would push Angola Paths at someone plainly
-- researching Luxembourg, and would do it most often to exactly the users this platform
-- serves — people whose origin country is named in the same sentence as their destination.
--
-- The fix is the linguistic signal that was already sitting in the text: the preposition.
-- "para Luxemburgo" / "to Luxembourg" marks a destination; "de Angola" / "from Angola"
-- marks an origin. Both are now detected and stored separately.
--
-- Still deterministic, still no LLM at request time (§16), still classify-once — the
-- classifier version bump is what triggers exactly one re-pass over existing rows.

-- ---------------------------------------------------------------------------
-- 1. Somewhere to put the origin.
--
-- Safe to add: path_content_tags carries a TABLE-level SELECT grant (verified against
-- information_schema.role_table_grants), not per-column grants, so a new column is
-- covered automatically and no currently-deployed select('*') breaks. The explicit grant
-- below is belt-and-braces and documents the intent.
-- ---------------------------------------------------------------------------
ALTER TABLE public.path_content_tags
  ADD COLUMN IF NOT EXISTS origin_country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL;

GRANT SELECT (origin_country_id) ON public.path_content_tags TO authenticated;

COMMENT ON COLUMN public.path_content_tags.origin_country_id IS
  'Where the content is about travelling FROM, when the text says so. Deliberately separate from country_id (the destination): conflating them misfiles any video that names both.';

CREATE INDEX IF NOT EXISTS path_content_tags_origin_idx
  ON public.path_content_tags (origin_country_id) WHERE origin_country_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. The classifier, now direction-aware.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_classify_post(p_post_id uuid, p_force boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_classifier_version constant smallint := 2;

  -- Prepositions that mark the word after them as a DESTINATION. Deliberately excludes
  -- bare "a" (pt/es): it is far too common a word to be evidence of anything.
  c_dest_markers constant text :=
    '(para|pra|rumo a|ate|em|no|na|nos|nas|to|into|in|hacia|en|au|aux|vers)';
  -- ...and as an ORIGIN. "de/da/do" are ambiguous in Portuguese ("a cidade de Lisboa"),
  -- but in the presence of a destination marker elsewhere the reading is reliable, which
  -- is exactly the case this function has to get right.
  c_origin_markers constant text :=
    '(de|da|do|dos|das|desde|from|vindo de|saindo de|sair de)';

  v_post public.posts;
  v_text text;
  v_topics text[] := '{}';
  v_intents text[] := '{}';
  v_kw text;
  -- Three separate destination candidates, in descending order of trustworthiness.
  v_country_explicit uuid;   -- named after a destination preposition
  v_country_fallback uuid;   -- named with no directional marker at all
  v_origin uuid;
  v_city text;
  v_industry text;
  v_stage text;
  v_strength numeric := 0;
  v_is_dest boolean;
  v_is_origin boolean;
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

  FOR k IN
    SELECT * FROM public.path_keywords
    WHERE is_active
    ORDER BY weight DESC, keyword
  LOOP
    v_kw := public.paths_regex_quote(public.paths_normalize_text(k.keyword));
    CONTINUE WHEN v_text !~ ('\m' || v_kw || '\M');

    v_strength := v_strength + k.weight;

    IF k.topic IS NOT NULL AND NOT (k.topic = ANY (v_topics)) THEN
      v_topics := v_topics || k.topic;
    END IF;
    IF k.intent_type IS NOT NULL AND NOT (k.intent_type = ANY (v_intents)) THEN
      v_intents := v_intents || k.intent_type;
    END IF;
    v_city     := COALESCE(v_city, k.city);
    v_industry := COALESCE(v_industry, k.industry);
    v_stage    := COALESCE(v_stage, k.immigration_stage);

    -- Direction only matters for country keywords.
    CONTINUE WHEN k.country_id IS NULL;

    v_is_dest   := v_text ~ ('\m' || c_dest_markers   || '\s+' || v_kw || '\M');
    v_is_origin := v_text ~ ('\m' || c_origin_markers || '\s+' || v_kw || '\M');

    IF v_is_dest THEN
      -- An explicit destination always wins, and wins over an earlier ambiguous read.
      v_country_explicit := COALESCE(v_country_explicit, k.country_id);
    ELSIF v_is_origin THEN
      v_origin := COALESCE(v_origin, k.country_id);
    ELSE
      v_country_fallback := COALESCE(v_country_fallback, k.country_id);
    END IF;
  END LOOP;

  -- A country named only as an origin must never be promoted to destination; that is the
  -- precise mistake this migration exists to stop.
  INSERT INTO public.path_content_tags AS t (
    post_id, topics, intent_types, country_id, origin_country_id, city, industry,
    immigration_stage, match_strength, classifier_version, classified_at
  )
  VALUES (
    p_post_id, v_topics, v_intents,
    COALESCE(v_country_explicit, v_country_fallback),
    v_origin,
    v_city, v_industry, v_stage,
    least(v_strength, 999.99), v_classifier_version, now()
  )
  ON CONFLICT (post_id) DO UPDATE SET
    topics = EXCLUDED.topics,
    intent_types = EXCLUDED.intent_types,
    country_id = EXCLUDED.country_id,
    origin_country_id = EXCLUDED.origin_country_id,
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
  'Deterministic keyword classification of one video post, distinguishing destination from origin by the preposition preceding each country name. Idempotent and version-gated.';

-- ---------------------------------------------------------------------------
-- 3. Re-classify what already exists.
--
-- Bounded and safe to re-run: paths_classify_pending only picks up posts with no row at
-- all, so the version bump is handled here explicitly for the rows that do have one.
-- ---------------------------------------------------------------------------
DO $block$
DECLARE v_id uuid;
BEGIN
  FOR v_id IN
    SELECT p.id FROM public.posts p
    WHERE p.youtube_url IS NOT NULL AND p.status = 'approved'
    ORDER BY p.created_at DESC
    LIMIT 500
  LOOP
    PERFORM public.paths_classify_post(v_id, true);
  END LOOP;
END;
$block$;
