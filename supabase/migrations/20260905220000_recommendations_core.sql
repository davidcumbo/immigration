-- Unified Personalization & Recommendation Engine — CORE SCHEMA.
--
-- This is deliberately NOT a new personalization system. HIMMIH already has one, built for
-- Paths (20260902120000_paths_core.sql), and it already got the hard parts right:
--
--   * a content graph as DATA        -> path_keywords -> path_content_tags(kind, target_id)
--   * an append-only behavioural log -> path_signal_events
--   * a decayed, confidence-gated
--     interest rollup                -> user_intent_scores
--   * ranking weights as data        -> paths_settings.scoring / .ranking / .thresholds
--   * amortised maintenance, no cron -> paths_recompute_intent, called from ingestion
--
-- What that layer does NOT have, and what this migration adds, is breadth:
--
--   1. It only understands VIDEO. path_content_tags covers kind='post'/'short'. Specialists,
--      services, communities, jobs, accommodation, events, blog and people are invisible to
--      the content graph, so nothing can be recommended across them.
--   2. Interest is keyed (intent_type, country) ONLY. There is no topic dimension, so
--      "interested in housing" cannot be expressed, and no short-term/long-term split, so a
--      weekend of browsing Canada is indistinguishable from a year-old plan.
--   3. There is no exposure ledger, so nothing can implement fatigue/repetition control.
--   4. There is no per-user negative feedback beyond a Path dismissal.
--   5. There are no explicit content preferences, and therefore no way to turn
--      personalization off.
--
-- So: five tables, one config singleton, and an extension of the EXISTING event log. The
-- log, the keyword vocabulary, the classifier, the intent rollup and the settings pattern
-- are all reused as-is.
--
-- GRANTS. This project has Supabase's ALTER DEFAULT PRIVILEGES granting ALL on new public
-- tables to anon AND authenticated, so `GRANT SELECT` restricts nothing on its own. Every
-- table below explicitly REVOKEs. Nothing here is client-writable: every write goes through
-- a SECURITY DEFINER RPC that derives the user from auth.uid().
--
-- CRON. The database is on a Micro instance where pg_cron opens real client connections
-- against a 60-connection ceiling, and an every-minute job once took the site down. Nothing
-- here schedules a job; decay, pruning and rollups are amortised inside the ingestion RPC,
-- exactly as Paths does.

-- ---------------------------------------------------------------------------
-- 0. Configuration singleton.
--
-- Separate from paths_settings on purpose. paths_settings owns the Paths product (its
-- rollout, its intent weights, its related-video rail) and the recommendation engine READS
-- those weights so the intent formula keeps one source of truth. This row owns what is new:
-- which surfaces are personalized, how the candidate mix is balanced, and the fatigue caps.
--
-- Consequence that matters operationally: turning Paths off must not turn recommendations
-- off, and vice versa. Two rows, two kill switches.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recommendation_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),

  -- Master switch. Off means every surface serves its pre-existing, non-personalized
  -- query — which is also the fallback path when anything else fails (§38).
  recommendations_enabled boolean NOT NULL DEFAULT true,
  -- Behavioural learning. Off means events are still accepted and discarded, so the client
  -- never has to branch and a re-enable does not need a client deploy.
  learning_enabled boolean NOT NULL DEFAULT true,
  rollout_percent smallint NOT NULL DEFAULT 100 CHECK (rollout_percent BETWEEN 0 AND 100),
  staff_always_enabled boolean NOT NULL DEFAULT true,

  -- Per-surface enablement, so a surface can be rolled back alone without a deploy.
  -- Unknown keys read as enabled; a surface is disabled only by an explicit false.
  surfaces jsonb NOT NULL DEFAULT jsonb_build_object(
    'home_feed', true, 'stories', true, 'shorts', true, 'people', true,
    'specialists', true, 'services', true, 'communities', true,
    'jobs', true, 'accommodation', true, 'events', true, 'blog', true
  ),

  -- Ranking weights, per surface. A Story, a specialist and a job have different
  -- objectives, so they deliberately do NOT share one formula (§10). Every consumer reads
  -- these through public.paths_knob(), which clamps.
  weights jsonb NOT NULL DEFAULT jsonb_build_object(
    'shared', jsonb_build_object(
      -- How the two timescales combine into one interest number (§6). Short-term is
      -- weighted lower than long-term per unit of score, but decays ~15x slower to zero,
      -- so recent behaviour still dominates in the days after it happens.
      'w_long', 1.0,
      'w_short', 0.8,
      -- Half-lives, in days. Immigration objectives move over months; session intent over
      -- days. These are the two numbers that make "recent" and "durable" different things.
      'long_half_life_days', 30.0,
      'short_half_life_days', 2.0,
      -- Per-event ceiling on how much any single dimension can gain, so one obsessive
      -- session cannot pin a topic at the top (§18).
      'max_gain_per_event', 8.0,
      'max_score', 100.0,
      -- Below this normalized interest a dimension is treated as noise and ignored, which
      -- is what stops a single stray click from steering a whole surface.
      'min_interest', 0.08
    ),
    'home_feed', jsonb_build_object(
      'w_interest', 3.0, 'w_country', 2.0, 'w_social', 3.5, 'w_quality', 1.5,
      'w_freshness', 2.5, 'freshness_half_life_hours', 30.0,
      'w_exploration', 0.8, 'penalty_seen', 2.5, 'penalty_author_repeat', 1.5,
      'penalty_topic_repeat', 1.0
    ),
    'stories', jsonb_build_object(
      -- Stories are a relationship surface first. Social affinity outweighs topic
      -- relevance by design: a friend's story beats a well-matched stranger's.
      'w_social', 6.0, 'w_interest', 1.5, 'w_country', 1.0, 'w_proximity', 1.0,
      'w_freshness', 3.0, 'freshness_half_life_hours', 8.0, 'penalty_seen', 4.0
    ),
    'people', jsonb_build_object(
      'w_mutual_community', 3.0, 'w_shared_interest', 2.0, 'w_same_destination', 2.5,
      'w_language', 1.5, 'w_profession', 1.5, 'w_activity', 1.0, 'penalty_seen', 2.0
    ),
    'specialists', jsonb_build_object(
      -- Deliberately NOT dominated by popularity (§14): verification and relevance to the
      -- viewer's destination outrank follower count, which contributes nothing here.
      'w_interest', 3.0, 'w_country', 4.0, 'w_language', 1.5, 'w_verified', 2.0,
      'w_completeness', 1.0, 'w_rating', 1.5, 'w_freshness', 0.5, 'penalty_seen', 2.0
    ),
    'services', jsonb_build_object(
      'w_interest', 3.0, 'w_country', 3.0, 'w_provider_trust', 2.0, 'w_language', 1.0,
      'w_freshness', 1.0, 'penalty_seen', 2.0
    ),
    'communities', jsonb_build_object(
      'w_interest', 2.5, 'w_country', 4.0, 'w_language', 1.5, 'w_peer_membership', 3.0,
      -- Activity, not size. A large dead group must not outrank a small live one (§16).
      'w_activity', 2.5, 'w_size', 0.4, 'penalty_seen', 2.0
    ),
    'jobs', jsonb_build_object(
      'w_interest', 2.0, 'w_country', 4.5, 'w_industry', 2.5, 'w_freshness', 3.0,
      'freshness_half_life_hours', 168.0, 'penalty_seen', 2.0
    ),
    'accommodation', jsonb_build_object(
      'w_interest', 2.0, 'w_country', 4.5, 'w_city', 3.0, 'w_freshness', 2.5,
      'freshness_half_life_hours', 168.0, 'penalty_seen', 2.0
    ),
    'events', jsonb_build_object(
      'w_interest', 2.0, 'w_country', 4.0, 'w_city', 3.0, 'w_social', 2.0,
      'w_imminence', 3.0, 'penalty_seen', 1.5
    ),
    'blog', jsonb_build_object(
      'w_interest', 3.0, 'w_country', 2.5, 'w_freshness', 2.0,
      'freshness_half_life_hours', 336.0, 'penalty_seen', 2.0
    )
  ),

  -- Candidate mix (§22). Starting hypotheses, not constants: they exist here as data
  -- precisely so they can be measured and changed without a deploy. Values are shares of
  -- one page and are renormalised by the caller, so they need not sum to exactly 1.
  mix jsonb NOT NULL DEFAULT jsonb_build_object(
    'personalized', 0.55,
    'social', 0.20,
    'discovery', 0.12,
    'trending', 0.08,
    'exploration', 0.05
  ),

  -- Hard limits. Ingestion clamps, fatigue caps, candidate pool sizes.
  limits jsonb NOT NULL DEFAULT jsonb_build_object(
    'max_events_per_batch', 40,
    'max_batches_per_minute', 12,
    'max_dwell_seconds', 3600,
    -- Candidate pool ceiling per source. Ranking never sees more than this many rows,
    -- which is what keeps a surface O(pool) instead of O(table) (§9, §32).
    'candidate_pool', 300,
    -- Fatigue (§23). After this many impressions with no engagement, an entity stops being
    -- recommended on that surface for cooldown_hours.
    'max_impressions_before_fatigue', 4,
    'fatigue_cooldown_hours', 72,
    -- Diversity caps applied per response.
    'max_per_author', 2,
    'max_per_topic', 3,
    'max_per_country', 6,
    -- Retention. Raw events older than this are pruned opportunistically; the rollups in
    -- user_affinity_scores are what survive, which is the whole point of having them.
    'event_retention_days', 120,
    'exposure_retention_days', 45,
    -- A dismissal ("not interested") lasts this long unless it is scope='entity',
    -- which is permanent.
    'negative_feedback_days', 120
  ),

  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.recommendation_settings IS
  'Single-row configuration for the recommendation engine: kill switches, per-surface enablement, per-surface ranking weights, candidate mix and hard limits. Data rather than code so ranking is tunable without a deploy. Never exposed raw to clients — rec_get_config() returns only the viewer-relevant subset.';

INSERT INTO public.recommendation_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 1. THE UNIFIED INTEREST PROFILE.
--
-- One row per (user, dimension, value). Generic on purpose: adding "profession" or
-- "immigration stage" as a ranking dimension is an INSERT of a different `dimension`
-- value, not a new table and not a schema change.
--
-- The two scores are the same evidence decayed at two different rates (§6). They are NOT
-- two separate accumulators fed by different events — that would let them disagree about
-- what happened. One event, one gain, two half-lives.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_affinity_scores (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  dimension text NOT NULL CHECK (dimension IN (
    'topic', 'country', 'city', 'intent', 'industry', 'language', 'stage', 'category'
  )),
  -- Normalised key. A uuid rendered as text for country/city-free dimensions, a lowercase
  -- slug otherwise. Text rather than a polymorphic FK because the dimensions genuinely
  -- reference different tables and some (topic, stage) reference none.
  value text NOT NULL CHECK (length(btrim(value)) BETWEEN 1 AND 80),

  long_score numeric(8,3) NOT NULL DEFAULT 0 CHECK (long_score >= 0),
  short_score numeric(8,3) NOT NULL DEFAULT 0 CHECK (short_score >= 0),

  signal_count integer NOT NULL DEFAULT 0 CHECK (signal_count >= 0),
  -- Distinct entities, not distinct events. Re-reading one post five times is one piece of
  -- evidence about a topic, not five (§5 "repeated meaningful interaction" is about
  -- distinct things, not repetition of one).
  entity_count integer NOT NULL DEFAULT 0 CHECK (entity_count >= 0),
  negative_count integer NOT NULL DEFAULT 0 CHECK (negative_count >= 0),

  first_signal_at timestamptz NOT NULL DEFAULT now(),
  last_signal_at timestamptz NOT NULL DEFAULT now(),
  -- Advanced on every decay pass so decay is applied lazily and exactly once, never
  -- compounded by two calls in the same second.
  decayed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (user_id, dimension, value)
);

-- The only access pattern that matters: "top values for this user in this dimension".
CREATE INDEX IF NOT EXISTS user_affinity_scores_rank_idx
  ON public.user_affinity_scores (user_id, dimension, long_score DESC);
CREATE INDEX IF NOT EXISTS user_affinity_scores_recent_idx
  ON public.user_affinity_scores (user_id, dimension, short_score DESC)
  WHERE short_score > 0;

COMMENT ON TABLE public.user_affinity_scores IS
  'Unified per-user interest profile across topics, countries, cities, intents, industries, languages and stages. long_score and short_score are the same evidence under two half-lives, so recent intent and durable interest stay distinguishable. Private: readable only by its owner, and only through rec_my_profile().';

-- ---------------------------------------------------------------------------
-- 2. EXPLICIT PREFERENCES (§2, §26).
--
-- The authoritative record of what the user SAID, kept separate from what they DID.
-- Merged with the behavioural profile at read time rather than copied into it, so editing
-- a preference takes effect immediately and can never be silently overwritten by decay.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_content_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,

  -- "Personalized recommendations: ON/OFF". Off means every surface falls back to its
  -- non-personalized query. The app stays fully usable (§26).
  personalized_recommendations boolean NOT NULL DEFAULT true,
  -- "Use my activity for recommendations: ON/OFF". Off means events are dropped at
  -- ingestion and the behavioural profile stops being updated; explicit preferences below
  -- still work, so personalization degrades rather than dying.
  use_activity boolean NOT NULL DEFAULT true,

  -- Stated destination(s). The single most useful explicit signal on this platform and the
  -- backbone of cold start (§3) — a brand new account with one destination selected can
  -- already be served well.
  destination_country_ids uuid[] NOT NULL DEFAULT '{}',
  destination_cities text[] NOT NULL DEFAULT '{}',
  topics text[] NOT NULL DEFAULT '{}',
  -- Objectives, from the same closed vocabulary as user_intent_scores.intent_type.
  goals text[] NOT NULL DEFAULT '{}',
  languages text[] NOT NULL DEFAULT '{}',

  -- Whether the onboarding prompt has been answered, so it can be shown once and then
  -- left alone. Personalization never requires this to be true (§3).
  onboarded_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Bounded so a client cannot store an unbounded array in a row every ranking read loads.
  CONSTRAINT user_content_preferences_bounds CHECK (
    array_length(destination_country_ids, 1) IS NULL OR array_length(destination_country_ids, 1) <= 10
  ),
  CONSTRAINT user_content_preferences_city_bounds CHECK (
    array_length(destination_cities, 1) IS NULL OR array_length(destination_cities, 1) <= 10
  ),
  CONSTRAINT user_content_preferences_topic_bounds CHECK (
    array_length(topics, 1) IS NULL OR array_length(topics, 1) <= 30
  ),
  CONSTRAINT user_content_preferences_goal_bounds CHECK (
    array_length(goals, 1) IS NULL OR array_length(goals, 1) <= 10
  ),
  CONSTRAINT user_content_preferences_language_bounds CHECK (
    array_length(languages, 1) IS NULL OR array_length(languages, 1) <= 10
  )
);

COMMENT ON TABLE public.user_content_preferences IS
  'What the user explicitly chose: personalization switches, destinations, topics, goals and languages. Kept separate from the behavioural profile and merged at read time, so an edit takes effect at once and decay can never overwrite a stated preference.';

-- ---------------------------------------------------------------------------
-- 3. NEGATIVE FEEDBACK (§28).
--
-- Scoped rather than global, because "not interested" means different things: this exact
-- item, this creator, this country, or this topic. Collapsing them into one would make
-- hiding a single bad post silently suppress an entire country.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_negative_feedback (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('entity', 'author', 'country', 'topic')),
  -- uuid-as-text for entity/author/country, a slug for topic. Not an FK: the target can be
  -- any of eleven tables, and a dismissal should survive the target being deleted.
  key text NOT NULL CHECK (length(btrim(key)) BETWEEN 1 AND 80),
  -- Which kind of thing was dismissed, when scope='entity'. Lets an entity dismissal be
  -- applied to the right surface without parsing the key.
  entity_kind text CHECK (entity_kind IS NULL OR entity_kind IN (
    'post', 'short', 'story', 'profile', 'specialist', 'service',
    'community', 'job', 'accommodation', 'event', 'blog'
  )),
  -- Optional and never required from the user (§28).
  reason text CHECK (reason IS NULL OR reason IN (
    'not_interested_topic', 'less_from_creator', 'less_from_country',
    'already_seen', 'not_relevant', 'other'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- NULL means permanent. Entity dismissals are permanent (you do not want that post
  -- back); broader scopes expire, because tastes change and a permanent country-wide
  -- suppression from one bad afternoon is a trap.
  expires_at timestamptz,

  PRIMARY KEY (user_id, scope, key)
);

-- No partial predicate on expires_at: now() is not IMMUTABLE and cannot appear in an index
-- predicate. Expiry is applied in the query instead; the table is small per user, so the
-- (user_id, scope) prefix is the part that matters.
CREATE INDEX IF NOT EXISTS user_negative_feedback_active_idx
  ON public.user_negative_feedback (user_id, scope);

COMMENT ON TABLE public.user_negative_feedback IS
  'Scoped "not interested" signals. Entity dismissals are permanent; author/country/topic dismissals expire, so one bad session cannot suppress a whole subject forever.';

-- ---------------------------------------------------------------------------
-- 4. EXPOSURE LEDGER (§23).
--
-- A rollup, not a log. One row per (user, entity) with counters, so repetition control is
-- an index lookup rather than a scan of the raw event history — and so the table's size is
-- bounded by distinct things seen rather than by times seen.
--
-- Rows are pruned opportunistically by the ingestion RPC using exposure_retention_days.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recommendation_exposures (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  entity_kind text NOT NULL CHECK (entity_kind IN (
    'post', 'short', 'story', 'profile', 'specialist', 'service',
    'community', 'job', 'accommodation', 'event', 'blog'
  )),
  entity_id uuid NOT NULL,

  impressions integer NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  -- Any engagement at all. An entity that was opened is not "fatigued" by its impressions:
  -- the point of the cap is to stop showing things nobody engages with, not to punish
  -- something someone actually used.
  engagements integer NOT NULL DEFAULT 0 CHECK (engagements >= 0),

  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (user_id, entity_kind, entity_id)
);

-- Supports both the per-surface fatigue filter and the retention prune.
CREATE INDEX IF NOT EXISTS recommendation_exposures_recent_idx
  ON public.recommendation_exposures (user_id, entity_kind, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS recommendation_exposures_prune_idx
  ON public.recommendation_exposures (last_seen_at);

COMMENT ON TABLE public.recommendation_exposures IS
  'Bounded per-(user, entity) impression rollup driving repetition and fatigue control. A rollup rather than a log: size grows with distinct entities seen, not with views, and old rows are pruned opportunistically from the ingestion RPC.';

-- ---------------------------------------------------------------------------
-- 5. RATE LIMIT COUNTERS.
--
-- Deny-all by design, exactly like shorts_rate_limits: RLS on, no policy, no grants. Only
-- rec_rate_limit() (SECURITY DEFINER, runs as owner) can touch it, so it fails closed
-- twice over. The advisor's rls_enabled_no_policy notice on this table is expected.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recommendation_rate_limits (
  actor_id uuid NOT NULL,
  action text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  PRIMARY KEY (actor_id, action, window_start)
);

COMMENT ON TABLE public.recommendation_rate_limits IS
  'RPC-only abuse counters for recommendation event ingestion. Intentionally has RLS enabled with no policy AND no role grants: nothing outside a SECURITY DEFINER function may read or write it.';

-- ---------------------------------------------------------------------------
-- 6. Extend the EXISTING behavioural log rather than adding a second one.
--
-- path_signal_events already has the shape (user, event_type, when, where, watch depth),
-- the indexes, the RLS and the ingestion discipline. What it lacks is a way to say "this
-- event was about a community" — it can only reference a post.
--
-- Three nullable columns and a widened CHECK. Existing rows and existing callers are
-- unaffected: post_id stays, and every current event type stays valid.
--
-- Safe to ALTER: this table has no SELECT grant to anon or authenticated at all (see the
-- paths_core grants block), so adding a column cannot narrow a column-level grant.
-- ---------------------------------------------------------------------------
ALTER TABLE public.path_signal_events
  ADD COLUMN IF NOT EXISTS entity_kind text,
  ADD COLUMN IF NOT EXISTS entity_id uuid,
  -- The topic this event spoke to, resolved at ingestion from the content graph. Denormal-
  -- ised on purpose: recomputing it later would require re-reading the entity, which may
  -- by then be deleted.
  ADD COLUMN IF NOT EXISTS topic text;

DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.path_signal_events'::regclass
      AND conname = 'path_signal_events_entity_kind_check'
  ) THEN
    ALTER TABLE public.path_signal_events
      ADD CONSTRAINT path_signal_events_entity_kind_check CHECK (
        entity_kind IS NULL OR entity_kind IN (
          'post', 'short', 'story', 'profile', 'specialist', 'service',
          'community', 'job', 'accommodation', 'event', 'blog'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.path_signal_events'::regclass
      AND conname = 'path_signal_events_topic_check'
  ) THEN
    ALTER TABLE public.path_signal_events
      ADD CONSTRAINT path_signal_events_topic_check CHECK (
        topic IS NULL OR length(btrim(topic)) BETWEEN 1 AND 60
      );
  END IF;
END;
$block$;

-- Widen the event vocabulary. The existing values are all preserved verbatim; the new ones
-- are the cross-surface events the engine needs.
--
-- IMPORTANT, and this bit has bitten this codebase before: the ingestion RPCs carry their
-- OWN allowlist, separate from this constraint. Widening only the constraint silently drops
-- new events at ingestion instead of rejecting them. If you add a type, add it in BOTH
-- places (see rec_record_events).
ALTER TABLE public.path_signal_events DROP CONSTRAINT IF EXISTS path_signal_events_event_type_check;
ALTER TABLE public.path_signal_events
  ADD CONSTRAINT path_signal_events_event_type_check CHECK (event_type IN (
    -- ---- existing Paths vocabulary, unchanged ----
    'video_impression', 'video_open', 'video_watch', 'video_complete', 'video_repeat',
    'video_save', 'video_share', 'related_click', 'related_impression', 'quick_abandon',
    'search', 'country_view',
    'job_view', 'accommodation_view', 'specialist_view', 'community_view', 'event_view',
    'path_impression', 'path_open', 'path_dismiss', 'path_action_click', 'path_return',
    'path_contextual_impression', 'path_contextual_open',
    'not_interested',
    -- ---- generic entity lifecycle, usable by every surface ----
    'entity_impression', 'entity_open', 'entity_dwell', 'entity_save', 'entity_share',
    'entity_hide', 'entity_report',
    -- ---- people ----
    'profile_open', 'follow', 'suggestion_dismiss',
    -- ---- communities ----
    'community_join', 'community_leave', 'community_participate',
    -- ---- specialists and services: the conversion funnel (§36) ----
    'service_view', 'contact_initiated', 'booking_start', 'booking_complete',
    -- ---- stories ----
    'story_open', 'story_complete', 'story_skip', 'story_reaction',
    -- ---- informational ----
    'blog_view',
    -- ---- recommendation surface telemetry, for CTR by surface (§36) ----
    'recommendation_impression', 'recommendation_click'
  ));

-- Cross-surface lookups: "has this user engaged with this entity", and the per-entity
-- aggregate feeding content-quality signals.
CREATE INDEX IF NOT EXISTS path_signal_events_user_entity_idx
  ON public.path_signal_events (user_id, entity_kind, entity_id)
  WHERE entity_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS path_signal_events_entity_type_idx
  ON public.path_signal_events (entity_kind, entity_id, event_type, created_at DESC)
  WHERE entity_id IS NOT NULL;
-- Retention prune, which walks the oldest rows first.
CREATE INDEX IF NOT EXISTS path_signal_events_created_idx
  ON public.path_signal_events (created_at);

-- ---------------------------------------------------------------------------
-- 7. updated_at maintenance. Reuses the existing Paths trigger function rather than
--    declaring a fourth identical one.
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS recommendation_settings_touch_updated_at ON public.recommendation_settings;
CREATE TRIGGER recommendation_settings_touch_updated_at
  BEFORE UPDATE ON public.recommendation_settings
  FOR EACH ROW EXECUTE FUNCTION public.paths_touch_updated_at();

DROP TRIGGER IF EXISTS user_content_preferences_touch_updated_at ON public.user_content_preferences;
CREATE TRIGGER user_content_preferences_touch_updated_at
  BEFORE UPDATE ON public.user_content_preferences
  FOR EACH ROW EXECUTE FUNCTION public.paths_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 8. Grants.
--
-- Supabase's default privileges granted ALL on every table above to anon AND authenticated.
-- Revoke first, then grant back only what is needed — which here is nothing at all.
--
-- Every one of these tables holds either private behavioural data or tunable ranking
-- weights. Neither may be read directly by a client: the first is personal, the second
-- publishes exactly which actions move a score and is therefore a manipulation manual
-- (§37). All access goes through SECURITY DEFINER RPCs that return curated subsets.
-- ---------------------------------------------------------------------------
DO $block$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'recommendation_settings', 'user_affinity_scores', 'user_content_preferences',
    'user_negative_feedback', 'recommendation_exposures', 'recommendation_rate_limits'
  ] LOOP
    EXECUTE format(
      'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM anon, authenticated',
      t
    );
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
  END LOOP;
END;
$block$;

-- Deliberately NOT granted SELECT to authenticated either:
--   recommendation_settings    -> rec_get_config() returns the resolved viewer subset.
--   user_affinity_scores       -> rec_my_profile() returns labels, never raw scores.
--   user_content_preferences   -> rec_my_preferences(); this one is the user's own data,
--                                 but routing it through an RPC keeps the write path
--                                 (rec_set_preferences) the only way it can change.
--   user_negative_feedback     -> implicit; the user sees its effect, not its rows.
--   recommendation_exposures   -> internal telemetry.
--   recommendation_rate_limits -> deny-all.

-- ---------------------------------------------------------------------------
-- 9. Row Level Security.
--
-- The second layer under the grants above, not a replacement. With no SELECT grant these
-- policies are belt-and-braces — but they make the intended scope explicit and keep the
-- tables safe if a grant is ever widened by mistake, which is exactly how the one real
-- data leak in this project's history happened.
-- ---------------------------------------------------------------------------
ALTER TABLE public.recommendation_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_affinity_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_content_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_negative_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recommendation_exposures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recommendation_rate_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_affinity_scores_select_own ON public.user_affinity_scores;
CREATE POLICY user_affinity_scores_select_own ON public.user_affinity_scores
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_content_preferences_select_own ON public.user_content_preferences;
CREATE POLICY user_content_preferences_select_own ON public.user_content_preferences
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_negative_feedback_select_own ON public.user_negative_feedback;
CREATE POLICY user_negative_feedback_select_own ON public.user_negative_feedback
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS recommendation_exposures_select_own ON public.recommendation_exposures;
CREATE POLICY recommendation_exposures_select_own ON public.recommendation_exposures
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- recommendation_settings and recommendation_rate_limits intentionally receive no
-- permissive policy: with no grant and no policy, only SECURITY DEFINER functions reach
-- them.

-- ---------------------------------------------------------------------------
-- 10. Shared helpers.
-- ---------------------------------------------------------------------------

-- Per-user, per-action fixed-window limiter. A near-copy of community_rate_limit(), kept
-- separate for one reason: that one writes a community_audit_log row on breach, which
-- would fill the community moderation audit with telemetry noise.
CREATE OR REPLACE FUNCTION public.rec_rate_limit(
  p_action text,
  p_max integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_window timestamptz;
  v_hits integer;
BEGIN
  IF v_uid IS NULL THEN RETURN false; END IF;

  v_window := to_timestamp(
    floor(extract(epoch FROM now()) / greatest(1, p_window_seconds)) * greatest(1, p_window_seconds)
  );

  INSERT INTO public.recommendation_rate_limits (actor_id, action, window_start, hits)
  VALUES (v_uid, p_action, v_window, 1)
  ON CONFLICT (actor_id, action, window_start)
  DO UPDATE SET hits = public.recommendation_rate_limits.hits + 1
  RETURNING hits INTO v_hits;

  -- Opportunistic self-cleanup, bounded to this caller's own stale rows.
  DELETE FROM public.recommendation_rate_limits
   WHERE actor_id = v_uid AND window_start < now() - interval '1 day';

  -- Returns false instead of raising: telemetry being throttled is not an error the user
  -- should ever see, and a raise here would abort a batch that is partly valid (§33).
  RETURN v_hits <= greatest(1, p_max);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_rate_limit(text, integer, integer) IS
  'Fixed-window per-user limiter for recommendation event ingestion. Returns false when over budget rather than raising: throttled telemetry must be invisible to the user.';

-- Is the engine on for this viewer? Same stable-hash rollout as paths_is_enabled_for, so a
-- user does not flicker between buckets across page loads.
CREATE OR REPLACE FUNCTION public.rec_is_enabled_for(p_user_id uuid)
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
  IF NOT FOUND OR NOT s.recommendations_enabled THEN RETURN false; END IF;

  IF s.staff_always_enabled AND public.is_admin() THEN RETURN true; END IF;
  IF s.rollout_percent >= 100 THEN RETURN true; END IF;
  IF s.rollout_percent <= 0 THEN RETURN false; END IF;

  RETURN (abs(hashtextextended(p_user_id::text, 42)) % 100) < s.rollout_percent;
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_is_enabled_for(uuid) FROM PUBLIC, anon, authenticated;

-- The viewer's effective preferences, with defaults for a user who has never opened the
-- settings page. Every read path goes through this rather than querying the table, so
-- "no row" and "row with defaults" can never diverge.
CREATE OR REPLACE FUNCTION public.rec_effective_preferences(p_user_id uuid)
RETURNS public.user_content_preferences
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v public.user_content_preferences;
BEGIN
  SELECT * INTO v FROM public.user_content_preferences WHERE user_id = p_user_id;
  IF FOUND THEN RETURN v; END IF;

  v.user_id := p_user_id;
  v.personalized_recommendations := true;
  v.use_activity := true;
  v.destination_country_ids := '{}';
  v.destination_cities := '{}';
  v.topics := '{}';
  v.goals := '{}';
  v.languages := '{}';
  v.onboarded_at := NULL;
  v.updated_at := now();
  RETURN v;
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_effective_preferences(uuid) FROM PUBLIC, anon, authenticated;

-- Is `key` suppressed for this user, in this scope? One place, so every surface applies
-- negative feedback identically and an expired dismissal is honoured consistently.
CREATE OR REPLACE FUNCTION public.rec_is_suppressed(
  p_user_id uuid,
  p_scope text,
  p_key text
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_negative_feedback f
     WHERE f.user_id = p_user_id
       AND f.scope = p_scope
       AND f.key = p_key
       AND (f.expires_at IS NULL OR f.expires_at > now())
  );
$function$;

REVOKE ALL ON FUNCTION public.rec_is_suppressed(uuid, text, text) FROM PUBLIC, anon, authenticated;
