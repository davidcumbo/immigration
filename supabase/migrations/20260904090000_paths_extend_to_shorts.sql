-- Paths — extend the content graph and the contextual RPCs to cover Shorts.
--
-- WHY THIS EXISTS. Paths already understands long-video posts (`posts` with `youtube_url`).
-- Shorts live in a separate table (`shorts`) and were never enrolled — so the swipe-right
-- "what's this short's Path?" panel on the Shorts viewer would return `found:false` on every
-- short until Shorts flow through the same classifier + tag table + contextual RPC that
-- posts already do.
--
-- Two design decisions worth stating up front:
--
--   1. Generalise `path_content_tags` rather than fork it. A parallel `short_content_tags`
--      would duplicate the classifier body, the tag columns, and the contextual RPC — and
--      would leave the tag storage evolving in two shapes at once. Instead: add a `kind`
--      column ('post' | 'short'), rename `post_id` → `target_id`, and let downstream code
--      key on (kind, target_id). Existing rows backfill to `kind='post'`.
--
--   2. The rename is SAFE HERE, but only because grep across `src/` and `worker/` shows
--      **no runtime call site reads `path_content_tags` directly** — every consumer goes
--      through an RPC. `database.types.ts` mentions `post_id`, but that is generated typing,
--      not runtime code. Column-level SELECT grants for `authenticated` exist on 16 columns
--      (verified via `information_schema.role_column_grants`), so the grant on `post_id` is
--      RE-GRANTED on `target_id` in the same statement group below to keep the RPCs' own
--      `SELECT target_id FROM path_content_tags` reads working.
--
-- Column-grant migration ordering trap is documented in
-- feedback_migration_ordering_column_revokes.md — this migration is the mirror-image case
-- (widening, not narrowing) and stays safe by grepping call sites first.

-- ---------------------------------------------------------------------------
-- 1. Schema change: add `kind`, rename `post_id` → `target_id`, generalise the PK.
-- ---------------------------------------------------------------------------

ALTER TABLE public.path_content_tags
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'post'
    CHECK (kind IN ('post', 'short'));

-- Drop the FK to `posts` before the rename: with `kind='short'`, `target_id` would point
-- at `shorts(id)` instead, and no single FK can express "one of two tables". Referential
-- integrity is enforced inside the classifier RPCs, which only write a row after they've
-- confirmed the target exists in the right table.
ALTER TABLE public.path_content_tags
  DROP CONSTRAINT IF EXISTS path_content_tags_post_id_fkey;

-- Same reason: the PK's uniqueness assumption (one row per post) now becomes "one row per
-- (kind, target_id)", so that shorts and posts with colliding uuids (astronomically rare
-- but not impossible) still get their own row.
ALTER TABLE public.path_content_tags
  DROP CONSTRAINT IF EXISTS path_content_tags_pkey;

ALTER TABLE public.path_content_tags
  RENAME COLUMN post_id TO target_id;

ALTER TABLE public.path_content_tags
  ADD CONSTRAINT path_content_tags_pkey PRIMARY KEY (kind, target_id);

-- Re-grant SELECT on the renamed column: the rename carries the column's grant on the
-- NEW name in most cases, but re-granting is explicit + defensive against Postgres version
-- differences and against the grant table having been rebuilt.
GRANT SELECT (target_id) ON public.path_content_tags TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Update `paths_classify_post` to key on (kind='post', target_id).
--
-- Body is otherwise unchanged from the v3 YouTube-enriched classifier in
-- 20260903140000_paths_youtube_enrichment.sql. Kept as a full REPLACE (not a partial
-- ALTER) because Postgres has no way to rename a column WITHIN a function body.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.paths_classify_post(p_post_id uuid, p_force boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_classifier_version constant smallint := 3;

  c_dest_markers constant text :=
    '(para|pra|rumo a|ate|em|no|na|nos|nas|to|into|in|hacia|en|au|aux|vers)';
  c_origin_markers constant text :=
    '(de|da|do|dos|das|desde|from|vindo de|saindo de|sair de)';

  v_post public.posts;
  v_tags public.path_content_tags;
  v_text text;
  v_topics text[] := '{}';
  v_intents text[] := '{}';
  v_kw text;
  v_country_explicit uuid;
  v_country_fallback uuid;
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
    WHERE kind = 'post' AND target_id = p_post_id
      AND classifier_version >= v_classifier_version
  ) THEN
    RETURN;
  END IF;

  SELECT * INTO v_post FROM public.posts WHERE id = p_post_id;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT * INTO v_tags FROM public.path_content_tags
   WHERE kind = 'post' AND target_id = p_post_id;

  v_text := public.paths_normalize_text(
    COALESCE(v_post.title, '') || ' ' ||
    COALESCE(v_tags.youtube_title, '') || ' ' ||
    COALESCE(v_post.content, '')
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

    CONTINUE WHEN k.country_id IS NULL;

    v_is_dest   := v_text ~ ('\m' || c_dest_markers   || '\s+' || v_kw || '\M');
    v_is_origin := v_text ~ ('\m' || c_origin_markers || '\s+' || v_kw || '\M');

    IF v_is_dest THEN
      v_country_explicit := COALESCE(v_country_explicit, k.country_id);
    ELSIF v_is_origin THEN
      v_origin := COALESCE(v_origin, k.country_id);
    ELSE
      v_country_fallback := COALESCE(v_country_fallback, k.country_id);
    END IF;
  END LOOP;

  INSERT INTO public.path_content_tags AS t (
    kind, target_id, topics, intent_types, country_id, origin_country_id, city, industry,
    immigration_stage, match_strength, classifier_version, classified_at
  )
  VALUES (
    'post', p_post_id, v_topics, v_intents,
    COALESCE(v_country_explicit, v_country_fallback),
    v_origin, v_city, v_industry, v_stage,
    least(v_strength, 999.99), v_classifier_version, now()
  )
  ON CONFLICT (kind, target_id) DO UPDATE SET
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
$$;

REVOKE ALL ON FUNCTION public.paths_classify_post(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Shorts classifier — same algorithm, different source columns.
--
-- Reads `shorts.caption` (the author-supplied text visible under the video), plus the
-- `country_id` the author picked at publish time (used as a direct destination hint) and
-- the `category` (used as a soft intent hint). Deliberately does NOT read `title` because
-- the shorts table has no title column.
--
-- Design decision: `shorts.country_id` is TRUSTED as the destination when set, in place of
-- the preposition heuristic. On a long post the classifier has to guess "de X para Y"
-- from prose; on a short the author already told us which country the video is about, so
-- respecting that field is both simpler and more accurate. Falls back to the preposition
-- heuristic only when no country_id was set.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.paths_classify_short(p_short_id uuid, p_force boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_classifier_version constant smallint := 3;

  c_dest_markers constant text :=
    '(para|pra|rumo a|ate|em|no|na|nos|nas|to|into|in|hacia|en|au|aux|vers)';
  c_origin_markers constant text :=
    '(de|da|do|dos|das|desde|from|vindo de|saindo de|sair de)';

  v_short public.shorts;
  v_text text;
  v_topics text[] := '{}';
  v_intents text[] := '{}';
  v_kw text;
  v_country_explicit uuid;
  v_country_fallback uuid;
  v_origin uuid;
  v_city text;
  v_industry text;
  v_stage text;
  v_strength numeric := 0;
  v_is_dest boolean;
  v_is_origin boolean;
  k record;
BEGIN
  IF p_short_id IS NULL THEN RETURN; END IF;

  IF NOT p_force AND EXISTS (
    SELECT 1 FROM public.path_content_tags
    WHERE kind = 'short' AND target_id = p_short_id
      AND classifier_version >= v_classifier_version
  ) THEN
    RETURN;
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND THEN RETURN; END IF;

  v_text := public.paths_normalize_text(
    COALESCE(v_short.caption, '') || ' ' || COALESCE(v_short.category, '')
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

    CONTINUE WHEN k.country_id IS NULL;

    v_is_dest   := v_text ~ ('\m' || c_dest_markers   || '\s+' || v_kw || '\M');
    v_is_origin := v_text ~ ('\m' || c_origin_markers || '\s+' || v_kw || '\M');

    IF v_is_dest THEN
      v_country_explicit := COALESCE(v_country_explicit, k.country_id);
    ELSIF v_is_origin THEN
      v_origin := COALESCE(v_origin, k.country_id);
    ELSE
      v_country_fallback := COALESCE(v_country_fallback, k.country_id);
    END IF;
  END LOOP;

  -- Trust the author's explicit country tag over anything the text heuristic guessed.
  -- If they set `country_id`, that IS the destination.
  INSERT INTO public.path_content_tags AS t (
    kind, target_id, topics, intent_types, country_id, origin_country_id, city, industry,
    immigration_stage, match_strength, classifier_version, classified_at
  )
  VALUES (
    'short', p_short_id, v_topics, v_intents,
    COALESCE(v_short.country_id, v_country_explicit, v_country_fallback),
    v_origin, v_city, v_industry, v_stage,
    least(v_strength, 999.99), v_classifier_version, now()
  )
  ON CONFLICT (kind, target_id) DO UPDATE SET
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
$$;

REVOKE ALL ON FUNCTION public.paths_classify_short(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- Bounded batch classifier for the admin, mirroring paths_admin_classify_pending for posts.
-- Idempotent: classify_short is version-gated and no-ops on rows already at v3+.
CREATE OR REPLACE FUNCTION public.paths_admin_classify_pending_shorts(p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_seen integer := 0;
  v_id uuid;
BEGIN
  PERFORM public.paths_admin_guard();

  FOR v_id IN
    SELECT s.id
    FROM public.shorts s
    LEFT JOIN public.path_content_tags t
      ON t.kind = 'short' AND t.target_id = s.id
    WHERE s.status = 'published'
      AND s.deleted_at IS NULL
      AND (t.target_id IS NULL OR t.classifier_version < 3)
    LIMIT greatest(1, least(COALESCE(p_limit, 100), 500))
  LOOP
    PERFORM public.paths_classify_short(v_id, false);
    v_seen := v_seen + 1;
  END LOOP;

  RETURN jsonb_build_object('classified', v_seen);
END;
$$;

REVOKE ALL ON FUNCTION public.paths_admin_classify_pending_shorts(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_classify_pending_shorts(integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Update `paths_contextual_for_post` to key on (kind='post', target_id).
--
-- Same three-tier match logic as before (exact objective+destination+industry → objective
-- +destination → destination-only fallback), only the tag lookup changed.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.paths_contextual_for_post(p_post_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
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

  SELECT * INTO t FROM public.path_content_tags
   WHERE kind = 'post' AND target_id = p_post_id;
  IF NOT FOUND OR t.country_id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  -- Tier 1: exact — objective + destination + industry.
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

  -- Tier 2: objective + destination.
  IF v_path.id IS NULL THEN
    SELECT * INTO v_path
    FROM public.paths p
    WHERE p.status = 'active'
      AND p.destination_country_id = t.country_id
      AND t.intent_types IS NOT NULL
      AND p.type = ANY (t.intent_types)
      AND p.industry IS NULL
    ORDER BY
      (p.type = 'move_to_country')::int,
      p.type
    LIMIT 1;
    IF FOUND THEN v_match := 'intent_and_destination'; END IF;
  END IF;

  -- Tier 3: destination-only fallback.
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

  SELECT COALESCE(jsonb_agg(x ORDER BY x.position), '[]'::jsonb) INTO v_stages
  FROM (
    SELECT ps.slug, ps.title_pt, ps.title_en, ps.position
    FROM public.path_stages ps
    WHERE ps.path_id = v_path.id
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
    'match', v_match
  );
END;
$$;

REVOKE ALL ON FUNCTION public.paths_contextual_for_post(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_contextual_for_post(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Its twin for Shorts. Same shape, same tiers — the frontend can reuse the same
--    ContextualPathCard component without knowing which surface it came from.
--
-- One deliberate difference: this function also classifies-on-demand if the Short has no
-- tag row yet. Posts have an admin-triggered batch flow because the classifier reads
-- large `content` fields and we don't want it on the read path; a Short's caption is
-- small enough that classifying inside the RPC is cheap, and shorts are far more
-- numerous / more frequently published, so eagerness beats waiting for a batch pass.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.paths_contextual_for_short(p_short_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
-- Not STABLE: may classify (write) on demand. Volatile is correct.
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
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

  -- Classify lazily if we don't have a tag row yet or it's on an older classifier.
  IF NOT EXISTS (
    SELECT 1 FROM public.path_content_tags
    WHERE kind = 'short' AND target_id = p_short_id AND classifier_version >= 3
  ) THEN
    PERFORM public.paths_classify_short(p_short_id, false);
  END IF;

  SELECT * INTO t FROM public.path_content_tags
   WHERE kind = 'short' AND target_id = p_short_id;
  IF NOT FOUND OR t.country_id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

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

  IF v_path.id IS NULL THEN
    SELECT * INTO v_path
    FROM public.paths p
    WHERE p.status = 'active'
      AND p.destination_country_id = t.country_id
      AND t.intent_types IS NOT NULL
      AND p.type = ANY (t.intent_types)
      AND p.industry IS NULL
    ORDER BY
      (p.type = 'move_to_country')::int,
      p.type
    LIMIT 1;
    IF FOUND THEN v_match := 'intent_and_destination'; END IF;
  END IF;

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

  SELECT COALESCE(jsonb_agg(x ORDER BY x.position), '[]'::jsonb) INTO v_stages
  FROM (
    SELECT ps.slug, ps.title_pt, ps.title_en, ps.position
    FROM public.path_stages ps
    WHERE ps.path_id = v_path.id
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
    'match', v_match
  );
END;
$$;

REVOKE ALL ON FUNCTION public.paths_contextual_for_short(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_contextual_for_short(uuid) TO authenticated;
