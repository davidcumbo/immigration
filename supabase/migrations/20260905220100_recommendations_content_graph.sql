-- Unified Personalization & Recommendation Engine — CONTENT GRAPH, generalised.
--
-- path_content_tags already exists and already has the right key: (kind, target_id). It
-- was generalised from post_id when Paths was extended to Shorts. What it does NOT have is
-- any kind beyond 'post' and 'short', which is the single reason nothing on this platform
-- can be recommended across surfaces: a specialist, a community and a job are invisible to
-- the graph, so no amount of ranking can relate them to what someone watched.
--
-- This migration widens that graph to every recommendable entity, reusing the SAME
-- vocabulary table (path_keywords, 263 rows), the SAME normaliser, and the SAME
-- version-gated "classify once, persist, reuse" discipline.
--
-- Three pieces:
--   1. rec_resolve_country(text)  — several tables store country as free text (jobs.country,
--                                   accommodations.location_country, profiles.country).
--                                   One resolver so they all land on the same uuid.
--   2. rec_match_keywords(text)   — the keyword matcher, extracted so the classifier is one
--                                   implementation rather than one per entity kind. It is
--                                   the v3 logic from paths_classify_short, including the
--                                   destination-vs-origin marker heuristic.
--   3. rec_classify_entity(kind, id, force) + rec_classify_pending(kind, limit)
--
-- paths_classify_post and paths_classify_short are deliberately NOT rewritten to call the
-- shared matcher. They are live, their exact behaviour is asserted by
-- supabase/tests/paths_authorization.mjs, and the value of the refactor does not justify
-- the risk of changing the classification of already-classified content. New kinds use the
-- shared path; 'post' and 'short' delegate to the existing functions.

-- ---------------------------------------------------------------------------
-- 1. Widen the graph's vocabulary of kinds.
-- ---------------------------------------------------------------------------
ALTER TABLE public.path_content_tags DROP CONSTRAINT IF EXISTS path_content_tags_kind_check;
ALTER TABLE public.path_content_tags
  ADD CONSTRAINT path_content_tags_kind_check CHECK (kind IN (
    'post', 'short', 'story', 'profile', 'specialist', 'service',
    'community', 'job', 'accommodation', 'event', 'blog'
  ));

-- Author/provider, denormalised onto the tag row. Ranking needs "who made this" for the
-- per-creator diversity cap and for author-scoped negative feedback, and reaching back into
-- eleven different parent tables to answer that in a hot ranking query is exactly the join
-- explosion the brief warns against (§29).
ALTER TABLE public.path_content_tags
  ADD COLUMN IF NOT EXISTS author_id uuid,
  ADD COLUMN IF NOT EXISTS business_id uuid,
  -- Entity freshness, so ranking can decay without joining the parent.
  ADD COLUMN IF NOT EXISTS entity_created_at timestamptz;

-- The candidate-generation access pattern for every non-video surface: "entities of this
-- kind, matching these topics" and "...matching this country".
CREATE INDEX IF NOT EXISTS path_content_tags_kind_country_idx
  ON public.path_content_tags (kind, country_id)
  WHERE country_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS path_content_tags_kind_created_idx
  ON public.path_content_tags (kind, entity_created_at DESC);
CREATE INDEX IF NOT EXISTS path_content_tags_author_idx
  ON public.path_content_tags (author_id)
  WHERE author_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Country resolution from free text.
--
-- Accent- and case-insensitive against countries.name (105 rows, no code column on this
-- database). Returns NULL rather than guessing: a wrong country is worse than none,
-- because country is a near-deterministic filter on most surfaces.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_resolve_country(p_name text)
RETURNS uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT c.id
    FROM public.countries c
   WHERE p_name IS NOT NULL
     AND btrim(p_name) <> ''
     AND public.paths_normalize_text(c.name::text) = public.paths_normalize_text(btrim(p_name))
   LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.rec_resolve_country(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The shared keyword matcher.
--
-- Returns every dimension the text implies, as jsonb, so one implementation serves every
-- entity kind. Word-boundary matching against the accent-stripped, lowercased text — the
-- same rule the video classifier uses, so a phrase means the same thing everywhere.
--
-- Destination vs origin: "emigrar PARA Portugal" and "sair DE Portugal" both mention
-- Portugal but mean opposite things, and conflating them is how a recommender ends up
-- showing a Portuguese person content about moving to Portugal.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_match_keywords(p_text text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  c_dest_markers constant text :=
    '(para|pra|rumo a|ate|em|no|na|nos|nas|to|into|in|hacia|en|au|aux|vers)';
  c_origin_markers constant text :=
    '(de|da|do|dos|das|desde|from|vindo de|saindo de|sair de)';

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
  k record;
BEGIN
  v_text := public.paths_normalize_text(COALESCE(p_text, ''));
  IF btrim(v_text) = '' THEN
    RETURN jsonb_build_object('topics', '[]'::jsonb, 'intents', '[]'::jsonb, 'strength', 0);
  END IF;

  FOR k IN
    SELECT * FROM public.path_keywords WHERE is_active ORDER BY weight DESC, keyword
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

    IF v_text ~ ('\m' || c_dest_markers || '\s+' || v_kw || '\M') THEN
      v_country_explicit := COALESCE(v_country_explicit, k.country_id);
    ELSIF v_text ~ ('\m' || c_origin_markers || '\s+' || v_kw || '\M') THEN
      v_origin := COALESCE(v_origin, k.country_id);
    ELSE
      v_country_fallback := COALESCE(v_country_fallback, k.country_id);
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'topics',   to_jsonb(v_topics),
    'intents',  to_jsonb(v_intents),
    'country',  COALESCE(v_country_explicit, v_country_fallback),
    'origin',   v_origin,
    'city',     v_city,
    'industry', v_industry,
    'stage',    v_stage,
    'strength', least(v_strength, 999.99)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_match_keywords(text) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_match_keywords(text) IS
  'Deterministic keyword classification of arbitrary entity text against path_keywords. One implementation shared by every entity kind; distinguishes destination from origin so "moving to X" and "leaving X" are not the same signal.';

-- ---------------------------------------------------------------------------
-- 4. Classify one entity of any kind.
--
-- The per-kind knowledge — which columns hold the descriptive text, where the country
-- lives, who the author is, whether the row is even eligible to be recommended — is
-- confined to the CASE below. Everything downstream reads path_content_tags and never
-- needs to know that a "specialist" is a business_profiles row.
--
-- Idempotent and version-gated exactly like the video classifier: bumping
-- v_classifier_version is what triggers selective reclassification, never a full rebuild.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_classify_entity(
  p_kind text,
  p_id uuid,
  p_force boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_classifier_version constant smallint := 1;
  v_text text;
  v_country uuid;
  v_city text;
  v_language text;
  v_author uuid;
  v_business uuid;
  v_created timestamptz;
  v_found boolean := false;
  m jsonb;
BEGIN
  IF p_id IS NULL OR p_kind IS NULL THEN RETURN; END IF;

  -- Video keeps its own, more specialised classifiers (they read the author's explicit
  -- country tag and the YouTube enrichment fields). Delegate rather than duplicate.
  IF p_kind = 'post' THEN
    PERFORM public.paths_classify_post(p_id, COALESCE(p_force, false));
    RETURN;
  ELSIF p_kind = 'short' THEN
    PERFORM public.paths_classify_short(p_id, COALESCE(p_force, false));
    RETURN;
  END IF;

  IF p_kind NOT IN (
    'story', 'profile', 'specialist', 'service', 'community',
    'job', 'accommodation', 'event', 'blog'
  ) THEN
    RETURN;
  END IF;

  IF NOT COALESCE(p_force, false) AND EXISTS (
    SELECT 1 FROM public.path_content_tags
     WHERE kind = p_kind AND target_id = p_id
       AND classifier_version >= v_classifier_version
  ) THEN
    RETURN;
  END IF;

  -- ---- per-kind source extraction -------------------------------------------------
  IF p_kind = 'story' THEN
    SELECT COALESCE(t.description, ''), NULL::uuid, NULL::text, NULL::text,
           t.user_id, NULL::uuid, t.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.turismo_posts t WHERE t.id = p_id;

  ELSIF p_kind = 'profile' THEN
    -- A person is described by what they say about themselves plus the structured fields
    -- they filled in. Nothing sensitive is read: no email, no birth date, no location
    -- history — only the self-authored, already-public profile surface.
    SELECT concat_ws(' ', pr.bio, pr.profession, array_to_string(pr.interests, ' '),
                     pr.current_city, pr.country, pr.origin_country),
           public.rec_resolve_country(pr.country),
           NULLIF(btrim(COALESCE(pr.current_city, '')), ''),
           NULLIF(btrim(COALESCE(pr.language, '')), ''),
           pr.id, NULL::uuid, pr.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.profiles pr WHERE pr.id = p_id;

  ELSIF p_kind = 'specialist' THEN
    SELECT concat_ws(' ', b.business_name, b.name, b.bio, b.category,
                     array_to_string(b.categories, ' ')),
           b.country_id,
           NULL::text, NULL::text,
           b.owner_id, b.id, b.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.business_profiles b WHERE b.id = p_id;

  ELSIF p_kind = 'service' THEN
    SELECT concat_ws(' ', s.title, s.name, s.description,
                     b.category, array_to_string(b.categories, ' ')),
           b.country_id, NULL::text, NULL::text,
           b.owner_id, s.business_id, s.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.services s
      LEFT JOIN public.business_profiles b ON b.id = s.business_id
     WHERE s.id = p_id;

  ELSIF p_kind = 'community' THEN
    SELECT concat_ws(' ', g.name, g.description, g.category, g.country_code),
           public.rec_resolve_country(g.country_code),
           NULL::text, NULL::text,
           g.created_by, NULL::uuid, g.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.community_groups g WHERE g.id = p_id;

  ELSIF p_kind = 'job' THEN
    SELECT concat_ws(' ', j.title, j.description, j.location, j.country),
           public.rec_resolve_country(j.country),
           NULLIF(btrim(COALESCE(j.location, '')), ''), NULL::text,
           j.author_id, NULL::uuid, j.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.jobs j WHERE j.id = p_id;

  ELSIF p_kind = 'accommodation' THEN
    SELECT concat_ws(' ', a.title, a.description, a.property_type,
                     a.location_city, a.location_country),
           public.rec_resolve_country(a.location_country),
           NULLIF(btrim(COALESCE(a.location_city, '')), ''), NULL::text,
           a.owner_id, NULL::uuid, a.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.accommodations a WHERE a.id = p_id;

  ELSIF p_kind = 'event' THEN
    SELECT concat_ws(' ', e.title, e.description, e.category, e.city, e.venue_name),
           e.country_id,
           NULLIF(btrim(COALESCE(e.city, '')), ''), NULL::text,
           e.organizer_id, NULL::uuid, e.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.events e WHERE e.id = p_id;

  ELSIF p_kind = 'blog' THEN
    -- Only the summary and title are matched, not the full article body: a long article
    -- mentions many countries in passing and the body drowns the subject in noise.
    SELECT concat_ws(' ', bp.title, bp.summary, bp.category),
           NULL::uuid, NULL::text, NULL::text,
           bp.author_id, NULL::uuid, bp.created_at, true
      INTO v_text, v_country, v_city, v_language, v_author, v_business, v_created, v_found
      FROM public.blog_posts bp WHERE bp.id = p_id;
  END IF;

  IF NOT COALESCE(v_found, false) THEN RETURN; END IF;

  m := public.rec_match_keywords(v_text);

  INSERT INTO public.path_content_tags AS t (
    kind, target_id, topics, intent_types, country_id, origin_country_id,
    city, industry, immigration_stage, language,
    author_id, business_id, entity_created_at,
    match_strength, classifier_version, classified_at
  )
  VALUES (
    p_kind, p_id,
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(m->'topics', '[]'::jsonb))),
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(m->'intents', '[]'::jsonb))),
    -- A structured country column on the entity itself always beats a text heuristic.
    COALESCE(v_country, NULLIF(m->>'country', '')::uuid),
    NULLIF(m->>'origin', '')::uuid,
    COALESCE(v_city, m->>'city'),
    m->>'industry',
    m->>'stage',
    v_language,
    v_author, v_business, v_created,
    COALESCE((m->>'strength')::numeric, 0),
    v_classifier_version, now()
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
    match_strength = EXCLUDED.match_strength,
    classifier_version = EXCLUDED.classifier_version,
    classified_at = now();
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_classify_entity(text, uuid, boolean) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_classify_entity(text, uuid, boolean) IS
  'Classifies one entity of any recommendable kind into path_content_tags. The only place that knows which columns describe which entity; everything downstream reads the graph. Idempotent and version-gated.';

-- ---------------------------------------------------------------------------
-- 5. Opportunistic backfill.
--
-- Called with a small budget from the read path, exactly as paths_classify_pending is, so
-- the graph fills in as the platform is used. There is no cron job here on purpose: on this
-- instance pg_cron opens real client connections against a 60-connection ceiling.
--
-- Only ELIGIBLE rows are classified — an unapproved post or a suspended business is not
-- recommendable, so classifying it would just be work whose result can never be used.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_classify_pending(
  p_kind text,
  p_limit integer DEFAULT 10
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_id uuid;
  v_done integer := 0;
  v_budget integer := greatest(0, least(COALESCE(p_limit, 10), 50));
BEGIN
  IF v_budget = 0 OR p_kind IS NULL THEN RETURN 0; END IF;

  FOR v_id IN
    SELECT x.id FROM (
      SELECT s.id, s.created_at FROM public.turismo_posts s
       WHERE p_kind = 'story' AND s.status = 'ready' AND s.expires_at > now()
      UNION ALL
      SELECT b.id, b.created_at FROM public.business_profiles b
       WHERE p_kind = 'specialist' AND b.status = 'active'
      UNION ALL
      SELECT sv.id, sv.created_at FROM public.services sv
       WHERE p_kind = 'service' AND sv.status = 'active'
      UNION ALL
      SELECT g.id, g.created_at FROM public.community_groups g
       WHERE p_kind = 'community'
      UNION ALL
      SELECT j.id, j.created_at FROM public.jobs j
       WHERE p_kind = 'job'
      UNION ALL
      SELECT a.id, a.created_at FROM public.accommodations a
       WHERE p_kind = 'accommodation' AND a.status = 'active'
      UNION ALL
      SELECT e.id, e.created_at FROM public.events e
       WHERE p_kind = 'event' AND e.event_date >= current_date - 1
      UNION ALL
      SELECT bl.id, bl.created_at FROM public.blog_posts bl
       WHERE p_kind = 'blog' AND bl.is_published
      UNION ALL
      SELECT pr.id, pr.created_at FROM public.profiles pr
       WHERE p_kind = 'profile' AND NOT COALESCE(pr.is_banned, false)
         AND COALESCE(pr.status, 'active') = 'active'
    ) x
    LEFT JOIN public.path_content_tags t
      ON t.kind = p_kind AND t.target_id = x.id
    WHERE t.target_id IS NULL
    ORDER BY x.created_at DESC
    LIMIT v_budget
  LOOP
    PERFORM public.rec_classify_entity(p_kind, v_id, false);
    v_done := v_done + 1;
  END LOOP;

  RETURN v_done;
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_classify_pending(text, integer) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_classify_pending(text, integer) IS
  'Classifies a bounded batch of not-yet-classified, eligible entities of one kind. Called opportunistically from read paths with a small budget — deliberately not a cron job, because pg_cron on this instance competes for a 60-connection ceiling.';

-- ---------------------------------------------------------------------------
-- 6. Admin: reclassify everything of one kind (used after a vocabulary change).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_admin_reclassify(
  p_kind text,
  p_limit integer DEFAULT 50
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_id uuid;
  v_done integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  FOR v_id IN
    SELECT target_id FROM public.path_content_tags
     WHERE kind = p_kind
     ORDER BY classified_at ASC
     LIMIT greatest(1, least(COALESCE(p_limit, 50), 500))
  LOOP
    PERFORM public.rec_classify_entity(p_kind, v_id, true);
    v_done := v_done + 1;
  END LOOP;

  RETURN v_done;
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_admin_reclassify(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_admin_reclassify(text, integer) TO authenticated;
