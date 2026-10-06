-- Paths content tags: two REQUIRED fields when publishing a Short or a YouTube video post
-- (owner, 2026-10-06): hashtags ("#Portugal #emigrar #trabalho") and a direction phrase
-- ("de Angola para Portugal"). They exist so Paths can tell what a video is about and who
-- it is for, instead of guessing from a thin caption.
--
-- WHERE THE RULE LIVES. In the database, not in the screen: a Short is published by the
-- SECURITY DEFINER `shorts_publish`, and a YouTube post is inserted by the browser straight
-- into `posts` under RLS. Both paths go through the checks below, so no client — old app
-- version, script, direct REST call — can publish a video without them.
--
--   * `paths_clean_hashtags` — 1 to 10 tags of the author's own choosing (the screen only
--     SHOWS examples), each 2–30 letters/digits/"_"/inner "-" after the "#" is dropped,
--     de-duplicated without regard to case or accents.
--   * `paths_clean_route_phrase` — 5 to 120 characters, one line, no links, no markup.
--   * `paths_parse_route` — reads "de X para Y" (pt/en/es/fr markers) and resolves both
--     sides with paths_resolve_country, so a phrase in any of the four languages or with an
--     ISO code lands on the same countries. A side it cannot resolve stays NULL — the
--     phrase is still stored and still searchable as text.
--
-- WHAT IT FEEDS. The resolved destination and origin become the Short's / post's country
-- and origin in path_content_tags (the author's explicit country_id still wins), the tags
-- and the phrase join the classifier's text, the search projection (search_documents, so
-- the lexical and AI Search legs see them) and the Short hub's own caption terms.
--
-- Errors are raised as stable codes in the MESSAGE (paths_hashtags_required, …) so each
-- client translates them; ERRCODE 22023 (invalid_parameter_value) throughout.
--
-- Existing rows are untouched: the requirement applies to a video being published, and to
-- a post whose YouTube link or tags change. Nothing is backfilled.

-- ---------------------------------------------------------------------------
-- 1. Validation helpers (pure; IMMUTABLE where they read nothing).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_clean_hashtags(p_tags text[], p_required boolean DEFAULT true)
RETURNS text[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_out text[] := '{}';
  v_seen text[] := '{}';
  v_tag text;
  v_key text;
BEGIN
  IF p_tags IS NOT NULL AND cardinality(p_tags) > 50 THEN
    RAISE EXCEPTION 'paths_hashtags_too_many' USING ERRCODE = '22023';
  END IF;
  FOREACH v_tag IN ARRAY COALESCE(p_tags, '{}'::text[]) LOOP
    v_tag := btrim(regexp_replace(btrim(COALESCE(v_tag, '')), '^#+', ''));
    CONTINUE WHEN v_tag = '';
    -- Any word the author wants; letters (any language), digits, "_" and an inner "-".
    IF v_tag !~ '^[[:alnum:]_]([[:alnum:]_-]{0,28})[[:alnum:]_]$' THEN
      RAISE EXCEPTION 'paths_hashtags_invalid' USING ERRCODE = '22023';
    END IF;
    v_key := public.paths_normalize_text(v_tag);
    CONTINUE WHEN v_key = ANY (v_seen);
    v_seen := v_seen || v_key;
    v_out := v_out || v_tag;
  END LOOP;
  IF cardinality(v_out) > 10 THEN
    RAISE EXCEPTION 'paths_hashtags_too_many' USING ERRCODE = '22023';
  END IF;
  IF p_required AND cardinality(v_out) = 0 THEN
    RAISE EXCEPTION 'paths_hashtags_required' USING ERRCODE = '22023';
  END IF;
  RETURN v_out;
END;
$$;

CREATE OR REPLACE FUNCTION public.paths_clean_route_phrase(p_phrase text, p_required boolean DEFAULT true)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
  v text := btrim(regexp_replace(COALESCE(p_phrase, ''), '\s+', ' ', 'g'));
BEGIN
  IF v = '' THEN
    IF p_required THEN RAISE EXCEPTION 'paths_route_required' USING ERRCODE = '22023'; END IF;
    RETURN NULL;
  END IF;
  IF char_length(v) < 5 THEN
    RAISE EXCEPTION 'paths_route_too_short' USING ERRCODE = '22023';
  END IF;
  IF char_length(v) > 120 THEN
    RAISE EXCEPTION 'paths_route_too_long' USING ERRCODE = '22023';
  END IF;
  IF v ~ '[<>{}]' OR v ~* '(https?://|www\.)' OR v ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'paths_route_invalid' USING ERRCODE = '22023';
  END IF;
  RETURN v;
END;
$$;

-- "de Angola para Portugal" -> {origin, destination}. Splits on the FIRST destination
-- marker, strips the origin marker and articles, resolves each side.
CREATE OR REPLACE FUNCTION public.paths_parse_route(p_phrase text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_text text := ' ' || public.paths_normalize_text(btrim(regexp_replace(COALESCE(p_phrase, ''), '[.!?;:,]+', ' ', 'g'))) || ' ';
  v_sep text;
  v_pos integer;
  v_best_pos integer;
  v_best_sep text;
  v_left text;
  v_right text;
BEGIN
  v_text := regexp_replace(v_text, '\s+', ' ', 'g');
  FOREACH v_sep IN ARRAY ARRAY[' para ', ' pra ', ' rumo a ', ' to ', ' hacia ', ' vers ', ' ate '] LOOP
    v_pos := position(v_sep IN v_text);
    IF v_pos > 0 AND (v_best_pos IS NULL OR v_pos < v_best_pos) THEN
      v_best_pos := v_pos; v_best_sep := v_sep;
    END IF;
  END LOOP;

  IF v_best_pos IS NULL THEN
    -- No direction marker: the whole phrase may still name one place ("Portugal").
    RETURN jsonb_build_object('origin', NULL,
      'destination', public.paths_resolve_country(btrim(v_text)));
  END IF;

  v_left := btrim(substr(v_text, 1, v_best_pos));
  v_right := btrim(substr(v_text, v_best_pos + length(v_best_sep)));
  v_left := regexp_replace(v_left, '^(de|da|do|dos|das|desde|from|du|des|del|vindo de|saindo de|sair de)\s+', '');
  v_left := regexp_replace(v_left, '^(a|o|os|as|the|la|el|le|les)\s+', '');
  v_right := regexp_replace(v_right, '^(a|o|os|as|the|la|el|le|les|l)\s+', '');

  RETURN jsonb_build_object(
    'origin', public.paths_resolve_country(v_left),
    'destination', public.paths_resolve_country(v_right));
END;
$$;

REVOKE ALL ON FUNCTION public.paths_clean_hashtags(text[], boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.paths_clean_route_phrase(text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.paths_parse_route(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.paths_clean_hashtags(text[], boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.paths_clean_route_phrase(text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.paths_parse_route(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Columns. Table-level grants already cover new columns on posts; shorts has no client
--    write grant at all (only SELECT), so its new columns are written by shorts_publish only.
-- ---------------------------------------------------------------------------
ALTER TABLE public.shorts
  ADD COLUMN IF NOT EXISTS hashtags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS route_phrase text,
  ADD COLUMN IF NOT EXISTS route_origin_country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS route_destination_country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL;
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS hashtags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS route_phrase text,
  ADD COLUMN IF NOT EXISTS route_origin_country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS route_destination_country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL;

ALTER TABLE public.shorts ADD CONSTRAINT shorts_hashtags_bounded CHECK (cardinality(hashtags) <= 10) NOT VALID;
ALTER TABLE public.shorts ADD CONSTRAINT shorts_route_phrase_bounded CHECK (route_phrase IS NULL OR char_length(route_phrase) <= 120) NOT VALID;
ALTER TABLE public.posts ADD CONSTRAINT posts_hashtags_bounded CHECK (cardinality(hashtags) <= 10) NOT VALID;
ALTER TABLE public.posts ADD CONSTRAINT posts_route_phrase_bounded CHECK (route_phrase IS NULL OR char_length(route_phrase) <= 120) NOT VALID;

COMMENT ON COLUMN public.shorts.hashtags IS 'Required at publish (Paths): 1–10 tags, normalised by paths_clean_hashtags.';
COMMENT ON COLUMN public.shorts.route_phrase IS 'Required at publish (Paths): direction phrase, e.g. "de Angola para Portugal".';
COMMENT ON COLUMN public.posts.hashtags IS 'Required on YouTube video posts (Paths): 1–10 tags, normalised by paths_clean_hashtags.';
COMMENT ON COLUMN public.posts.route_phrase IS 'Required on YouTube video posts (Paths): direction phrase, e.g. "de Angola para Portugal".';

-- ---------------------------------------------------------------------------
-- 3. YouTube posts: enforced on the row itself. The browser writes posts directly, so this
--    BEFORE trigger is the control. Route country ids are ALWAYS recomputed from the
--    phrase; a value the client sends for them is overwritten.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_enforce_post_tags()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_video boolean := NEW.youtube_url IS NOT NULL AND btrim(NEW.youtube_url) <> '';
  v_route jsonb;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.youtube_url IS NOT DISTINCT FROM OLD.youtube_url
     AND NEW.hashtags IS NOT DISTINCT FROM OLD.hashtags
     AND NEW.route_phrase IS NOT DISTINCT FROM OLD.route_phrase
     AND NEW.route_origin_country_id IS NOT DISTINCT FROM OLD.route_origin_country_id
     AND NEW.route_destination_country_id IS NOT DISTINCT FROM OLD.route_destination_country_id THEN
    RETURN NEW; -- moderation, counters, edits of other fields: nothing to check
  END IF;

  -- A deleted country (FK SET NULL) is the only legitimate way the ids change alone.
  IF TG_OP = 'UPDATE' AND pg_trigger_depth() > 1
     AND NEW.route_phrase IS NOT DISTINCT FROM OLD.route_phrase THEN
    RETURN NEW;
  END IF;

  NEW.hashtags := public.paths_clean_hashtags(NEW.hashtags, v_video);
  NEW.route_phrase := public.paths_clean_route_phrase(NEW.route_phrase, v_video);
  IF NEW.route_phrase IS NULL THEN
    NEW.route_origin_country_id := NULL;
    NEW.route_destination_country_id := NULL;
  ELSE
    v_route := public.paths_parse_route(NEW.route_phrase);
    NEW.route_origin_country_id := NULLIF(v_route ->> 'origin', '')::uuid;
    NEW.route_destination_country_id := NULLIF(v_route ->> 'destination', '')::uuid;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.paths_enforce_post_tags() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS paths_enforce_post_tags_trg ON public.posts;
CREATE TRIGGER paths_enforce_post_tags_trg
  BEFORE INSERT OR UPDATE ON public.posts
  FOR EACH ROW EXECUTE FUNCTION public.paths_enforce_post_tags();

-- The post's Paths classification follows its tags at once (it is otherwise computed lazily
-- on first read, which would leave an older classification in place after a change).
CREATE OR REPLACE FUNCTION public.paths_reclassify_post_on_tags()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM public.paths_classify_post(NEW.id, true);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.paths_reclassify_post_on_tags() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS paths_reclassify_post_on_tags_trg ON public.posts;
CREATE TRIGGER paths_reclassify_post_on_tags_trg
  AFTER INSERT OR UPDATE OF hashtags, route_phrase, youtube_url ON public.posts
  FOR EACH ROW
  WHEN (NEW.youtube_url IS NOT NULL AND cardinality(NEW.hashtags) > 0)
  EXECUTE FUNCTION public.paths_reclassify_post_on_tags();

-- The search projection of a post now carries its tags; re-project when they change.
DROP TRIGGER IF EXISTS search_sync_posts ON public.posts;
CREATE TRIGGER search_sync_posts
  AFTER INSERT OR DELETE OR UPDATE OF title, content, image_url, status, moderated_at, hashtags, route_phrase
  ON public.posts FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

DROP TRIGGER IF EXISTS search_sync_shorts ON public.shorts;
CREATE TRIGGER search_sync_shorts
  AFTER INSERT OR DELETE OR UPDATE OF caption, category, language, country_id, status, moderation_status,
    visibility, deleted_at, published_at, hashtags, route_phrase
  ON public.shorts FOR EACH ROW EXECUTE FUNCTION public.search_sync_row();

-- ---------------------------------------------------------------------------
-- 4. shorts_publish: same contract plus the two required fields. The old six-argument
--    signature is DROPPED, not overloaded: an overload would let an old client publish
--    without tags. An old client now gets "paths_hashtags_required" (the new parameters
--    default to NULL), which it shows as an error until the page reloads.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.shorts_publish(uuid, text, text, uuid, text, text);

CREATE OR REPLACE FUNCTION public.shorts_publish(
  p_short_id uuid, p_caption text, p_category text, p_country_id uuid, p_visibility text, p_language text,
  p_hashtags text[] DEFAULT NULL, p_route_phrase text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_short public.shorts;
  v_settings public.shorts_settings;
  v_auto boolean;
  v_status text;
  v_moderation text;
  v_tags text[];
  v_route text;
  v_parsed jsonb;
BEGIN
  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Short not found.' USING ERRCODE = '42501'; END IF;

  v_settings := public.shorts_assert_can_publish(v_short.business_page_id);

  -- Idempotent: a retried publish returns the same answer instead of re-timestamping.
  IF v_short.status = 'published' THEN
    RETURN jsonb_build_object('success', true, 'duplicate', true, 'status', 'published');
  END IF;
  IF v_short.status <> 'ready' AND v_short.status <> 'moderation_pending' THEN
    RAISE EXCEPTION 'Short is not ready to publish.' USING ERRCODE = 'S0012';
  END IF;
  IF v_short.video_path IS NULL THEN
    RAISE EXCEPTION 'Short has no playable media.' USING ERRCODE = 'S0016';
  END IF;

  IF p_visibility NOT IN ('public', 'followers', 'private') THEN
    RAISE EXCEPTION 'Invalid visibility.' USING ERRCODE = 'S0017';
  END IF;
  IF p_caption IS NOT NULL AND char_length(p_caption) > v_settings.caption_max_chars THEN
    RAISE EXCEPTION 'Caption is too long.' USING ERRCODE = '22001';
  END IF;

  -- Required for every Short (Paths). Checked before anything is written.
  v_tags := public.paths_clean_hashtags(p_hashtags, true);
  v_route := public.paths_clean_route_phrase(p_route_phrase, true);
  v_parsed := public.paths_parse_route(v_route);

  v_auto := v_settings.auto_publish_after_moderation OR v_short.moderation_status = 'approved';

  IF v_auto THEN
    v_status := 'published';
    v_moderation := 'approved';
  ELSE
    v_status := 'moderation_pending';
    v_moderation := CASE WHEN v_short.moderation_status = 'pending' THEN 'pending'
                         ELSE v_short.moderation_status END;
  END IF;

  UPDATE public.shorts
     SET caption = p_caption,
         category = left(NULLIF(btrim(COALESCE(p_category, '')), ''), 100),
         language = left(NULLIF(btrim(COALESCE(p_language, '')), ''), 100),
         country_id = p_country_id,
         visibility = p_visibility,
         hashtags = v_tags,
         route_phrase = v_route,
         route_origin_country_id = NULLIF(v_parsed ->> 'origin', '')::uuid,
         route_destination_country_id = NULLIF(v_parsed ->> 'destination', '')::uuid,
         status = v_status,
         moderation_status = v_moderation,
         published_at = CASE WHEN v_status = 'published' THEN now() ELSE NULL END
   WHERE id = p_short_id;

  PERFORM public.shorts_audit('publish_requested', p_short_id, v_short.business_page_id,
    v_short.status, v_status, jsonb_build_object('visibility', p_visibility));

  -- The Paths classification reflects the tags from the first second the Short exists.
  PERFORM public.paths_classify_short(p_short_id, true);

  RETURN jsonb_build_object('success', true, 'status', v_status, 'moderation_status', v_moderation);
END;
$$;
REVOKE ALL ON FUNCTION public.shorts_publish(uuid, text, text, uuid, text, text, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shorts_publish(uuid, text, text, uuid, text, text, text[], text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Classifiers read the tags; the stated route beats text heuristics.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_classify_short(p_short_id uuid, p_force boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_classifier_version constant smallint := 4;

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
  -- Publisher prior: what the publishing page is about, kept apart from the content.
  v_pub_text text;
  v_pub_country uuid;
  v_pub_topics text[] := '{}';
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
    COALESCE(v_short.caption, '') || ' ' || COALESCE(v_short.category, '') || ' ' ||
    array_to_string(COALESCE(v_short.hashtags, '{}'::text[]), ' ') || ' ' || COALESCE(v_short.route_phrase, '')
  );

  IF v_short.business_page_id IS NOT NULL THEN
    -- Name and categories only — not the bio, which is long free text that would drown the
    -- few words that actually describe what the page does.
    SELECT public.paths_normalize_text(concat_ws(' ', b.business_name, b.name, b.category,
                                                 array_to_string(COALESCE(b.categories, '{}'::text[]), ' '))),
           b.country_id
      INTO v_pub_text, v_pub_country
      FROM public.business_profiles b
     WHERE b.id = v_short.business_page_id;
  END IF;

  FOR k IN
    SELECT * FROM public.path_keywords
    WHERE is_active
    ORDER BY weight DESC, keyword
  LOOP
    v_kw := public.paths_regex_quote(public.paths_normalize_text(k.keyword));

    -- Publisher prior: topics only. No intent, no country from text — the page's country
    -- comes from its structured column above.
    IF k.topic IS NOT NULL AND v_pub_text IS NOT NULL AND NOT (k.topic = ANY (v_pub_topics))
       AND v_pub_text ~ ('\m' || v_kw || '\M') THEN
      v_pub_topics := v_pub_topics || k.topic;
    END IF;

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
    immigration_stage, language, author_id, business_id, entity_created_at,
    publisher_topics, publisher_country_id,
    match_strength, classifier_version, classified_at
  )
  VALUES (
    'short', p_short_id, v_topics, v_intents,
    -- The direction phrase is the author stating the route: it beats any text heuristic,
    -- and only the explicit country_id beats it.
    COALESCE(v_short.country_id, v_short.route_destination_country_id, v_country_explicit, v_country_fallback),
    COALESCE(v_short.route_origin_country_id, v_origin), v_city, v_industry, v_stage,
    NULLIF(btrim(COALESCE(v_short.language, '')), ''),
    v_short.author_user_id, v_short.business_page_id, v_short.created_at,
    v_pub_topics, v_pub_country,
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
    language = EXCLUDED.language,
    author_id = EXCLUDED.author_id,
    business_id = EXCLUDED.business_id,
    entity_created_at = EXCLUDED.entity_created_at,
    publisher_topics = EXCLUDED.publisher_topics,
    publisher_country_id = EXCLUDED.publisher_country_id,
    match_strength = EXCLUDED.match_strength,
    classifier_version = EXCLUDED.classifier_version,
    classified_at = now();
END;
$$;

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
    COALESCE(v_post.content, '') || ' ' ||
    array_to_string(COALESCE(v_post.hashtags, '{}'::text[]), ' ') || ' ' ||
    COALESCE(v_post.route_phrase, '')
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
    COALESCE(v_post.route_destination_country_id, v_country_explicit, v_country_fallback),
    COALESCE(v_post.route_origin_country_id, v_origin), v_city, v_industry, v_stage,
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

-- ---------------------------------------------------------------------------
-- 6. The Short hub (20261005340000) reads the tags as caption terms and semantic query.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_cached_short_context(p_short_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  v_short public.shorts;
  t public.path_content_tags;
  v_dest uuid;
  v_dest_from text;
  v_dest_name text;
  v_origin_name text;
  v_topics text[];
  v_pub_topics text[];
  v_terms text[];
  v_basis text;
  v_query text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_short_id IS NULL THEN RETURN jsonb_build_object('found', false); END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.paths_enabled OR NOT s.contextual_paths_enabled THEN
    RETURN jsonb_build_object('found', false, 'reason', 'disabled');
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND
     OR v_short.status <> 'published'
     OR v_short.moderation_status <> 'approved'
     OR v_short.deleted_at IS NOT NULL
     OR v_short.visibility <> 'public' THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.path_content_tags
    WHERE kind = 'short' AND target_id = p_short_id AND classifier_version >= 4
  ) THEN
    PERFORM public.paths_classify_short(p_short_id, false);
  END IF;

  SELECT * INTO t FROM public.path_content_tags WHERE kind = 'short' AND target_id = p_short_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false, 'reason', 'unclassified'); END IF;

  v_topics := COALESCE(t.topics, '{}'::text[]);
  v_pub_topics := COALESCE(t.publisher_topics, '{}'::text[]);

  IF t.country_id IS NOT NULL THEN
    v_dest := t.country_id; v_dest_from := 'video';
  ELSIF t.publisher_country_id IS NOT NULL THEN
    v_dest := t.publisher_country_id; v_dest_from := 'publisher';
  END IF;
  IF v_dest IS NOT NULL THEN
    SELECT c.name INTO v_dest_name FROM public.countries c WHERE c.id = v_dest;
  END IF;
  IF t.origin_country_id IS NOT NULL THEN
    SELECT c.name INTO v_origin_name FROM public.countries c WHERE c.id = t.origin_country_id;
  END IF;

  v_basis := CASE
    WHEN t.country_id IS NOT NULL OR cardinality(v_topics) > 0 THEN 'video'
    WHEN v_dest IS NOT NULL OR cardinality(v_pub_topics) > 0 THEN 'publisher'
    ELSE 'popular'
  END;

  v_terms := public.paths_caption_terms(
    COALESCE(v_short.caption, '') || ' ' || COALESCE(v_short.category, '') || ' ' ||
      array_to_string(COALESCE(v_short.hashtags, '{}'::text[]), ' ') || ' ' || COALESCE(v_short.route_phrase, ''),
    CASE WHEN v_dest IS NULL THEN '{}'::text[] ELSE
      ARRAY(SELECT public.paths_normalize_text(k.keyword) FROM public.path_keywords k WHERE k.country_id = v_dest) END
  );

  -- The semantic query: only when the video itself carries meaning. A caption of one or
  -- two filler words would make the index return its nearest neighbours of nothing.
  IF cardinality(v_terms) >= 2 OR t.country_id IS NOT NULL OR cardinality(v_topics) > 0 THEN
    v_query := left(btrim(concat_ws(' ',
      public.search_doc_clip(COALESCE(v_short.caption, ''), 240),
      v_short.category,
      array_to_string(COALESCE(v_short.hashtags, '{}'::text[]), ' '),
      v_short.route_phrase,
      CASE WHEN t.country_id IS NOT NULL THEN v_dest_name END,
      array_to_string(v_topics, ' ')
    )), 400);
    IF length(v_query) < 4 THEN v_query := NULL; END IF;
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'v', 1,
    'basis', v_basis,
    'destination', CASE WHEN v_dest IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_dest, 'name', v_dest_name, 'from', v_dest_from,
      'iso2', (SELECT iso2 FROM public.path_country_codes WHERE country_id = v_dest)) END,
    'origin', CASE WHEN t.origin_country_id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', t.origin_country_id, 'name', v_origin_name,
      'iso2', (SELECT iso2 FROM public.path_country_codes WHERE country_id = t.origin_country_id)) END,
    'city', t.city,
    'topics', to_jsonb(v_topics),
    'publisher_topics', to_jsonb(v_pub_topics),
    'terms', to_jsonb(v_terms),
    'query', v_query
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_cached_short_context(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_cached_short_context(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_cached_short_hub(p_short_id uuid, p_semantic jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.paths_settings;
  v_short public.shorts;
  t public.path_content_tags;

  c_types constant text[] := ARRAY['job','business','service','accommodation','community_group',
                                   'blog_post','post','event','scholarship','short'];
  -- Types whose `country` column is the DESTINATION (a code or a name). community_group's
  -- is the ORIGIN of its members and is matched separately.
  c_struct_types constant text[] := ARRAY['job','accommodation','event','scholarship','short'];
  c_lex_types constant text[] := ARRAY['community_group','business','service','blog_post','post','short'];
  c_sem_floor constant numeric := 3.6;   -- of 8: a semantic hit alone counts as related above this

  v_dest uuid;
  v_dest_from text;
  v_dest_scale numeric := 1.0;
  v_dest_code text;
  v_dest_names text[] := '{}';
  v_dest_forms text[] := '{}';
  v_dest_tsq tsquery;
  v_origin uuid;
  v_origin_code text;
  v_city text;
  v_topics text[];
  v_pub_topics text[];
  v_eff_topics text[];
  v_topic_scale numeric := 1.0;
  v_basis text;
  v_terms text[];
  v_terms_tsq tsquery;
  v_sem_strong boolean := false;
  v_sections jsonb;
  v_publisher jsonb;
  v_path jsonb;
  v_name text;
  q tsquery;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_short_id IS NULL THEN RETURN jsonb_build_object('found', false); END IF;

  SELECT * INTO s FROM public.paths_settings WHERE id;
  IF NOT FOUND OR NOT s.paths_enabled OR NOT s.contextual_paths_enabled THEN
    RETURN jsonb_build_object('found', false, 'reason', 'disabled');
  END IF;

  SELECT * INTO v_short FROM public.shorts WHERE id = p_short_id;
  IF NOT FOUND
     OR v_short.status <> 'published'
     OR v_short.moderation_status <> 'approved'
     OR v_short.deleted_at IS NOT NULL
     OR v_short.visibility <> 'public' THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  SELECT * INTO t FROM public.path_content_tags WHERE kind = 'short' AND target_id = p_short_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('found', false, 'reason', 'unclassified'); END IF;

  -- ---- context ----------------------------------------------------------------------
  v_topics := COALESCE(t.topics, '{}'::text[]);
  v_pub_topics := COALESCE(t.publisher_topics, '{}'::text[]);
  v_city := NULLIF(btrim(COALESCE(t.city, '')), '');

  IF t.country_id IS NOT NULL THEN
    v_dest := t.country_id; v_dest_from := 'video';
  ELSIF t.publisher_country_id IS NOT NULL THEN
    v_dest := t.publisher_country_id; v_dest_from := 'publisher'; v_dest_scale := 0.7;
  END IF;

  IF cardinality(v_topics) > 0 THEN
    v_eff_topics := v_topics;
  ELSE
    v_eff_topics := v_pub_topics; v_topic_scale := 0.5;
  END IF;

  v_basis := CASE
    WHEN t.country_id IS NOT NULL OR cardinality(v_topics) > 0 THEN 'video'
    WHEN v_dest IS NOT NULL OR cardinality(v_pub_topics) > 0 THEN 'publisher'
    ELSE 'popular'
  END;

  IF v_dest IS NOT NULL THEN
    SELECT lower(pc.iso2) INTO v_dest_code FROM public.path_country_codes pc WHERE pc.country_id = v_dest;
    SELECT COALESCE(array_agg(DISTINCT f), '{}'::text[]) INTO v_dest_names
    FROM (
      SELECT public.paths_normalize_text(c.name::text) AS f FROM public.countries c WHERE c.id = v_dest
      UNION
      SELECT public.paths_normalize_text(k.keyword) FROM public.path_keywords k
       WHERE k.country_id = v_dest AND k.is_active
    ) x
    WHERE length(f) >= 3;
    v_dest_forms := v_dest_names || CASE WHEN v_dest_code IS NULL THEN '{}'::text[] ELSE ARRAY[v_dest_code] END;
    FOREACH v_name IN ARRAY v_dest_names LOOP
      q := phraseto_tsquery('simple', v_name);
      CONTINUE WHEN q IS NULL OR numnode(q) = 0;
      v_dest_tsq := CASE WHEN v_dest_tsq IS NULL THEN q ELSE v_dest_tsq || q END;
    END LOOP;
  END IF;

  v_origin := t.origin_country_id;
  IF v_origin IS NOT NULL THEN
    SELECT lower(pc.iso2) INTO v_origin_code FROM public.path_country_codes pc WHERE pc.country_id = v_origin;
  END IF;

  v_terms := public.paths_caption_terms(
    COALESCE(v_short.caption, '') || ' ' || COALESCE(v_short.category, '') || ' ' ||
      array_to_string(COALESCE(v_short.hashtags, '{}'::text[]), ' ') || ' ' || COALESCE(v_short.route_phrase, ''), v_dest_names);
  FOREACH v_name IN ARRAY v_terms LOOP
    q := plainto_tsquery('simple', v_name);
    CONTINUE WHEN q IS NULL OR numnode(q) = 0;
    v_terms_tsq := CASE WHEN v_terms_tsq IS NULL THEN q ELSE v_terms_tsq || q END;
  END LOOP;

  -- ---- the publishing page (public row only) ------------------------------------------
  IF v_short.business_page_id IS NOT NULL THEN
    SELECT jsonb_build_object(
             'id', b.id,
             'name', COALESCE(NULLIF(btrim(b.business_name), ''), b.name),
             'logo', b.logo_url,
             'category', COALESCE(b.category, b.categories[1]),
             'verified', COALESCE(b.is_verified, false),
             'link', '/specialists/' || b.id::text,
             'owner', b.owner_id)
      INTO v_publisher
      FROM public.business_profiles b
     WHERE b.id = v_short.business_page_id
       AND b.status = 'active'
       AND (b.deactivated_until IS NULL OR b.deactivated_until < now());
  END IF;

  -- ---- the Path (same rule as the contextual card) -----------------------------------
  v_path := public.paths_match_for_tags(t.country_id, t.intent_types, t.industry);

  -- ---- candidates → score → sections --------------------------------------------------
  WITH sem AS (
    SELECT (e ->> 't') AS entity_type, (e ->> 'id')::uuid AS entity_id,
           least(8, greatest(0, (e ->> 's')::numeric)) AS s, ord
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_semantic) = 'array' THEN p_semantic ELSE '[]'::jsonb END)
         WITH ORDINALITY AS x(e, ord)
    WHERE ord <= 40
      AND jsonb_typeof(e) = 'object'
      AND (e ->> 't') = ANY (c_types)
      AND (e ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      AND (e ->> 's') ~ '^[0-9]+(\.[0-9]+)?$'
  ),
  c_sem AS (
    SELECT entity_type, entity_id FROM sem
  ),
  c_dest_struct AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_struct_types) AS ty, unnest(v_dest_forms) AS f,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND public.paths_normalize_text(COALESCE(d.country, '')) = f
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 25
    ) d
    WHERE v_dest IS NOT NULL
  ),
  c_dest_lex AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_lex_types) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.lexeme @@ v_dest_tsq
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 40
    ) d
    WHERE v_dest_tsq IS NOT NULL
  ),
  c_biz AS (
    SELECT 'business'::text AS entity_type, b.id AS entity_id
    FROM public.business_profiles b
    WHERE v_dest IS NOT NULL AND b.country_id = v_dest AND b.status = 'active'
    ORDER BY b.is_verified DESC NULLS LAST, b.created_at DESC
    LIMIT 30
  ),
  c_biz_services AS (
    SELECT 'service'::text AS entity_type, sv.id AS entity_id
    FROM public.services sv
    JOIN public.business_profiles b ON b.id = sv.business_id
    WHERE v_dest IS NOT NULL AND b.country_id = v_dest AND b.status = 'active' AND sv.status = 'active'
    ORDER BY sv.created_at DESC
    LIMIT 30
  ),
  c_origin_groups AS (
    SELECT d.entity_type, d.entity_id
    FROM public.search_documents d
    WHERE v_origin_code IS NOT NULL
      AND d.entity_type = 'community_group'
      AND public.paths_normalize_text(COALESCE(d.country, '')) = v_origin_code
      AND d.deleted_at IS NULL AND d.visibility = 'public'
    ORDER BY d.source_created_at DESC
    LIMIT 20
  ),
  c_terms AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(c_types) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.lexeme @@ v_terms_tsq
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_created_at DESC
      LIMIT 20
    ) d
    WHERE v_terms_tsq IS NOT NULL
  ),
  affinity AS (
    -- Which document types a topic points at, and how strongly (0..2).
    SELECT a.topic, a.entity_type, a.w
    FROM (VALUES
      ('jobs','job',2.0), ('cv','job',2.0), ('interviews','job',2.0), ('salaries','job',2.0),
      ('jobs','business',0.5), ('salaries','blog_post',0.5),
      ('accommodation','accommodation',2.0), ('neighbourhoods','accommodation',2.0),
      ('contracts','accommodation',2.0), ('cost_of_living','accommodation',1.5),
      ('visa','business',2.0), ('visa','service',1.5), ('visa','blog_post',0.5),
      ('documents','business',2.0), ('documents','service',1.5), ('documents','blog_post',0.5),
      ('legal','business',2.0), ('legal','service',1.5),
      ('taxes','business',1.0), ('banking','business',1.0), ('health','business',1.0), ('health','blog_post',0.5),
      ('business','business',1.5), ('business','service',1.0),
      ('universities','scholarship',2.0), ('scholarships','scholarship',2.0), ('student_life','scholarship',1.5),
      ('universities','blog_post',0.5), ('scholarships','blog_post',0.5),
      ('community','community_group',2.0), ('culture','community_group',1.0), ('culture','event',1.5),
      ('language','community_group',1.0), ('language','service',1.0),
      ('community','event',1.5), ('getting_started','blog_post',1.0), ('getting_started','business',1.0),
      ('getting_started','community_group',0.5), ('travel','accommodation',1.0), ('travel','event',1.0),
      ('travel','business',1.0), ('transport','blog_post',0.5)
    ) AS a(topic, entity_type, w)
    WHERE a.topic = ANY (v_eff_topics)
  ),
  type_affinity AS (
    SELECT entity_type, least(2.0, max(w)) * v_topic_scale AS w FROM affinity GROUP BY entity_type
  ),
  c_topic_latest AS (
    -- Only when the video names no destination: the newest documents of the types the
    -- topics point at. With a destination these would fail the relation gate anyway.
    SELECT d.entity_type, d.entity_id
    FROM type_affinity ta,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ta.entity_type
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_updated_at DESC
      LIMIT 12
    ) d
    WHERE v_dest IS NULL AND ta.w > 0
  ),
  c_popular AS (
    SELECT d.entity_type, d.entity_id
    FROM unnest(ARRAY['job','business','accommodation','community_group','blog_post','event','scholarship','short']) AS ty,
    LATERAL (
      SELECT d.entity_type, d.entity_id
      FROM public.search_documents d
      WHERE d.entity_type = ty
        AND d.deleted_at IS NULL AND d.visibility = 'public'
      ORDER BY d.source_updated_at DESC
      LIMIT 6
    ) d
    WHERE v_basis = 'popular'
  ),
  cand AS (
    SELECT entity_type, entity_id FROM c_sem
    UNION SELECT entity_type, entity_id FROM c_dest_struct
    UNION SELECT entity_type, entity_id FROM c_dest_lex
    UNION SELECT entity_type, entity_id FROM c_biz
    UNION SELECT entity_type, entity_id FROM c_biz_services
    UNION SELECT entity_type, entity_id FROM c_origin_groups
    UNION SELECT entity_type, entity_id FROM c_terms
    UNION SELECT entity_type, entity_id FROM c_topic_latest
    UNION SELECT entity_type, entity_id FROM c_popular
  ),
  hydrated AS (
    SELECT d.entity_type, d.entity_id, d.owner_id, d.title, d.summary, d.category, d.country, d.city,
           d.thumbnail, d.link_path, d.source_created_at,
           public.paths_normalize_text(COALESCE(d.country, '')) AS country_norm,
           -- The country a structured-country document is about, in canonical form. For a
           -- group it is the members' ORIGIN, so it is not read as "about".
           CASE WHEN d.entity_type = ANY (c_struct_types) AND d.country IS NOT NULL
                THEN public.paths_resolve_country(d.country) END AS item_country,
           (v_dest IS NOT NULL AND d.entity_type = ANY (c_struct_types)
              AND public.paths_normalize_text(COALESCE(d.country, '')) = ANY (v_dest_forms)) AS dest_struct,
           -- Named anywhere in the indexed text …
           (v_dest_tsq IS NOT NULL AND d.lexeme @@ v_dest_tsq) AS dest_lex_any,
           -- … and named in the title or summary. A long article mentions many countries in
           -- passing; only the head of the document says what it is ABOUT.
           (v_dest_tsq IS NOT NULL
              AND to_tsvector('simple', d.title_norm || ' ' || public.paths_normalize_text(COALESCE(d.summary, ''))) @@ v_dest_tsq) AS dest_lex_head,
           (v_dest IS NOT NULL AND (
                 (d.entity_type = 'business' AND EXISTS (SELECT 1 FROM c_biz x WHERE x.entity_id = d.entity_id))
              OR (d.entity_type = 'service'  AND EXISTS (SELECT 1 FROM c_biz_services x WHERE x.entity_id = d.entity_id))
           )) AS biz_country,
           (v_origin_code IS NOT NULL AND d.entity_type = 'community_group'
              AND public.paths_normalize_text(COALESCE(d.country, '')) = v_origin_code) AS origin_match,
           (v_city IS NOT NULL AND public.paths_normalize_text(COALESCE(d.city, '')) = public.paths_normalize_text(v_city)) AS city_match,
           CASE WHEN v_terms_tsq IS NOT NULL THEN COALESCE(ts_rank_cd(d.lexeme, v_terms_tsq), 0) ELSE 0 END AS term_rank,
           (SELECT count(*) FROM unnest(v_terms) tm WHERE d.lexeme @@ plainto_tsquery('simple', tm)) AS term_hits,
           COALESCE((SELECT max(sm.s) FROM sem sm WHERE sm.entity_type = d.entity_type AND sm.entity_id = d.entity_id), 0) AS sem_s,
           COALESCE((SELECT ta.w FROM type_affinity ta WHERE ta.entity_type = d.entity_type), 0) AS affinity
    FROM cand c
    JOIN public.search_documents d ON d.entity_type = c.entity_type AND d.entity_id = c.entity_id
    WHERE d.deleted_at IS NULL
      AND d.visibility = 'public'
      AND d.entity_type = ANY (c_types)
      AND NOT (d.entity_type = 'short' AND d.entity_id = p_short_id)
      AND (d.entity_type <> 'business' OR v_short.business_page_id IS NULL OR d.entity_id <> v_short.business_page_id)
  ),
  judged AS (
    SELECT h.*,
      -- "About the destination": structurally, by location, or named in the head of the
      -- document. For short texts (a group's name, a specialist's page, a caption) any
      -- mention counts; for articles and posts only the head does.
      (h.dest_struct OR h.biz_country OR h.dest_lex_head
        OR (h.dest_lex_any AND h.entity_type NOT IN ('blog_post', 'post'))) AS dest_hit,
      -- A document that is plainly about ANOTHER country than the one the video names is
      -- not related to it, whatever words they share: a job in Angola is not "trabalho em
      -- Portugal". Only when the destination comes from the video itself — the publisher's
      -- location is a hint, not a statement.
      (v_dest_from = 'video' AND (
           (h.item_country IS NOT NULL AND h.item_country <> v_dest)
        OR (h.entity_type = 'community_group' AND NOT h.dest_lex_any)
      )) AS conflict
    FROM hydrated h
  ),
  scored AS (
    SELECT j.*,
      (CASE WHEN j.dest_struct THEN 3.0
            WHEN j.biz_country THEN 2.5
            WHEN j.entity_type = 'community_group' AND j.dest_lex_any THEN 3.0
            WHEN j.dest_lex_head THEN 2.0
            WHEN j.dest_lex_any THEN (CASE WHEN j.entity_type IN ('blog_post', 'post') THEN 0.8 ELSE 2.0 END)
            ELSE 0 END) * v_dest_scale
      + CASE WHEN j.origin_match THEN (CASE WHEN j.dest_hit THEN 1.5 ELSE 0.8 END) ELSE 0 END
      + CASE WHEN j.city_match THEN 1.0 ELSE 0 END
      + j.affinity
      + least(1.0, j.term_rank * 10) * 1.5
      + (j.sem_s / 8.0) * 3.0
      + 0.5 * exp(-ln(2) * greatest(0, extract(epoch FROM (now() - COALESCE(j.source_created_at, now()))) / 86400.0) / 90.0)
      AS score,
      (NOT j.conflict AND (
           j.dest_hit
        OR j.origin_match
        OR j.sem_s >= c_sem_floor
        -- Shared words: two of them when the video names a destination the document does
        -- not, one when there is no destination to disagree with.
        OR j.term_hits >= (CASE WHEN v_dest_from = 'video' THEN 2 ELSE 1 END)
        OR (j.affinity > 0 AND v_dest IS NULL)
      )) AS related,
      CASE WHEN j.dest_hit THEN 'destination'
           WHEN j.origin_match THEN 'origin'
           WHEN j.sem_s >= c_sem_floor THEN 'semantic'
           WHEN j.term_hits > 0 THEN 'terms'
           WHEN j.affinity > 0 THEN 'topic'
           ELSE 'popular' END AS why
    FROM judged j
  ),
  capped AS (
    SELECT sc.*,
           row_number() OVER (PARTITION BY sc.entity_type ORDER BY sc.score DESC, sc.source_created_at DESC, sc.entity_id) AS rn
    FROM scored sc
    WHERE (v_basis = 'popular' AND NOT sc.conflict) OR sc.related
  ),
  items AS (
    SELECT c.*
    FROM capped c
    WHERE c.rn <= CASE c.entity_type
      WHEN 'community_group' THEN 8
      WHEN 'job' THEN 4 WHEN 'business' THEN 4 WHEN 'accommodation' THEN 4
      WHEN 'blog_post' THEN 4 WHEN 'post' THEN 4 WHEN 'short' THEN 4
      WHEN 'service' THEN 3 WHEN 'event' THEN 3 WHEN 'scholarship' THEN 3
      ELSE 0 END
  ),
  sections AS (
    SELECT i.entity_type,
           max(i.score) AS top,
           jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             't', i.entity_type,
             'id', i.entity_id,
             'title', left(i.title, 140),
             'summary', NULLIF(left(btrim(regexp_replace(regexp_replace(
                 replace(replace(replace(COALESCE(i.summary, ''), '&nbsp;', ' '), '&amp;', '&'), '&quot;', '"'),
                 '<[^>]*>', ' ', 'g'), '\s+', ' ', 'g')), 140), ''),
             'category', NULLIF(left(i.category, 60), ''),
             -- For a group the stored country is its members' ORIGIN, so it is sent as
             -- `origin` (the code) and never as the place the group is about.
             'country', CASE WHEN i.item_country IS NOT NULL
                             THEN (SELECT c.name FROM public.countries c WHERE c.id = i.item_country) END,
             'city', NULLIF(left(i.city, 60), ''),
             'thumbnail', i.thumbnail,
             'link', i.link_path,
             'owner', i.owner_id,
             'why', i.why,
             'origin', CASE WHEN i.entity_type = 'community_group' THEN i.country_norm END,
             'created', i.source_created_at
           )) ORDER BY i.score DESC, i.source_created_at DESC, i.entity_id) AS items
    FROM items i
    GROUP BY i.entity_type
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('key', s2.entity_type, 'items', s2.items)
           ORDER BY s2.top DESC,
                    array_position(ARRAY['job','business','accommodation','community_group','blog_post',
                                         'service','event','scholarship','post','short'], s2.entity_type)),
         '[]'::jsonb)
    INTO v_sections
  FROM sections s2;

  -- A strong semantic hit is a relation to the video's meaning even when no keyword fired.
  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_semantic) = 'array' THEN p_semantic ELSE '[]'::jsonb END) e
    WHERE jsonb_typeof(e) = 'object'
      AND (e ->> 's') ~ '^[0-9]+(\.[0-9]+)?$'
      AND (e ->> 's')::numeric >= c_sem_floor
  ) INTO v_sem_strong;
  IF v_basis = 'popular' AND v_sem_strong AND v_sections <> '[]'::jsonb THEN v_basis := 'video'; END IF;

  RETURN jsonb_build_object(
    'found', true,
    'v', 1,
    'basis', v_basis,
    'short', jsonb_build_object('id', v_short.id, 'author', v_short.author_user_id),
    'context', jsonb_build_object(
      'destination', CASE WHEN v_dest IS NULL THEN NULL ELSE jsonb_build_object(
        'id', v_dest, 'name', (SELECT c.name FROM public.countries c WHERE c.id = v_dest),
        'iso2', upper(v_dest_code), 'from', v_dest_from, 'link', '/countries/' || v_dest::text) END,
      'origin', CASE WHEN v_origin IS NULL THEN NULL ELSE jsonb_build_object(
        'id', v_origin, 'name', (SELECT c.name FROM public.countries c WHERE c.id = v_origin),
        'iso2', upper(v_origin_code)) END,
      'city', v_city,
      'topics', to_jsonb(v_topics),
      'publisher_topics', to_jsonb(v_pub_topics)
    ),
    'path', v_path,
    'publisher', v_publisher,
    'sections', v_sections,
    'generated_at', now()
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_cached_short_hub(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_cached_short_hub(uuid, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Search projection: tags and route join the searchable text of posts and Shorts.
--    Live definition re-pulled before writing this file; only the two concat_ws lines
--    changed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_project_entity(p_entity_type text, p_entity_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_visible boolean := false;
  v_owner uuid;
  v_title text;
  v_summary text;
  v_extra text;
  v_category text;
  v_country text;
  v_city text;
  v_language text;
  v_thumb text;
  v_link text;
  v_created timestamptz;
  v_updated timestamptz;
BEGIN
  IF p_entity_id IS NULL THEN RETURN; END IF;

  -- Delegated: soft delete makes this branch's visibility rule non-trivial, and it is the
  -- one branch another team actively adds state columns to.
  IF p_entity_type = 'help_request' THEN
    PERFORM public.search_project_help_request(p_entity_id);
    RETURN;
  END IF;

  CASE p_entity_type
    WHEN 'profile' THEN
      SELECT p.id,
             NOT coalesce(p.is_banned, false)
               AND coalesce(p.status, 'active') = 'active'
               AND (p.deactivated_until IS NULL OR p.deactivated_until < now()),
             p.full_name, p.bio,
             concat_ws(' ', p.username, p.profession,
                       array_to_string(coalesce(p.interests, '{}'::text[]), ' '),
                       array_to_string(coalesce(p.spoken_languages, '{}'::text[]), ' ')),
             p.profession, coalesce(p.country, p.origin_country),
             coalesce(p.current_city, p.origin_city), p.preferred_language,
             p.avatar_url, '/profile/' || p.id::text, p.created_at, p.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_language, v_thumb, v_link, v_created, v_updated
        FROM public.profiles p WHERE p.id = p_entity_id;

    WHEN 'post' THEN
      SELECT p.author_id, p.status = 'approved',
             coalesce(nullif(btrim(p.title), ''), left(coalesce(p.content, ''), 120)),
             p.content,
             concat_ws(' ', left(coalesce(p.content, ''), 3000), 'publicacao publicacoes post conteudo content',
                       array_to_string(coalesce(p.hashtags, '{}'::text[]), ' '), p.route_phrase,
                       CASE WHEN p.youtube_url IS NOT NULL THEN 'video videos youtube' END,
                       CASE WHEN p.image_url IS NOT NULL AND p.youtube_url IS NULL
                            THEN 'foto imagem imagens photo image picture' END),
             p.image_url, '/post/' || p.id::text, p.created_at,
             coalesce(p.moderated_at, p.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.posts p WHERE p.id = p_entity_id;

    WHEN 'community_group' THEN
      SELECT g.created_by, true, g.name, g.description,
             concat_ws(' ', g.category, g.country_code), g.category, g.country_code,
             g.banner_url, '/chat-group/' || g.id::text, g.created_at, g.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_thumb, v_link, v_created, v_updated
        FROM public.community_groups g WHERE g.id = p_entity_id;

    WHEN 'business' THEN
      SELECT b.owner_id,
             b.status = 'active'
               AND (b.deactivated_until IS NULL OR b.deactivated_until < now()),
             coalesce(b.business_name, b.name), b.bio,
             concat_ws(' ', b.category, array_to_string(coalesce(b.categories, '{}'::text[]), ' '),
                       b.address, b.public_id),
             coalesce(b.category, b.categories[1]), b.address, b.logo_url,
             '/specialists/' || b.id::text, b.created_at, coalesce(b.updated_at, b.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_city,
             v_thumb, v_link, v_created, v_updated
        FROM public.business_profiles b WHERE b.id = p_entity_id;

    WHEN 'service' THEN
      SELECT b.owner_id, s.status = 'active',
             coalesce(nullif(btrim(s.title), ''), s.name), s.description, s.duration,
             '/specialists/' || coalesce(s.business_id::text, '') || '?tab=menu',
             s.created_at, coalesce(s.moderated_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_link, v_created, v_updated
        FROM public.services s
        LEFT JOIN public.business_profiles b ON b.id = s.business_id
       WHERE s.id = p_entity_id;

    WHEN 'job' THEN
      -- HIMMIH Talent: only open jobs of active organizations are visible.
      SELECT j.created_by, public.talent_job_publicly_open(j.organization_id, j.status, j.closes_at), j.title, j.description,
             concat_ws(' ', j.city, j.country_code, o.name), j.country_code, j.city,
             '/jobs/' || j.id::text, coalesce(j.published_at, j.created_at), j.updated_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_country, v_city,
             v_link, v_created, v_updated
        FROM public.talent_jobs j JOIN public.organizations o ON o.id = j.organization_id
       WHERE j.id = p_entity_id;

    WHEN 'accommodation' THEN
      SELECT a.owner_id, a.status = 'active', a.title, a.description,
             concat_ws(' ', a.property_type, a.location_city, a.location_country,
                       array_to_string(coalesce(a.amenities, '{}'::text[]), ' ')),
             a.property_type, a.location_country, a.location_city,
             (coalesce(a.images, '{}'::text[]))[1],
             '/accommodations/' || a.id::text, a.created_at,
             coalesce(a.moderated_at, a.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_thumb, v_link, v_created, v_updated
        FROM public.accommodations a WHERE a.id = p_entity_id;

    WHEN 'scholarship' THEN
      SELECT true, s.title, s.requirements,
             concat_ws(' ', s.provider, s.education_level, s.funding_type, s.country),
             s.education_level, s.country, '/statistics/' || s.id::text,
             s.created_at, s.created_at
        INTO v_visible, v_title, v_summary, v_extra, v_category, v_country, v_link,
             v_created, v_updated
        FROM public.scholarships s WHERE s.id = p_entity_id;

    WHEN 'event' THEN
      SELECT e.organizer_id, true, e.title, e.description,
             concat_ws(' ', e.category, e.venue_name, e.address, e.city, c.name),
             e.category, c.name, e.city, '/eventos/' || e.id::text,
             e.created_at, e.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_city, v_link, v_created, v_updated
        FROM public.events e
        LEFT JOIN public.countries c ON c.id = e.country_id
       WHERE e.id = p_entity_id;

    WHEN 'market_item' THEN
      SELECT m.seller_id, m.status = 'active', m.name, m.description, m.category,
             m.category, m.image, '/market/' || m.id::text, m.created_at,
             coalesce(m.updated_at, m.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.market_items m WHERE m.id = p_entity_id;

    WHEN 'short' THEN
      SELECT s.author_user_id,
             s.status = 'published' AND s.moderation_status = 'approved'
               AND s.deleted_at IS NULL AND s.visibility = 'public',
             coalesce(nullif(btrim(s.caption), ''), 'Short'), s.caption,
             concat_ws(' ', s.category, c.name, array_to_string(coalesce(s.hashtags, '{}'::text[]), ' '),
                       s.route_phrase, 'short shorts video vídeo vídeos reels curto'),
             s.category, c.name, s.language,
             '/shorts/' || s.id::text, s.created_at, coalesce(s.published_at, s.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_country,
             v_language, v_link, v_created, v_updated
        FROM public.shorts s
        LEFT JOIN public.countries c ON c.id = s.country_id
       WHERE s.id = p_entity_id;

    WHEN 'blog_post' THEN
      SELECT b.author_id, coalesce(b.is_published, false), b.title,
             coalesce(b.summary, left(coalesce(b.content, ''), 300)),
             concat_ws(' ', b.category, left(coalesce(b.content, ''), 3000), 'artigo article conteudo content'),
             b.category, b.cover_image,
             '/blog?slug=' || coalesce(b.slug, b.id::text), b.created_at, b.created_at
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_category, v_thumb,
             v_link, v_created, v_updated
        FROM public.blog_posts b WHERE b.id = p_entity_id;

    WHEN 'turismo_journey' THEN
      SELECT t.user_id, t.status = 'published', t.title, t.description, t.objective,
             t.media_url, '/turismo/jornada/' || t.id::text, t.created_at,
             coalesce(t.updated_at, t.created_at)
        INTO v_owner, v_visible, v_title, v_summary, v_extra, v_thumb, v_link,
             v_created, v_updated
        FROM public.turismo_journeys t WHERE t.id = p_entity_id;

    WHEN 'country' THEN
      SELECT true, c.name, c.name, '/countries/' || c.id::text
        INTO v_visible, v_title, v_country, v_link
        FROM public.countries c WHERE c.id = p_entity_id;

    ELSE
      RETURN;
  END CASE;

  IF NOT FOUND OR NOT coalesce(v_visible, false) THEN
    PERFORM public.search_doc_remove(p_entity_type, p_entity_id);
  ELSE
    PERFORM public.search_doc_upsert(
      p_entity_type, p_entity_id, v_owner, v_title, v_summary, v_extra,
      v_category, v_country, v_city, v_language, 'public', v_thumb, v_link,
      v_created, v_updated
    );
  END IF;
END;
$function$;
