-- Unified Personalization & Recommendation Engine — SURFACES AND ORCHESTRATOR.
--
-- Candidate generation -> ranking -> safety -> diversity, once per surface, plus one
-- dispatcher so no page has to invent its own personalization rules.
--
-- SECURITY, and this is the part that must not be got wrong: every function here is
-- SECURITY DEFINER, so RLS does NOT apply. Each one therefore forces the public-safe
-- subset explicitly, matching the live SELECT policies audited on 2026-09-05:
--
--   posts               status = 'approved'
--   business_profiles   status = 'active'   (and not deactivated)
--   services            status = 'active'   (and an active parent business)
--   accommodations      status = 'active'
--   blog_posts          is_published
--   turismo_posts       expires_at > now()  (+ status = 'ready' for quality)
--   community_groups    unrestricted SELECT
--   events              unrestricted SELECT
--   jobs                unrestricted SELECT
--   profiles            unrestricted SELECT (banned/deactivated excluded here anyway)
--
-- These are the SAME predicates get_cached_feed_page already relies on for the shared feed
-- cache. A recommender that widened them would leak moderated content through ranking,
-- which is exactly the failure §25 exists to prevent: safety belongs in candidate
-- eligibility, never in a frontend hide.
--
-- SHAPE. Every surface returns:
--   { surface, personalized, items: [ { id, score, reason, display } ] }
-- `reason` is a closed reason CODE (§27) — never prose, never a score breakdown, never
-- another user's name. `display` is the minimum needed to render a rail without a second
-- round trip; pages that already hold the data just consume the ordering (§31).
--
-- FALLBACK. When personalization is off — kill switch, rollout, user preference, or an
-- empty profile — each surface returns its ordinary quality/recency ordering rather than an
-- error or an empty list (§26, §38). Degraded, never broken. The v_personalized flag gates
-- only the interest terms; eligibility, trust and diversity always apply.

-- ---------------------------------------------------------------------------
-- 0. Shared predicates.
-- ---------------------------------------------------------------------------

-- Fatigue (§23): an entity shown repeatedly with zero engagement is rested for a cooldown.
-- Any engagement clears it — the cap exists to stop re-showing things nobody wants, not to
-- punish something someone actually used.
CREATE OR REPLACE FUNCTION public.rec_is_fatigued(
  p_user_id uuid, p_kind text, p_entity_id uuid,
  p_max_impressions integer, p_cooldown_hours integer
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.recommendation_exposures x
     WHERE x.user_id = p_user_id
       AND x.entity_kind = p_kind
       AND x.entity_id = p_entity_id
       AND x.engagements = 0
       AND x.impressions >= greatest(1, p_max_impressions)
       AND x.last_seen_at > now() - make_interval(hours => greatest(1, p_cooldown_hours))
  );
$function$;

REVOKE ALL ON FUNCTION public.rec_is_fatigued(uuid, text, uuid, integer, integer)
  FROM PUBLIC, anon, authenticated;

-- Negative feedback, applied identically on every surface (§28).
CREATE OR REPLACE FUNCTION public.rec_blocked(
  p_profile jsonb, p_user_id uuid, p_entity_id uuid,
  p_author uuid, p_country uuid, p_topics text[]
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT
    EXISTS (
      SELECT 1 FROM public.user_negative_feedback f
       WHERE f.user_id = p_user_id AND f.scope = 'entity'
         AND f.key = p_entity_id::text
         AND (f.expires_at IS NULL OR f.expires_at > now())
    )
    OR (p_author IS NOT NULL
        AND COALESCE(p_profile->'suppressedAuthors', '[]'::jsonb) @> to_jsonb(p_author::text))
    OR (p_country IS NOT NULL
        AND COALESCE(p_profile->'suppressedCountries', '[]'::jsonb) @> to_jsonb(p_country::text))
    -- Scoped to the topics THIS item carries, so dismissing "visa" cannot silently
    -- suppress an unrelated jobs post.
    OR EXISTS (
      SELECT 1 FROM unnest(COALESCE(p_topics, '{}'::text[])) t
       WHERE COALESCE(p_profile->'suppressedTopics', '[]'::jsonb) @> to_jsonb(t)
    );
$function$;

REVOKE ALL ON FUNCTION public.rec_blocked(jsonb, uuid, uuid, uuid, uuid, text[])
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. SPECIALISTS (§14).
--
-- Relevance to the viewer's destination and objective, plus verification and completeness.
-- Follower count contributes NOTHING: letting popularity dominate turns a directory of
-- immigration professionals into a directory of whoever arrived first, and a ranking must
-- never imply an endorsement the platform has not actually made.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_specialists(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_per_country integer;
  v_personalized boolean;
  v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'specialists', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_per_country := greatest(1, COALESCE((lim->>'max_per_country')::integer, 6));
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'specialists')::boolean, true);

  WITH candidates AS (
    SELECT b.id, b.business_name, b.name, b.logo_url, b.category, b.is_verified,
           b.public_id, b.country_id, b.owner_id, b.bio, b.created_at,
           t.topics AS topics, t.language AS lang,
           COALESCE(rv.avg_rating, 0) AS avg_rating, COALESCE(rv.n, 0) AS review_count
      FROM public.business_profiles b
      LEFT JOIN public.path_content_tags t ON t.kind = 'specialist' AND t.target_id = b.id
      LEFT JOIN LATERAL (
        SELECT avg(r.rating)::numeric AS avg_rating, count(*) AS n
          FROM public.reviews r WHERE r.business_id = b.id
      ) rv ON true
     WHERE b.status = 'active'
       AND (b.deactivated_until IS NULL OR b.deactivated_until < now())
     ORDER BY b.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_language', 1.5, 0, 20)
          * public.rec_dim_match(p, 'language', c.lang)
        ELSE 0 END)
      -- Trust and completeness apply whether or not personalization is on: they are
      -- properties of the listing, not of the viewer.
      + public.paths_knob(w, 'w_verified', 2.0, 0, 20) * (CASE WHEN c.is_verified THEN 1 ELSE 0 END)
      + public.paths_knob(w, 'w_completeness', 1.0, 0, 20)
        * ((CASE WHEN COALESCE(btrim(c.bio), '') <> '' THEN 0.34 ELSE 0 END)
         + (CASE WHEN c.logo_url IS NOT NULL THEN 0.33 ELSE 0 END)
         + (CASE WHEN c.category IS NOT NULL THEN 0.33 ELSE 0 END))
      -- Rating damped by review count, so one five-star review cannot outrank a real
      -- track record. Zero-review pages score 0 here rather than being penalised.
      + public.paths_knob(w, 'w_rating', 1.5, 0, 20)
        * (COALESCE(c.avg_rating, 0) / 5.0)
        * (c.review_count::numeric / (c.review_count + 3))
      + public.paths_knob(w, 'w_freshness', 0.5, 0, 20)
        * public.rec_freshness(c.created_at, 720) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.owner_id, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'specialist', c.id, v_fatigue, v_cooldown)
  ),
  ranked AS (
    SELECT sc.*, row_number() OVER (
             PARTITION BY COALESCE(sc.country_id, '00000000-0000-0000-0000-000000000000'::uuid)
             ORDER BY sc.score DESC, sc.created_at DESC) AS country_rank
      FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.diverse DESC, q.score DESC, q.created_at DESC),
                  '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'specialist', r.topics, r.country_id,
                                           r.owner_id, r.id, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'name', COALESCE(r.business_name, r.name), 'logoUrl', r.logo_url,
                 'category', r.category, 'isVerified', r.is_verified,
                 'publicId', r.public_id, 'countryId', r.country_id)
             ) AS obj,
             -- Diversity as a sort key, so a thin directory still fills the page.
             (r.country_rank <= v_per_country) AS diverse,
             r.score, r.created_at
        FROM ranked r
       ORDER BY diverse DESC, r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'specialists',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 2. SERVICES (§15).
--
-- Ranked independently of provider popularity, as required: a service is relevant because
-- it matches what the viewer is trying to do, not because its provider is well known.
-- Provider TRUST still counts — verification is a fact about the provider, not a
-- popularity contest.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_services(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_per_author integer;
  v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'services', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  -- Diversity by provider: one business must not fill a services rail.
  v_per_author := greatest(1, COALESCE((lim->>'max_per_author')::integer, 2));
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'services')::boolean, true);

  WITH candidates AS (
    SELECT sv.id, sv.title, sv.name, sv.price, sv.amount, sv.currency, sv.duration,
           sv.business_id, sv.created_at,
           b.business_name, b.logo_url, b.is_verified, b.owner_id, b.country_id,
           t.topics AS topics, t.language AS lang
      FROM public.services sv
      JOIN public.business_profiles b ON b.id = sv.business_id
      LEFT JOIN public.path_content_tags t ON t.kind = 'service' AND t.target_id = sv.id
     WHERE sv.status = 'active'
       AND b.status = 'active'
       AND (b.deactivated_until IS NULL OR b.deactivated_until < now())
     ORDER BY sv.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 3.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_language', 1.0, 0, 20)
          * public.rec_dim_match(p, 'language', c.lang)
        ELSE 0 END)
      + public.paths_knob(w, 'w_provider_trust', 2.0, 0, 20)
        * (CASE WHEN c.is_verified THEN 1 ELSE 0.35 END)
      + public.paths_knob(w, 'w_freshness', 1.0, 0, 20)
        * public.rec_freshness(c.created_at, 720) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.owner_id, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'service', c.id, v_fatigue, v_cooldown)
  ),
  ranked AS (
    SELECT sc.*, row_number() OVER (
             PARTITION BY sc.business_id ORDER BY sc.score DESC, sc.created_at DESC
           ) AS provider_rank
      FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.diverse DESC, q.score DESC, q.created_at DESC),
                  '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'service', r.topics, r.country_id,
                                           r.owner_id, r.business_id, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'title', COALESCE(r.title, r.name),
                 'price', COALESCE(r.price, r.amount), 'currency', r.currency,
                 'duration', r.duration, 'businessId', r.business_id,
                 'businessName', r.business_name, 'businessLogo', r.logo_url,
                 'isVerified', r.is_verified)
             ) AS obj,
             (r.provider_rank <= v_per_author) AS diverse,
             r.score, r.created_at
        FROM ranked r
       ORDER BY diverse DESC, r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'services',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3. COMMUNITIES (§16).
--
-- Activity, not size. A large dead group must not outrank a small live one, so member
-- count carries a deliberately small weight and recent posting activity carries a large
-- one. Groups the viewer already belongs to are excluded — they are not a discovery
-- opportunity, they are already in the nav.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_communities(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer;
  v_personalized boolean; v_items jsonb;
  v_joined uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'communities', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'communities')::boolean, true);

  SELECT COALESCE(array_agg(gm.group_id), '{}') INTO v_joined
    FROM public.group_members gm WHERE gm.user_id = v_uid;

  WITH candidates AS (
    SELECT g.id, g.name, g.description, g.flag, g.banner_url, g.color, g.category,
           g.country_code, g.created_by, g.created_at,
           COALESCE(g.members_count, g.member_count, 0) AS members,
           t.topics AS topics, t.country_id AS country_id,
           -- Activity: recent messages in this group's topics. This is what separates a
           -- living community from a dormant one, and it is the whole point of §16.
           COALESCE(act.recent, 0) AS recent_activity,
           -- Peers: people the viewer shares another group with who are also in this one.
           -- A count, never a list of names — §17 forbids exposing relationship data.
           COALESCE(peer.n, 0) AS peer_members
      FROM public.community_groups g
      LEFT JOIN public.path_content_tags t ON t.kind = 'community' AND t.target_id = g.id
      LEFT JOIN LATERAL (
        SELECT count(*) AS recent FROM public.group_members gm2
         WHERE gm2.group_id = g.id AND gm2.joined_at > now() - interval '30 days'
      ) act ON true
      LEFT JOIN LATERAL (
        SELECT count(DISTINCT gm3.user_id) AS n
          FROM public.group_members gm3
         WHERE gm3.group_id = g.id
           AND gm3.user_id <> v_uid
           AND EXISTS (
             SELECT 1 FROM public.group_members mine
              JOIN public.group_members theirs ON theirs.group_id = mine.group_id
             WHERE mine.user_id = v_uid AND theirs.user_id = gm3.user_id
           )
      ) peer ON true
     WHERE NOT (g.id = ANY (v_joined))
     ORDER BY COALESCE(g.members_count, g.member_count, 0) DESC, g.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 2.5, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_peer_membership', 3.0, 0, 20)
          * least(1.0, c.peer_members::numeric / 5.0)
        ELSE 0 END)
      + public.paths_knob(w, 'w_activity', 2.5, 0, 20)
        * least(1.0, c.recent_activity::numeric / 20.0)
      -- Size is a weak tiebreak, log-damped. Linear member count would make the biggest
      -- group win every slot forever, which is the failure mode §16 calls out by name.
      + public.paths_knob(w, 'w_size', 0.4, 0, 20)
        * least(1.0, (ln(1 + greatest(0, c.members)) / ln(1000))::numeric) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.created_by, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'community', c.id, v_fatigue, v_cooldown)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', CASE
                 WHEN v_personalized AND r.peer_members >= 2 THEN 'shared_community'
                 ELSE public.rec_reason(p, 'community', r.topics, r.country_id,
                                        r.created_by, NULL, false, NOT v_personalized)
               END,
               'display', jsonb_build_object(
                 'name', r.name, 'description', left(COALESCE(r.description, ''), 160),
                 'flag', r.flag, 'bannerUrl', r.banner_url, 'color', r.color,
                 'category', r.category, 'members', r.members)
             ) AS obj, r.score, r.created_at
        FROM scored r
       ORDER BY r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'communities',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. PEOPLE (§17).
--
-- PRIVACY IS THE HARD CONSTRAINT HERE, not the ranking. This platform has no user-to-user
-- follow table and no block table, so the only relationship signal available is shared
-- group membership — and even that is used as a COUNT, never as a list. No explanation
-- names another user, and nothing here reads messages, dating data or location history.
--
-- Deactivated, banned and self are excluded. Anyone the viewer has dismissed stays
-- dismissed permanently, because "don't suggest this person" is not a preference that
-- should quietly expire.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_people(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer;
  v_personalized boolean; v_items jsonb;
  v_profession text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'people', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'people')::boolean, true);
  v_profession := NULLIF(btrim(COALESCE(p->>'viewerProfession', '')), '');

  WITH candidates AS (
    SELECT pr.id, pr.full_name, pr.username, pr.avatar_url, pr.bio, pr.profession,
           pr.current_city, pr.country, pr.origin_country, pr.created_at,
           pr.spoken_languages, pr.interests,
           t.topics AS topics, t.country_id AS country_id,
           COALESCE(peer.n, 0) AS shared_groups
      FROM public.profiles pr
      LEFT JOIN public.path_content_tags t ON t.kind = 'profile' AND t.target_id = pr.id
      LEFT JOIN LATERAL (
        SELECT count(*) AS n
          FROM public.group_members mine
          JOIN public.group_members theirs ON theirs.group_id = mine.group_id
         WHERE mine.user_id = v_uid AND theirs.user_id = pr.id
      ) peer ON true
     WHERE pr.id <> v_uid
       AND NOT COALESCE(pr.is_banned, false)
       AND COALESCE(pr.status, 'active') = 'active'
       AND (pr.deactivated_until IS NULL OR pr.deactivated_until < now())
     ORDER BY pr.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_mutual_community', 3.0, 0, 20)
          * least(1.0, c.shared_groups::numeric / 3.0)
        + public.paths_knob(w, 'w_shared_interest', 2.0, 0, 20)
          * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_same_destination', 2.5, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_language', 1.5, 0, 20)
          * (CASE WHEN EXISTS (
                SELECT 1 FROM unnest(COALESCE(c.spoken_languages, '{}'::text[])) l
                 WHERE public.rec_dim_match(p, 'language', l) > 0
              ) THEN 1 ELSE 0 END)
        + public.paths_knob(w, 'w_profession', 1.5, 0, 20)
          * (CASE WHEN v_profession IS NOT NULL AND c.profession IS NOT NULL
                   AND public.paths_normalize_text(c.profession)
                     = public.paths_normalize_text(v_profession)
                  THEN 1 ELSE 0 END)
        ELSE 0 END)
      -- A profile with nothing on it is not a good suggestion regardless of match.
      + public.paths_knob(w, 'w_activity', 1.0, 0, 20)
        * ((CASE WHEN c.avatar_url IS NOT NULL THEN 0.5 ELSE 0 END)
         + (CASE WHEN COALESCE(btrim(c.bio), '') <> '' THEN 0.5 ELSE 0 END)) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.id, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'profile', c.id, v_fatigue, v_cooldown)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               -- 'shared_community' says "you are in similar communities". It never says
               -- WHICH, and never names anyone (§17, §27).
               'reason', CASE
                 WHEN v_personalized AND r.shared_groups >= 1 THEN 'shared_community'
                 ELSE public.rec_reason(p, 'profile', r.topics, r.country_id,
                                        NULL, NULL, false, NOT v_personalized)
               END,
               'display', jsonb_build_object(
                 'fullName', r.full_name, 'username', r.username,
                 'avatarUrl', r.avatar_url, 'profession', r.profession,
                 'currentCity', r.current_city, 'country', r.country)
             ) AS obj, r.score, r.created_at
        FROM scored r
       WHERE r.score > 0
       ORDER BY r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'people',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 5. JOBS.
--
-- Country dominates. A perfectly matched job in the wrong country is not a useful
-- recommendation to someone planning a move, so country carries the heaviest weight of
-- any surface here, and freshness matters more than on evergreen surfaces.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_jobs(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_hl numeric;
  v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'jobs', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_hl := public.paths_knob(w, 'freshness_half_life_hours', 168, 1, 100000);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'jobs')::boolean, true);

  WITH candidates AS (
    SELECT j.id, j.title, j.location, j.country, j.author_id, j.created_at,
           t.topics AS topics, t.country_id AS country_id, t.industry AS industry
      FROM public.jobs j
      LEFT JOIN public.path_content_tags t ON t.kind = 'job' AND t.target_id = j.id
     ORDER BY j.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 2.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.5, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_industry', 2.5, 0, 20)
          * public.rec_dim_match(p, 'industry', c.industry)
        ELSE 0 END)
      + public.paths_knob(w, 'w_freshness', 3.0, 0, 20)
        * public.rec_freshness(c.created_at, v_hl) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.author_id, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'job', c.id, v_fatigue, v_cooldown)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'job', r.topics, r.country_id,
                                           r.author_id, NULL, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'title', r.title, 'location', r.location, 'country', r.country,
                 'createdAt', r.created_at)
             ) AS obj, r.score, r.created_at
        FROM scored r
       ORDER BY r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'jobs',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 6. ACCOMMODATION.
--
-- Country and CITY both matter, and city matters a lot: "housing in Portugal" is a much
-- weaker match than "housing in Porto" for someone who has been reading about Porto.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_accommodation(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_hl numeric;
  v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'accommodation', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_hl := public.paths_knob(w, 'freshness_half_life_hours', 168, 1, 100000);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'accommodation')::boolean, true);

  WITH candidates AS (
    SELECT a.id, a.title, a.price, a.currency, a.location_city, a.location_country,
           a.property_type, a.rooms, a.images, a.owner_id, a.created_at,
           t.topics AS topics, t.country_id AS country_id, t.city AS city
      FROM public.accommodations a
      LEFT JOIN public.path_content_tags t ON t.kind = 'accommodation' AND t.target_id = a.id
     WHERE a.status = 'active'
     ORDER BY a.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 2.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.5, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_city', 3.0, 0, 20)
          * public.rec_dim_match(p, 'city', COALESCE(c.city, c.location_city))
        ELSE 0 END)
      + public.paths_knob(w, 'w_freshness', 2.5, 0, 20)
        * public.rec_freshness(c.created_at, v_hl) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.owner_id, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'accommodation', c.id, v_fatigue, v_cooldown)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'accommodation', r.topics, r.country_id,
                                           r.owner_id, NULL, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'title', r.title, 'price', r.price, 'currency', r.currency,
                 'city', r.location_city, 'country', r.location_country,
                 'propertyType', r.property_type, 'rooms', r.rooms,
                 'image', (CASE WHEN array_length(r.images, 1) > 0 THEN r.images[1] END))
             ) AS obj, r.score, r.created_at
        FROM scored r
       ORDER BY r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'accommodation',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 7. EVENTS.
--
-- Imminence replaces freshness: an event is more relevant as it approaches and worthless
-- once it has passed. Attending friends would be the strongest signal, but event_participants
-- visibility is permission-dependent (audited 2026-09-01), so it is deliberately NOT read
-- here — a recommendation must never become a side channel for who is going where.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_events(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer;
  v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'events', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'events')::boolean, true);

  WITH candidates AS (
    SELECT e.id, e.title, e.category, e.city, e.event_date, e.start_time,
           e.participant_count, e.max_participants, e.country_id, e.organizer_id,
           e.created_at, t.topics AS topics
      FROM public.events e
      LEFT JOIN public.path_content_tags t ON t.kind = 'event' AND t.target_id = e.id
     WHERE e.event_date >= current_date
     ORDER BY e.event_date ASC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 2.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_city', 3.0, 0, 20)
          * public.rec_dim_match(p, 'city', c.city)
        ELSE 0 END)
      -- Imminence: peaks within a fortnight, tails off beyond that. Something happening
      -- tomorrow is more actionable than the same event three months out.
      + public.paths_knob(w, 'w_imminence', 3.0, 0, 20)
        * (1.0 / (1.0 + greatest(0, (c.event_date - current_date))::numeric / 14.0)) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.organizer_id, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'event', c.id, v_fatigue, v_cooldown)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.event_date ASC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'event', r.topics, r.country_id,
                                           r.organizer_id, NULL, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'title', r.title, 'category', r.category, 'city', r.city,
                 'eventDate', r.event_date, 'startTime', r.start_time,
                 'participantCount', r.participant_count,
                 'maxParticipants', r.max_participants)
             ) AS obj, r.score, r.event_date
        FROM scored r
       ORDER BY r.score DESC, r.event_date ASC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'events',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 8. BLOG / informational content.
--
-- The long half-life is the point: a guide to residence permits does not go stale the way
-- a job posting does, so freshness is a tiebreak rather than a driver.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_blog(
  p_limit integer DEFAULT 12, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_hl numeric;
  v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'blog', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_hl := public.paths_knob(w, 'freshness_half_life_hours', 336, 1, 100000);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'blog')::boolean, true);

  WITH candidates AS (
    SELECT b.id, b.title, b.slug, b.summary, b.cover_image, b.category, b.read_time,
           b.is_news, b.author_id, b.created_at,
           t.topics AS topics, t.country_id AS country_id
      FROM public.blog_posts b
      LEFT JOIN public.path_content_tags t ON t.kind = 'blog' AND t.target_id = b.id
     WHERE b.is_published
       -- Seeded blog content on this platform is future-dated, and a future-dated row
       -- silently starves everything else out of a shared ordering. Excluded rather than
       -- ranked, which is the fix the news-centre work already had to make once.
       AND b.created_at <= now()
     ORDER BY b.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 2.5, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        ELSE 0 END)
      + public.paths_knob(w, 'w_freshness', 2.0, 0, 20)
        * public.rec_freshness(c.created_at, v_hl) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.author_id, c.country_id, c.topics)
       AND NOT public.rec_is_fatigued(v_uid, 'blog', c.id, v_fatigue, v_cooldown)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'blog', r.topics, r.country_id,
                                           r.author_id, NULL, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'title', r.title, 'slug', r.slug,
                 'summary', left(COALESCE(r.summary, ''), 200),
                 'coverImage', r.cover_image, 'category', r.category,
                 'readTime', r.read_time, 'isNews', r.is_news, 'createdAt', r.created_at)
             ) AS obj, r.score, r.created_at
        FROM scored r
       ORDER BY r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'blog',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 9. STORIES (§13).
--
-- Stories on this platform are turismo_posts: 24-hour, author-owned, no audience column —
-- visibility is simply "not expired", per the live policy. So there is no restricted
-- audience to leak, and the job here is ORDERING, not filtering.
--
-- Relationship first, by a wide margin. A story from someone the viewer actually interacts
-- with should outrank a better topic-matched stranger, because that is what a story IS.
-- Unseen beats seen, and freshness decays fast — an eight-hour half-life on a
-- twenty-four-hour object.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_surface_stories(
  p_limit integer DEFAULT 40
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 40), 100));
  v_hl numeric; v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'stories', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_hl := public.paths_knob(w, 'freshness_half_life_hours', 8, 1, 720);
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'stories')::boolean, true);

  WITH candidates AS (
    SELECT tp.id, tp.user_id, tp.media_url, tp.media_type, tp.poster_path,
           tp.description, tp.background_id, tp.created_at, tp.expires_at,
           t.topics AS topics, t.country_id AS country_id,
           -- Relationship strength, from what this platform actually has: shared groups,
           -- plus the viewer's own past engagement with this author's content. No message
           -- content is read, and no dating data is touched (§19, §34).
           COALESCE(peer.n, 0) AS shared_groups,
           COALESCE(hist.n, 0) AS past_engagement,
           EXISTS (
             SELECT 1 FROM public.recommendation_exposures x
              WHERE x.user_id = v_uid AND x.entity_kind = 'story' AND x.entity_id = tp.id
           ) AS already_seen
      FROM public.turismo_posts tp
      LEFT JOIN public.path_content_tags t ON t.kind = 'story' AND t.target_id = tp.id
      LEFT JOIN LATERAL (
        SELECT count(*) AS n
          FROM public.group_members mine
          JOIN public.group_members theirs ON theirs.group_id = mine.group_id
         WHERE mine.user_id = v_uid AND theirs.user_id = tp.user_id
      ) peer ON true
      LEFT JOIN LATERAL (
        SELECT count(*) AS n
          FROM public.path_signal_events e
         WHERE e.user_id = v_uid
           AND e.entity_kind = 'story'
           AND e.created_at > now() - interval '30 days'
           AND EXISTS (
             SELECT 1 FROM public.turismo_posts tp2
              WHERE tp2.id = e.entity_id AND tp2.user_id = tp.user_id
           )
      ) hist ON true
     WHERE tp.expires_at > now()
       AND tp.status = 'ready'
     ORDER BY tp.created_at DESC
     LIMIT 400
  ),
  scored AS (
    SELECT c.*,
      -- The viewer's own story always sorts first; every product on this platform shows it
      -- that way and a recommender must not quietly demote it.
      (CASE WHEN c.user_id = v_uid THEN 1000 ELSE 0 END)
      + (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_social', 6.0, 0, 30)
          * least(1.0, (c.shared_groups * 0.4 + c.past_engagement * 0.3))
        + public.paths_knob(w, 'w_interest', 1.5, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 1.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        ELSE 0 END)
      + public.paths_knob(w, 'w_freshness', 3.0, 0, 20)
        * public.rec_freshness(c.created_at, v_hl)
      - (CASE WHEN c.already_seen
              THEN public.paths_knob(w, 'penalty_seen', 4.0, 0, 20) ELSE 0 END) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.user_id, c.country_id, c.topics)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'userId', r.user_id,
               'reason', CASE
                 WHEN r.user_id = v_uid THEN 'own'
                 WHEN v_personalized AND (r.shared_groups > 0 OR r.past_engagement > 0)
                   THEN 'social'
                 ELSE public.rec_reason(p, 'story', r.topics, r.country_id,
                                        r.user_id, NULL, false, NOT v_personalized)
               END,
               'seen', r.already_seen
             ) AS obj, r.score, r.created_at
        FROM scored r
       ORDER BY r.score DESC, r.created_at DESC
       LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'stories',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 10. HOME FEED POSTS (§11).
--
-- Returns a RANKED ORDERING of post ids, not post bodies. Feed.tsx already knows how to
-- fetch and render a post; asking it to also accept a second, differently-shaped payload
-- would mean rebuilding the card layer for no benefit (§31). It takes this ordering and
-- renders with the components it already has.
--
-- The mix matters as much as the ranking here. A feed that is entirely recommendation-driven
-- stops being a social feed, so followed content is scored, not filtered, and the
-- diversity caps below stop any one author, topic or country from owning a page.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_feed_posts(
  p_limit integer DEFAULT 20, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 20), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 1000));
  v_pool integer; v_hl numeric;
  v_per_author integer; v_per_topic integer;
  v_personalized boolean; v_items jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'home_feed', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(50, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_hl := public.paths_knob(w, 'freshness_half_life_hours', 30, 1, 100000);
  v_per_author := greatest(1, COALESCE((lim->>'max_per_author')::integer, 2));
  v_per_topic := greatest(1, COALESCE((lim->>'max_per_topic')::integer, 3));
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'home_feed')::boolean, true);

  IF NOT v_personalized THEN
    -- Explicit, cheap fallback: the chronological ordering the feed has always had. Not an
    -- error, not an empty list — the same feed, just unranked.
    SELECT COALESCE(jsonb_agg(jsonb_build_object('id', x.id, 'score', 0, 'reason', 'recent')
                              ORDER BY x.created_at DESC), '[]'::jsonb)
      INTO v_items
      FROM (
        SELECT po.id, po.created_at FROM public.posts po
         WHERE po.status = 'approved' AND po.youtube_url IS NULL
         ORDER BY po.created_at DESC
         OFFSET v_offset LIMIT v_limit
      ) x;
    RETURN jsonb_build_object('surface', 'home_feed', 'personalized', false, 'items', v_items);
  END IF;

  WITH candidates AS (
    -- Candidate generation, bounded. Two pools: recent content, and content from pages the
    -- viewer follows. Ranking never sees the whole table (§9, §32).
    (SELECT po.id, po.author_id, po.business_id, po.created_at,
            po.likes_count, po.comments_count, po.reposts_count
       FROM public.posts po
      WHERE po.status = 'approved' AND po.youtube_url IS NULL
      ORDER BY po.created_at DESC
      LIMIT v_pool)
    UNION
    (SELECT po.id, po.author_id, po.business_id, po.created_at,
            po.likes_count, po.comments_count, po.reposts_count
       FROM public.posts po
      WHERE po.status = 'approved' AND po.youtube_url IS NULL
        AND po.business_id IS NOT NULL
        AND COALESCE(p->'followedBusinesses', '[]'::jsonb) @> to_jsonb(po.business_id::text)
      ORDER BY po.created_at DESC
      LIMIT 100)
  ),
  enriched AS (
    SELECT c.*,
           t.topics AS topics, t.country_id AS country_id,
           (c.business_id IS NOT NULL
            AND COALESCE(p->'followedBusinesses', '[]'::jsonb) @> to_jsonb(c.business_id::text)
           ) AS is_followed,
           EXISTS (
             SELECT 1 FROM public.recommendation_exposures x
              WHERE x.user_id = v_uid AND x.entity_kind = 'post' AND x.entity_id = c.id
           ) AS already_seen
      FROM candidates c
      LEFT JOIN public.path_content_tags t ON t.kind = 'post' AND t.target_id = c.id
  ),
  scored AS (
    SELECT e.*,
        public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, e.topics)
      + public.paths_knob(w, 'w_country', 2.0, 0, 20)
        * COALESCE((p->'country'->>e.country_id::text)::numeric, 0)
      + public.paths_knob(w, 'w_social', 3.5, 0, 20) * (CASE WHEN e.is_followed THEN 1 ELSE 0 END)
      -- Engagement, log-damped. Raw counts would let one viral post outrank everything
      -- forever; the log keeps it ahead without letting it own the feed.
      + public.paths_knob(w, 'w_quality', 1.5, 0, 20)
        * least(1.0, (ln(1 + greatest(0, COALESCE(e.likes_count, 0)
                                      + 2 * COALESCE(e.comments_count, 0)
                                      + 3 * COALESCE(e.reposts_count, 0))) / ln(100))::numeric)
      + public.paths_knob(w, 'w_freshness', 2.5, 0, 20)
        * public.rec_freshness(e.created_at, v_hl)
      -- Exploration (§22): a deterministic per-(viewer, post) jitter rather than random(),
      -- so the same page requested twice returns the same order. Unstable pagination
      -- duplicates content across pages, which is worse than a slightly stale ordering.
      + public.paths_knob(w, 'w_exploration', 0.8, 0, 20)
        * ((abs(hashtextextended(e.id::text || v_uid::text, 7)) % 1000)::numeric / 1000.0)
      - (CASE WHEN e.already_seen
              THEN public.paths_knob(w, 'penalty_seen', 2.5, 0, 20) ELSE 0 END) AS score
      FROM enriched e
     WHERE NOT public.rec_blocked(p, v_uid, e.id, e.author_id, e.country_id, e.topics)
  ),
  diversified AS (
    SELECT sc.*,
           row_number() OVER (PARTITION BY COALESCE(sc.business_id, sc.author_id)
                              ORDER BY sc.score DESC) AS author_rank,
           row_number() OVER (PARTITION BY COALESCE(sc.topics[1], '~none~')
                              ORDER BY sc.score DESC) AS topic_rank
      FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.diverse DESC, q.score DESC, q.created_at DESC),
                  '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', d.id, 'score', round(d.score::numeric, 4),
               'reason', public.rec_reason(p, 'post', d.topics, d.country_id,
                                           d.author_id, d.business_id, d.is_followed, false)
             ) AS obj,
             -- Diversity is a SORT KEY, not a filter. Items inside the per-author and
             -- per-topic caps come first in score order; everything else backfills behind
             -- them. A hard filter looks correct on a large corpus and silently starves the
             -- page on a small one — a 20-item request returning 6 posts because one author
             -- wrote most of them is a worse outcome than a slightly repetitive page.
             (d.author_rank <= v_per_author
              AND (d.topics IS NULL OR array_length(d.topics, 1) IS NULL
                   OR d.topic_rank <= v_per_topic)) AS diverse,
             d.score, d.created_at
        FROM diversified d
       ORDER BY diverse DESC, d.score DESC, d.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'home_feed',
                            'personalized', true, 'items', v_items);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 11. THE ORCHESTRATOR (§42).
--
-- One entry point. The implementation stays per-surface — a Story, a specialist and a job
-- have genuinely different objectives and forcing one formula on them would make all three
-- worse — but the CALLER does not need to know that, which is the actual requirement.
--
-- Opportunistic classification runs here with a tiny budget, so the content graph fills in
-- as surfaces are used rather than needing a cron job this instance cannot afford.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_recommend(
  p_surface text,
  p_limit integer DEFAULT 12,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_kind text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF NOT public.rec_rate_limit('rec_read', 120, 60) THEN
    RAISE EXCEPTION 'Too many requests. Please wait and try again.' USING ERRCODE = '53400';
  END IF;

  v_kind := CASE p_surface
    WHEN 'specialists' THEN 'specialist' WHEN 'services' THEN 'service'
    WHEN 'communities' THEN 'community' WHEN 'people' THEN 'profile'
    WHEN 'jobs' THEN 'job' WHEN 'accommodation' THEN 'accommodation'
    WHEN 'events' THEN 'event' WHEN 'blog' THEN 'blog'
    WHEN 'stories' THEN 'story' WHEN 'home_feed' THEN 'post' END;

  -- Budget of 3: enough to make progress on every request, small enough that a cold graph
  -- does not turn one page load into a classification job.
  IF v_kind IS NOT NULL AND v_kind NOT IN ('post', 'short') THEN
    PERFORM public.rec_classify_pending(v_kind, 3);
  END IF;

  RETURN CASE p_surface
    WHEN 'specialists'   THEN public.rec_surface_specialists(p_limit, p_offset)
    WHEN 'services'      THEN public.rec_surface_services(p_limit, p_offset)
    WHEN 'communities'   THEN public.rec_surface_communities(p_limit, p_offset)
    WHEN 'people'        THEN public.rec_surface_people(p_limit, p_offset)
    WHEN 'jobs'          THEN public.rec_surface_jobs(p_limit, p_offset)
    WHEN 'accommodation' THEN public.rec_surface_accommodation(p_limit, p_offset)
    WHEN 'events'        THEN public.rec_surface_events(p_limit, p_offset)
    WHEN 'blog'          THEN public.rec_surface_blog(p_limit, p_offset)
    WHEN 'stories'       THEN public.rec_surface_stories(p_limit)
    WHEN 'home_feed'     THEN public.rec_feed_posts(p_limit, p_offset)
    ELSE jsonb_build_object('surface', p_surface, 'personalized', false, 'items', '[]'::jsonb)
  END;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 12. Grants. Read surfaces are authenticated-only: anon has no DB access on this
--     platform at all, and personalization without an identity is meaningless anyway.
-- ---------------------------------------------------------------------------
DO $block$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'rec_surface_specialists(integer, integer)', 'rec_surface_services(integer, integer)',
    'rec_surface_communities(integer, integer)', 'rec_surface_people(integer, integer)',
    'rec_surface_jobs(integer, integer)', 'rec_surface_accommodation(integer, integer)',
    'rec_surface_events(integer, integer)', 'rec_surface_blog(integer, integer)',
    'rec_surface_stories(integer)', 'rec_feed_posts(integer, integer)',
    'rec_recommend(text, integer, integer)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END;
$block$;

COMMENT ON FUNCTION public.rec_recommend(text, integer, integer) IS
  'Single entry point for personalized recommendations across every surface. Delegates to per-surface ranking (they have different objectives and must not share one formula) and opportunistically fills the content graph. Degrades to a non-personalized ordering rather than failing.';
