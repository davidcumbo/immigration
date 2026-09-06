-- Hoist fatigue suppression for the four surfaces flagged for particular attention
-- (specialists, services, communities, people): the same pattern already applied to
-- blocking/muting and to the communities/people peer set. rec_is_fatigued() itself is
-- UNCHANGED and stays the definition every other surface (jobs, accommodation, events,
-- blog) continues to call per-candidate — this migration touches only the four call sites
-- named in the phase-3 brief, not the shared function.

CREATE OR REPLACE FUNCTION public.rec_surface_specialists(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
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
  v_fatigued uuid[];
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

  -- Hoisted once instead of one rec_is_fatigued() call per candidate: everything the
  -- check needs (user, kind, thresholds) is known before candidates exist.
  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'specialist' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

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
       AND c.id <> ALL (v_fatigued)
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
$function$
;

CREATE OR REPLACE FUNCTION public.rec_surface_services(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_per_author integer;
  v_personalized boolean; v_items jsonb;
  v_fatigued uuid[];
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

  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'service' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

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
       -- Already booked (approved or pending — a rejected booking never received the
       -- service, so it does not suppress). A one-off consultation the viewer already has
       -- an active booking for is not a useful "you might want this" suggestion; the
       -- entity can still surface through other surfaces (e.g. the specialist's own page).
       AND NOT EXISTS (
         SELECT 1 FROM public.bookings bk
          WHERE bk.service_id = sv.id AND bk.user_id = v_uid
            AND bk.status IN ('approved', 'pending')
       )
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
       AND c.id <> ALL (v_fatigued)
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
$function$
;

CREATE OR REPLACE FUNCTION public.rec_surface_communities(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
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
  v_peers uuid[];
  v_fatigued uuid[];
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

  -- Once, not per candidate.
  v_peers := public.rec_peer_user_ids(v_uid);

  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'community' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT g.id, g.name, g.description, g.flag, g.banner_url, g.color, g.category,
           g.country_code, g.created_by, g.created_at,
           COALESCE(g.members_count, g.member_count, 0) AS members,
           t.topics AS topics, t.country_id AS country_id,
           COALESCE(act.recent, 0) AS recent_activity,
           COALESCE(peer.n, 0) AS peer_members
      FROM public.community_groups g
      LEFT JOIN public.path_content_tags t ON t.kind = 'community' AND t.target_id = g.id
      LEFT JOIN LATERAL (
        SELECT count(*) AS recent FROM public.group_members gm2
         WHERE gm2.group_id = g.id AND gm2.joined_at > now() - interval '30 days'
      ) act ON true
      LEFT JOIN LATERAL (
        -- A plain membership test against the pre-resolved array. No correlated
        -- subquery, no second pass over group_members per row.
        SELECT count(*) AS n
          FROM public.group_members gm3
         WHERE gm3.group_id = g.id
           AND gm3.user_id = ANY (v_peers)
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
      + public.paths_knob(w, 'w_size', 0.4, 0, 20)
        * least(1.0, (ln(1 + greatest(0, c.members)) / ln(1000))::numeric) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.created_by, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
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
$function$
;

CREATE OR REPLACE FUNCTION public.rec_surface_people(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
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
  v_peers uuid[];
  v_fatigued uuid[];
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
  v_peers := public.rec_peer_user_ids(v_uid);

  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'profile' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT pr.id, pr.full_name, pr.username, pr.avatar_url, pr.bio, pr.profession,
           pr.current_city, pr.country, pr.origin_country, pr.created_at,
           pr.spoken_languages, pr.interests,
           t.topics AS topics, t.country_id AS country_id,
           -- Shared-group COUNT, never a list. §17 forbids exposing relationship data,
           -- and the reason code this feeds ('shared_community') names nobody.
           (SELECT count(*) FROM public.group_members gm
             WHERE gm.user_id = pr.id
               AND gm.group_id IN (SELECT group_id FROM public.group_members
                                    WHERE user_id = v_uid)) AS shared_groups,
           (pr.id = ANY (v_peers)) AS is_peer
      FROM public.profiles pr
      LEFT JOIN public.path_content_tags t ON t.kind = 'profile' AND t.target_id = pr.id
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
      + public.paths_knob(w, 'w_activity', 1.0, 0, 20)
        * ((CASE WHEN c.avatar_url IS NOT NULL THEN 0.5 ELSE 0 END)
         + (CASE WHEN COALESCE(btrim(c.bio), '') <> '' THEN 0.5 ELSE 0 END)) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.id, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.score DESC, q.created_at DESC), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', CASE
                 WHEN v_personalized AND r.is_peer THEN 'shared_community'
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
$function$
;

-- ---------------------------------------------------------------------------
-- Story reaction was already a recognised event TYPE (path_signal_events CHECK
-- constraint, RecEventType) but had no entry in event_weights, so it fell through to
-- paths_knob's default of 0 — reacting to a story contributed no interest evidence at
-- all. Weighted between video_save (6.0) and video_open (2.0): a reaction is a real,
-- deliberate act but a lighter signal than saving or completing.
-- ---------------------------------------------------------------------------
UPDATE public.recommendation_settings
   SET event_weights = event_weights || jsonb_build_object('story_reaction', 3.5)
 WHERE id;

-- ---------------------------------------------------------------------------
-- Home Feed sessions: staged rollout gate, same stable-hash pattern as
-- paths_is_enabled_for / rec_is_enabled_for. The master switch stays
-- surfaces.home_feed_sessions (still false); this adds the PERCENTAGE lever the brief
-- asks for (Stage A internal-only -> Stage B/C partial percentage -> Stage D 100%)
-- without introducing a second flag system.
-- ---------------------------------------------------------------------------
ALTER TABLE public.recommendation_settings
  ADD COLUMN IF NOT EXISTS home_feed_sessions_rollout_percent smallint NOT NULL DEFAULT 0
    CHECK (home_feed_sessions_rollout_percent BETWEEN 0 AND 100);

COMMENT ON COLUMN public.recommendation_settings.home_feed_sessions_rollout_percent IS
  'Stage B/C of the Home Feed sessions rollout: percentage of non-staff users bucketed in, evaluated against a stable hash of their id (see rec_home_feed_sessions_enabled_for). Stage A (staff-only) is surfaces.home_feed_sessions + staff_always_enabled, already true. Stage D is 100.';

CREATE OR REPLACE FUNCTION public.rec_home_feed_sessions_enabled_for(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  s public.recommendation_settings;
BEGIN
  IF p_user_id IS NULL THEN RETURN false; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  IF NOT FOUND THEN RETURN false; END IF;

  -- The master kill switch. Off means every viewer, including staff, gets the existing
  -- in-page reordering — this is the single rollback lever.
  IF NOT COALESCE((s.surfaces->>'home_feed_sessions')::boolean, false) THEN RETURN false; END IF;

  -- Stage A: dogfooding. Same convention as Paths/the base engine's staff_always_enabled.
  IF s.staff_always_enabled AND public.is_admin() THEN RETURN true; END IF;

  IF s.home_feed_sessions_rollout_percent >= 100 THEN RETURN true; END IF;
  IF s.home_feed_sessions_rollout_percent <= 0 THEN RETURN false; END IF;

  -- A distinct hash seed (11) from rec_is_enabled_for's (42), so a user's Home-Feed-
  -- sessions bucket and their overall-personalization bucket are independent — being in
  -- the 10% for one rollout must not correlate with being in the 10% for another.
  RETURN (abs(hashtextextended(p_user_id::text, 11)) % 100) < s.home_feed_sessions_rollout_percent;
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_home_feed_sessions_enabled_for(uuid) FROM PUBLIC, anon, authenticated;

-- rec_get_config() gains the one resolved boolean the client needs. Still no raw
-- percentages or weights leave the database — only what this viewer, specifically, gets.
CREATE OR REPLACE FUNCTION public.rec_get_config()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  prefs public.user_content_preferences;
  v_enabled boolean;
BEGIN
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('enabled', false, 'learning', false, 'surfaces', '{}'::jsonb,
                              'homeFeedSessions', false);
  END IF;

  v_enabled := public.rec_is_enabled_for(v_uid);
  prefs := public.rec_effective_preferences(v_uid);

  RETURN jsonb_build_object(
    'enabled', v_enabled AND prefs.personalized_recommendations,
    'learning', v_enabled AND s.learning_enabled AND prefs.use_activity,
    'personalizationAllowed', v_enabled,
    'surfaces', COALESCE(s.surfaces, '{}'::jsonb),
    'onboarded', prefs.onboarded_at IS NOT NULL,
    -- Resolved per-viewer, gated on personalization being on for them at all: sessions are
    -- a ranking mechanism and mean nothing for someone who opted out of personalization.
    'homeFeedSessions', v_enabled AND prefs.personalized_recommendations
                        AND public.rec_home_feed_sessions_enabled_for(v_uid)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_get_config() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_get_config() TO authenticated;
