-- Paths — give the classifier something to read.
--
-- THE PROBLEM THIS SOLVES, measured in production: of the platform's approved YouTube
-- posts, most carry no title and no body text — the author pasted an embed and nothing
-- else. The classifier reads title + content, so it matches nothing, the content graph
-- stays empty, no intent can ever accumulate, and no Path is ever reachable. That is the
-- real reason HIGH confidence is unattainable today, not the threshold value.
--
-- The fix is to fetch the video's own title from YouTube's public oEmbed endpoint (no API
-- key, no scraping, no download, nothing that touches the video itself) and let the
-- classifier read that too.
--
-- STORED IN A SIDECAR, NEVER IN posts.title. Writing a fetched title into someone's post
-- would silently rewrite user content and would be visible platform-wide. These columns
-- are Paths' own view of the video and are used only by classification, so the post the
-- author wrote stays exactly as they wrote it.
--
-- Postgres cannot make outbound HTTP requests here, so the fetch happens in the Worker
-- (POST /api/paths/enrich). This migration provides the two ends: what still needs
-- fetching, and where the result goes.

-- ---------------------------------------------------------------------------
-- 1. Sidecar metadata columns.
--
-- Safe to add: path_content_tags carries a TABLE-level SELECT grant, so new columns are
-- covered automatically and no deployed select('*') breaks.
-- ---------------------------------------------------------------------------
ALTER TABLE public.path_content_tags
  ADD COLUMN IF NOT EXISTS youtube_title text,
  ADD COLUMN IF NOT EXISTS youtube_author text,
  ADD COLUMN IF NOT EXISTS youtube_fetched_at timestamptz,
  -- Recorded so a permanently unavailable video (deleted, private, region-locked) is
  -- retried a few times and then left alone, rather than re-fetched on every pass.
  ADD COLUMN IF NOT EXISTS youtube_fetch_attempts smallint NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.path_content_tags.youtube_title IS
  'The video''s own title from YouTube oEmbed. Paths'' private view of the content — posts.title is never modified.';

CREATE INDEX IF NOT EXISTS path_content_tags_needs_fetch_idx
  ON public.path_content_tags (youtube_fetch_attempts)
  WHERE youtube_fetched_at IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Classifier v3 — reads the fetched title alongside the author's own text.
--
-- Everything else about it is unchanged from v2, including the destination/origin
-- preposition logic. Only the text it is given is wider.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_classify_post(p_post_id uuid, p_force boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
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
    WHERE post_id = p_post_id AND classifier_version >= v_classifier_version
  ) THEN
    RETURN;
  END IF;

  SELECT * INTO v_post FROM public.posts WHERE id = p_post_id;
  IF NOT FOUND THEN RETURN; END IF;

  -- The fetched title may not exist yet; COALESCE keeps this working either way, so
  -- classification never depends on enrichment having run.
  SELECT * INTO v_tags FROM public.path_content_tags WHERE post_id = p_post_id;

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

  -- Preserves the enrichment columns: this upsert must never blank a fetched title, or
  -- the next classification pass would lose the text it depends on.
  INSERT INTO public.path_content_tags AS t (
    post_id, topics, intent_types, country_id, origin_country_id, city, industry,
    immigration_stage, match_strength, classifier_version, classified_at
  )
  VALUES (
    p_post_id, v_topics, v_intents,
    COALESCE(v_country_explicit, v_country_fallback),
    v_origin, v_city, v_industry, v_stage,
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

-- ---------------------------------------------------------------------------
-- 3. What still needs fetching.
--
-- Returns the raw youtube_url rather than a parsed id: on this platform that column
-- holds a full <iframe> snippet, and the Worker already owns the extraction logic that
-- mirrors the client's getYouTubeId().
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_pending_enrichment(p_limit integer DEFAULT 25)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_rows jsonb;
BEGIN
  PERFORM public.paths_admin_guard();

  SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb), '[]'::jsonb) INTO v_rows
  FROM (
    SELECT p.id AS post_id, p.youtube_url
    FROM public.posts p
    LEFT JOIN public.path_content_tags t ON t.post_id = p.id
    WHERE p.youtube_url IS NOT NULL
      AND p.status = 'approved'
      AND (t.youtube_fetched_at IS NULL)
      -- Three strikes: a video that is deleted or private will never resolve, and
      -- retrying it forever would burn the whole batch budget on the same failures.
      AND COALESCE(t.youtube_fetch_attempts, 0) < 3
    ORDER BY p.created_at DESC
    LIMIT greatest(1, least(COALESCE(p_limit, 25), 50))
  ) x;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_pending_enrichment(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_pending_enrichment(integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Store what was fetched, then re-classify.
--
-- Every field is validated here rather than trusted: the payload has passed through the
-- Worker, but it originated at a third-party endpoint and is treated as untrusted input
-- all the same (§20).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_store_enrichment(p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  it jsonb;
  v_post uuid;
  v_title text;
  v_author text;
  v_ok boolean;
  v_stored integer := 0;
  v_failed integer := 0;
  v_seen integer := 0;
BEGIN
  PERFORM public.paths_admin_guard();

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'items must be a JSON array' USING ERRCODE = '22023';
  END IF;

  FOR it IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_seen := v_seen + 1;
    EXIT WHEN v_seen > 50;
    CONTINUE WHEN jsonb_typeof(it) <> 'object';

    BEGIN
      v_post := NULLIF(it->>'postId', '')::uuid;
    EXCEPTION WHEN others THEN v_post := NULL;
    END;
    CONTINUE WHEN v_post IS NULL;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM public.posts WHERE id = v_post);

    v_ok := COALESCE((it->>'ok')::boolean, false);
    -- Bounded hard: a hostile or malformed oEmbed response must not be able to write an
    -- unbounded string into the row the classifier reads.
    v_title  := NULLIF(btrim(left(COALESCE(it->>'title', ''), 300)), '');
    v_author := NULLIF(btrim(left(COALESCE(it->>'author', ''), 150)), '');

    IF v_ok AND v_title IS NOT NULL THEN
      INSERT INTO public.path_content_tags AS t (post_id, youtube_title, youtube_author, youtube_fetched_at)
      VALUES (v_post, v_title, v_author, now())
      ON CONFLICT (post_id) DO UPDATE SET
        youtube_title = EXCLUDED.youtube_title,
        youtube_author = EXCLUDED.youtube_author,
        youtube_fetched_at = now();
      -- Forced: the row already exists at this classifier version from the pre-enrichment
      -- pass, so without p_force it would decline to look at the new text.
      PERFORM public.paths_classify_post(v_post, true);
      v_stored := v_stored + 1;
    ELSE
      -- A failure still counts, so an unresolvable video eventually stops being retried.
      INSERT INTO public.path_content_tags AS t (post_id, youtube_fetch_attempts)
      VALUES (v_post, 1)
      ON CONFLICT (post_id) DO UPDATE SET
        youtube_fetch_attempts = t.youtube_fetch_attempts + 1;
      v_failed := v_failed + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('stored', v_stored, 'failed', v_failed);
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_store_enrichment(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_store_enrichment(jsonb) TO authenticated;

COMMENT ON FUNCTION public.paths_admin_store_enrichment(jsonb) IS
  'Persists YouTube oEmbed metadata into the Paths sidecar and re-classifies. Never writes to posts.title — the author''s own text is left untouched.';

-- ---------------------------------------------------------------------------
-- 5. Coverage now distinguishes "no text to read" from "text we could not match".
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_admin_content_coverage()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  s public.paths_settings;
  v_very_low integer; v_low integer; v_moderate integer; v_strong integer;
  v_totals jsonb; v_by_destination jsonb; v_by_topic jsonb; v_path_coverage jsonb;
BEGIN
  PERFORM public.paths_admin_guard();

  SELECT * INTO s FROM public.paths_settings WHERE id;
  v_very_low := public.paths_knob(s.coverage_thresholds, 'very_low', 1, 0, 10000)::integer;
  v_low      := public.paths_knob(s.coverage_thresholds, 'low', 3, 0, 10000)::integer;
  v_moderate := public.paths_knob(s.coverage_thresholds, 'moderate', 6, 0, 10000)::integer;
  v_strong   := public.paths_knob(s.coverage_thresholds, 'strong', 11, 0, 10000)::integer;

  SELECT jsonb_build_object(
    'total_videos', count(*),
    'classified', count(*) FILTER (WHERE t.post_id IS NOT NULL),
    'unclassified', count(*) FILTER (WHERE t.post_id IS NULL),
    'no_signal', count(*) FILTER (WHERE t.post_id IS NOT NULL AND t.match_strength = 0),
    'with_destination', count(*) FILTER (WHERE t.country_id IS NOT NULL),
    'with_intent', count(*) FILTER (WHERE t.intent_types IS NOT NULL AND array_length(t.intent_types, 1) > 0),
    -- The enrichment story: how many videos have any text at all to classify from, and
    -- how many are still waiting on a title fetch. Without this, "no_signal" conflates
    -- "we could not match the words" with "there were no words".
    'enriched', count(*) FILTER (WHERE t.youtube_title IS NOT NULL),
    'awaiting_enrichment', count(*) FILTER (
      WHERE t.youtube_fetched_at IS NULL AND COALESCE(t.youtube_fetch_attempts, 0) < 3),
    'enrichment_failed', count(*) FILTER (WHERE COALESCE(t.youtube_fetch_attempts, 0) >= 3),
    'no_text_at_all', count(*) FILTER (
      WHERE COALESCE(btrim(p.title), '') = ''
        AND COALESCE(btrim(p.content), '') = ''
        AND t.youtube_title IS NULL)
  ) INTO v_totals
  FROM public.posts p
  LEFT JOIN public.path_content_tags t ON t.post_id = p.id
  WHERE p.youtube_url IS NOT NULL AND p.status = 'approved';

  SELECT COALESCE(jsonb_agg(row_to_json(d)::jsonb ORDER BY d.total DESC), '[]'::jsonb)
  INTO v_by_destination
  FROM (
    SELECT
      c.name AS destination,
      count(*) AS total,
      count(*) FILTER (WHERE t.topics @> ARRAY['visa']) AS visa,
      count(*) FILTER (WHERE t.topics @> ARRAY['documents']) AS documents,
      count(*) FILTER (WHERE t.topics @> ARRAY['jobs'] OR t.topics @> ARRAY['cv']) AS work,
      count(*) FILTER (WHERE t.topics @> ARRAY['accommodation']) AS housing,
      count(*) FILTER (WHERE t.topics @> ARRAY['cost_of_living']) AS cost_of_living
    FROM public.path_content_tags t
    JOIN public.posts p ON p.id = t.post_id AND p.status = 'approved'
    JOIN public.countries c ON c.id = t.country_id
    GROUP BY c.name
    ORDER BY total DESC
    LIMIT 30
  ) d;

  SELECT COALESCE(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.videos DESC), '[]'::jsonb)
  INTO v_by_topic
  FROM (
    SELECT topic, count(*) AS videos
    FROM public.path_content_tags t
    JOIN public.posts p ON p.id = t.post_id AND p.status = 'approved',
         LATERAL unnest(t.topics) AS topic
    GROUP BY topic
  ) x;

  SELECT jsonb_build_object(
    'none',     count(*) FILTER (WHERE v = 0),
    'very_low', count(*) FILTER (WHERE v >= v_very_low AND v < v_low),
    'low',      count(*) FILTER (WHERE v >= v_low AND v < v_moderate),
    'moderate', count(*) FILTER (WHERE v >= v_moderate AND v < v_strong),
    'strong',   count(*) FILTER (WHERE v >= v_strong),
    'total_paths', count(*),
    'thresholds', jsonb_build_object(
      'very_low', v_very_low, 'low', v_low, 'moderate', v_moderate, 'strong', v_strong
    ),
    'weakest', COALESCE((
      SELECT jsonb_agg(row_to_json(w)::jsonb ORDER BY w.videos, w.title_pt)
      FROM (
        SELECT pp.slug, pp.title_pt, pp.type, cc.name AS destination, cnt.v AS videos
        FROM public.paths pp
        LEFT JOIN public.countries cc ON cc.id = pp.destination_country_id
        JOIN LATERAL (
          SELECT count(*) AS v
          FROM public.path_content_tags t2
          JOIN public.posts p2 ON p2.id = t2.post_id AND p2.status = 'approved'
          WHERE t2.country_id = pp.destination_country_id
            AND t2.topics && pp.topics
        ) cnt ON true
        WHERE pp.status = 'active'
        ORDER BY cnt.v, pp.title_pt
        LIMIT 15
      ) w
    ), '[]'::jsonb)
  ) INTO v_path_coverage
  FROM (
    SELECT (
      SELECT count(*)
      FROM public.path_content_tags t
      JOIN public.posts p ON p.id = t.post_id AND p.status = 'approved'
      WHERE t.country_id = pa.destination_country_id
        AND t.topics && pa.topics
    ) AS v
    FROM public.paths pa
    WHERE pa.status = 'active'
  ) counts;

  RETURN jsonb_build_object(
    'totals', v_totals,
    'by_destination', v_by_destination,
    'by_topic', v_by_topic,
    'path_coverage', v_path_coverage
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_admin_content_coverage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_admin_content_coverage() TO authenticated;
