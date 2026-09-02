-- Paths — an intelligence and navigation layer over content that ALREADY exists.
--
-- Paths does NOT replace the feed, Shorts, the YouTube embed, or any recommender. It adds
-- the three things the codebase does not have yet for long-form video:
--
--   1. a CONTENT GRAPH   — what is a given video about? (path_keywords -> path_content_tags)
--   2. an INTENT layer   — what might this user be trying to accomplish?
--                          (path_signal_events -> user_intent_scores)
--   3. a PATH layer      — how do we organise discovery around that objective?
--                          (paths + path_stages + user_path_state)
--
-- Those are deliberately three separate concerns in three separate groups of tables.
-- Interest ("what they watch") and intent ("what they are trying to do") are NOT the same
-- thing and must not collapse into one score — see user_intent_scores below.
--
-- Reuse decisions (deliberately NOT new parallel systems):
--   * video storage      -> public.posts.youtube_url, unchanged. No new video table, no
--                           second player, no rehosting. path_content_tags is a sidecar
--                           keyed by post_id.
--   * geography          -> public.countries. There is no cities table on this platform
--                           (city is free text per domain), so destination_city is text,
--                           matching events.city / accommodations.location_city.
--   * analytics          -> path_signal_events IS the analytics log. The product events
--                           from the brief (path_impression, path_open, path_dismiss,
--                           path_action_click, ...) are event_type values in this one
--                           table, not a second analytics architecture.
--   * feature flags      -> paths_settings singleton, exactly like shorts_settings.
--
-- NOTE on grants: this project has Supabase's ALTER DEFAULT PRIVILEGES granting ALL on
-- new public tables to anon AND authenticated. `GRANT SELECT` therefore restricts nothing
-- on its own — every table below explicitly REVOKEs write privileges. RLS is a second
-- layer, never the only one.
--
-- NOTE on automation: the database is on a free-tier instance where an every-minute
-- pg_cron job previously took the whole site down, so nothing here schedules a job.
-- Scoring and decay are amortised inside the ingestion RPC (see the _rpcs migration).
--
-- NOTE on privacy: nothing here infers or stores a sensitive trait. The intent vocabulary
-- is a closed, product-domain list (move/work/study/visit/accommodation/documents/visa/
-- settle/business/integrate) enforced by a CHECK constraint, so a future keyword row
-- cannot introduce a religion/health/ethnicity/politics dimension by accident.

-- ---------------------------------------------------------------------------
-- 0. Central, admin-tunable configuration (single row).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.paths_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),

  -- Feature flags (staged rollout). paths_enabled is the master switch: off means the
  -- video page renders exactly as it does today, with no Path query issued at all.
  paths_enabled boolean NOT NULL DEFAULT false,
  -- Related videos are useful on their own, with zero intent inference. Kept as its own
  -- flag so the rail can ship (and be measured) before any Path is ever exposed.
  related_videos_enabled boolean NOT NULL DEFAULT false,
  -- Whether an inferred Path may be SHOWN. Scores still accumulate when this is off,
  -- which is what lets confidence be validated against real data before exposure.
  path_suggestions_enabled boolean NOT NULL DEFAULT false,
  -- Percentage rollout, evaluated per user against a stable hash of their id.
  rollout_percent smallint NOT NULL DEFAULT 0 CHECK (rollout_percent BETWEEN 0 AND 100),
  -- Admins/staff always evaluate as inside the rollout, for internal dogfooding.
  staff_always_enabled boolean NOT NULL DEFAULT true,

  -- Signal ingestion limits. Client-supplied batches are clamped to these.
  max_events_per_batch smallint NOT NULL DEFAULT 20 CHECK (max_events_per_batch BETWEEN 1 AND 100),
  max_watch_seconds integer NOT NULL DEFAULT 21600 CHECK (max_watch_seconds > 0),

  -- Scoring weights. Kept as DATA so the algorithm is retunable without a deploy.
  -- Mirrored in TypeScript by src/lib/paths/intentScoring.ts, which is the tested
  -- reference implementation of the formula; this row is the authority for the numbers.
  -- Every consumer clamps what it reads.
  scoring jsonb NOT NULL DEFAULT jsonb_build_object(
    -- Per-signal contribution. Ordered by how strongly each one actually predicts
    -- "this person is trying to DO this", not merely "finds it interesting".
    -- An impression is worth nothing on its own: seeing a thumbnail is not interest.
    'weight_impression',        0.0,
    'weight_open',              1.0,
    'weight_watch',             2.0,   -- scaled by fraction actually watched
    'weight_completion',        3.0,
    'weight_repeat',            2.0,
    'weight_save',              5.0,
    'weight_share',             4.0,
    'weight_related_click',     2.5,
    'weight_search',            4.0,
    -- Dwell time, in seconds, treated as "fully engaged" when percent_watched cannot be
    -- measured — which is the normal case for a plain YouTube iframe (see the watch-depth
    -- comment in paths_record_signals).
    'dwell_full_seconds',     300.0,
    -- High-intent actions: leaving content behind for a real HIMMIH module is the
    -- strongest evidence available that this is an objective and not a curiosity.
    'weight_module_view',       6.0,
    'weight_path_open',         6.0,
    -- Negative and contradictory signals (§10). These SUBTRACT.
    'penalty_quick_abandon',    1.5,   -- opened, watched almost nothing
    'penalty_dismiss',         12.0,   -- explicit "not relevant"
    'penalty_not_interested',   4.0,
    'penalty_competing_destination', 0.35, -- fraction of a rival destination's gain
    -- Half-life, in days, of an intent score with no new signals. Immigration
    -- objectives move over months, not hours — decaying too fast would erase a real
    -- plan between weekend browsing sessions.
    'half_life_days',          21.0,
    -- A single video must never be enough. Confidence is score * (n / (n + k)),
    -- so k sets how many independent signals it takes to be believed.
    'confidence_k',             6.0,
    -- Ceiling, so one obsessive week cannot pin a score at the top forever.
    'max_score',              100.0
  ),

  -- Confidence thresholds (§8). LOW is internal-only, MEDIUM may influence ranking,
  -- HIGH may surface a Path to the user. Configurable, as required.
  thresholds jsonb NOT NULL DEFAULT jsonb_build_object(
    -- MEDIUM gates only silent influence on ranking — nothing is ever shown at this tier.
    -- Set too high, the recommender ignores intent for almost everyone and the feature
    -- does nothing; set too low, the cost is a slightly differently ordered rail. So this
    -- is deliberately the permissive threshold. Calibrated against a realistic engaged
    -- session (three different videos, one saved, two watched at length, one job view),
    -- which lands around an effective score of 10 and should count.
    'medium',                   9.0,
    -- HIGH is the one that puts a Path in front of a person, and stays hard on purpose.
    'high',                    30.0,
    -- Minimum distinct signals before a Path may EVER be shown, regardless of score.
    -- This is the concrete guard behind "one Portugal video must not trigger a Path".
    'min_signals_for_high',       5,
    -- Minimum distinct videos/entities. Re-watching one video is one interest, not a plan.
    'min_entities_for_high',      3,
    -- Days a dismissed Path stays suppressed before it may be reconsidered.
    'dismiss_cooldown_days',     90
  ),

  -- Related-video ranking weights (§17). Blended ON TOP of a baseline content score, so
  -- Paths contributes a signal rather than replacing the ranking.
  ranking jsonb NOT NULL DEFAULT jsonb_build_object(
    'weight_shared_topic',      3.0,
    'max_topic_matches',          3,
    'weight_same_country',       4.0,
    'weight_same_intent',        3.0,
    'weight_same_industry',      2.0,
    'weight_same_stage',         1.5,
    'weight_same_language',      1.0,
    'weight_same_author',        1.0,
    'weight_freshness',          1.5,
    'freshness_half_life_days', 90.0,
    -- Path/intent contribution. Bounded on purpose: a Path should IMPROVE the ranking,
    -- never collapse it into a single subject (§17, filter-bubble guard).
    'weight_path_relevance',     4.0,
    'weight_intent_relevance',   3.0,
    -- Diversity guard: after this many results share a topic, further ones are damped.
    'max_per_topic',              3,
    'penalty_topic_repeat',      2.0,
    -- Already-seen content is demoted, not removed — a rewatch is sometimes the point.
    'penalty_already_seen',      3.0,
    -- Guaranteed exploration slots that ignore Path relevance entirely.
    'exploration_slots',          1
  ),

  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.paths_settings IS
  'Single-row configuration for Paths: rollout flags, intent scoring weights, confidence thresholds and related-video ranking weights. Data rather than code so the algorithm is tunable without a deploy.';

INSERT INTO public.paths_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 1. CONTENT GRAPH — the classifier's vocabulary, stored as data.
--
-- Classification is deterministic keyword matching, NOT an LLM at request time (§16).
-- Keeping the vocabulary in a table rather than in code is what makes the taxonomy
-- extensible without a rewrite and keeps the model free of hardcoded Portugal logic (§6):
-- adding a destination is INSERTing rows, not editing a CASE statement.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.path_keywords (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Matched case-insensitively, accent-stripped, against title + content.
  keyword text NOT NULL CHECK (length(btrim(keyword)) BETWEEN 2 AND 80),
  -- Which locale this phrase belongs to. 'any' for language-neutral tokens (place names,
  -- 'nif', 'visa'). Purely descriptive: matching never filters on it.
  locale text NOT NULL DEFAULT 'any' CHECK (locale IN ('any', 'pt', 'en', 'fr', 'es')),

  -- What matching this keyword tells us. All optional: a keyword may carry any subset.
  topic text CHECK (topic IS NULL OR length(btrim(topic)) BETWEEN 2 AND 60),
  intent_type text CHECK (intent_type IS NULL OR intent_type IN (
    'move_to_country', 'work_in_country', 'study_in_country', 'visit_country',
    'find_accommodation', 'prepare_documents', 'understand_visa', 'settle_in_country',
    'start_business', 'integrate_locally'
  )),
  -- NOTE: public.countries.id is a uuid on this database. The 2024 migration that created
  -- the table declared SERIAL, but production diverged from it long ago — verified against
  -- the live schema, not the migration file.
  country_id uuid REFERENCES public.countries(id) ON DELETE CASCADE,
  city text CHECK (city IS NULL OR length(btrim(city)) BETWEEN 2 AND 80),
  industry text CHECK (industry IS NULL OR length(btrim(industry)) BETWEEN 2 AND 60),
  immigration_stage text CHECK (immigration_stage IS NULL OR immigration_stage IN (
    'researching', 'preparing', 'applying', 'arriving', 'settling'
  )),

  -- How much one match is worth. A phrase like "como emigrar para" is far more
  -- diagnostic than the bare country name, which appears in tourism content too.
  weight numeric(4,2) NOT NULL DEFAULT 1.0 CHECK (weight > 0 AND weight <= 10),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),

  -- A phrase may legitimately appear once per meaning, but not twice for the same one.
  CONSTRAINT path_keywords_meaningful CHECK (
    topic IS NOT NULL OR intent_type IS NOT NULL OR country_id IS NOT NULL
    OR industry IS NOT NULL OR immigration_stage IS NOT NULL
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS path_keywords_unique_meaning
  ON public.path_keywords (
    lower(btrim(keyword)),
    COALESCE(topic, ''), COALESCE(intent_type, ''),
    COALESCE(country_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(industry, ''), COALESCE(immigration_stage, '')
  );
CREATE INDEX IF NOT EXISTS path_keywords_active_idx
  ON public.path_keywords (is_active) WHERE is_active;

COMMENT ON TABLE public.path_keywords IS
  'Vocabulary for deterministic content classification. Adding a destination or topic is an INSERT, never a code change.';

-- The classified result for one post. One row per post, written once and reused (§16).
CREATE TABLE IF NOT EXISTS public.path_content_tags (
  post_id uuid PRIMARY KEY REFERENCES public.posts(id) ON DELETE CASCADE,

  topics text[] NOT NULL DEFAULT '{}',
  intent_types text[] NOT NULL DEFAULT '{}',
  country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL,
  city text,
  industry text,
  immigration_stage text,
  language text,

  -- Sum of matched keyword weights. Low means "we matched almost nothing" and the
  -- ranking should not lean on this row.
  match_strength numeric(6,2) NOT NULL DEFAULT 0,
  -- Bumped when the classifier itself changes, so rows can be re-classified selectively
  -- instead of re-running everything (§16: classify once, persist, reuse).
  classifier_version smallint NOT NULL DEFAULT 1,
  classified_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS path_content_tags_country_idx
  ON public.path_content_tags (country_id) WHERE country_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS path_content_tags_topics_idx
  ON public.path_content_tags USING gin (topics);
CREATE INDEX IF NOT EXISTS path_content_tags_intents_idx
  ON public.path_content_tags USING gin (intent_types);
CREATE INDEX IF NOT EXISTS path_content_tags_version_idx
  ON public.path_content_tags (classifier_version, classified_at);

COMMENT ON TABLE public.path_content_tags IS
  'Content graph: what a video post is about. Sidecar to public.posts — posts itself is never modified by Paths.';

-- ---------------------------------------------------------------------------
-- 2. PATH LAYER — the taxonomy. A Path is an OBJECTIVE, not a playlist (§5).
--
-- There is deliberately no ordered list of videos anywhere in this schema. A Path owns
-- stages (topics), and the content inside a stage is resolved dynamically at read time,
-- so two users on the same Path can see entirely different videos.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.paths (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN (
    'move_to_country', 'work_in_country', 'study_in_country', 'visit_country',
    'find_accommodation', 'prepare_documents', 'understand_visa', 'settle_in_country',
    'start_business', 'integrate_locally'
  )),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND length(slug) BETWEEN 3 AND 120),

  -- Portuguese and English, matching the existing convention for admin-authored content
  -- (ai_plans.perks_pt/perks_en, financial_categories.name_pt/name_en). fr/es viewers
  -- see the Portuguese text, as they already do elsewhere.
  title_pt text NOT NULL CHECK (length(btrim(title_pt)) BETWEEN 2 AND 120),
  title_en text NOT NULL CHECK (length(btrim(title_en)) BETWEEN 2 AND 120),
  description_pt text,
  description_en text,

  -- Dimensions (§6). All nullable: a Path may be as broad as "understand visas" or as
  -- narrow as "hospitality work in Porto".
  destination_country_id uuid REFERENCES public.countries(id) ON DELETE CASCADE,
  destination_city text,
  origin_country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL,
  industry text,
  -- Topics that define what belongs on this Path. Matched against path_content_tags.
  topics text[] NOT NULL DEFAULT '{}',

  -- Icon is a short emoji shown in the compact indicator (🧭 by default).
  icon text CHECK (icon IS NULL OR length(icon) <= 8),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One canonical Path per (objective, destination, city, industry) so inference cannot
-- produce two competing rows meaning the same thing.
CREATE UNIQUE INDEX IF NOT EXISTS paths_unique_shape
  ON public.paths (
    type, COALESCE(destination_country_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(COALESCE(destination_city, '')), lower(COALESCE(industry, ''))
  );
CREATE INDEX IF NOT EXISTS paths_active_idx
  ON public.paths (type, destination_country_id) WHERE status = 'active';

COMMENT ON TABLE public.paths IS
  'Path taxonomy: an objective plus its dimensions. Extensible by INSERT — no Portugal-specific logic exists in code.';

-- Stages are TOPIC GROUPINGS, not steps with fixed content (§12). Progress is derived
-- from what the user has actually engaged with, never stored as a step counter.
CREATE TABLE IF NOT EXISTS public.path_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  path_id uuid NOT NULL REFERENCES public.paths(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND length(slug) BETWEEN 2 AND 60),
  title_pt text NOT NULL CHECK (length(btrim(title_pt)) BETWEEN 2 AND 120),
  title_en text NOT NULL CHECK (length(btrim(title_en)) BETWEEN 2 AND 120),
  -- Which content topics count as this stage.
  topics text[] NOT NULL DEFAULT '{}',
  position smallint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (path_id, slug)
);

CREATE INDEX IF NOT EXISTS path_stages_path_idx ON public.path_stages (path_id, position);

COMMENT ON TABLE public.path_stages IS
  'Topic groupings within a Path. Content inside a stage is resolved dynamically at read time — a Path is never a fixed playlist.';

-- ---------------------------------------------------------------------------
-- 3. INTEREST — the raw behavioural log. Append-only.
--
-- This is also the analytics table (§23): path_impression / path_open / path_dismiss /
-- path_action_click are event_type values here. One log, not two systems.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.path_signal_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,

  event_type text NOT NULL CHECK (event_type IN (
    -- Content consumption
    'video_impression', 'video_open', 'video_watch', 'video_complete', 'video_repeat',
    'video_save', 'video_share', 'related_click', 'quick_abandon',
    -- Explicit exploration
    'search', 'country_view',
    -- Downstream module interest — the strongest available evidence of a real objective
    'job_view', 'accommodation_view', 'specialist_view', 'community_view', 'event_view',
    -- Path product events (analytics)
    'path_impression', 'path_open', 'path_dismiss', 'path_action_click', 'path_return',
    'not_interested'
  )),

  -- What the event was about. All optional — a search has no post, a Path impression has
  -- no country of its own.
  post_id uuid REFERENCES public.posts(id) ON DELETE SET NULL,
  path_id uuid REFERENCES public.paths(id) ON DELETE SET NULL,
  country_id uuid REFERENCES public.countries(id) ON DELETE SET NULL,
  intent_type text CHECK (intent_type IS NULL OR intent_type IN (
    'move_to_country', 'work_in_country', 'study_in_country', 'visit_country',
    'find_accommodation', 'prepare_documents', 'understand_visa', 'settle_in_country',
    'start_business', 'integrate_locally'
  )),

  -- Watch depth, where the embedded player can actually report it. Deliberately nullable:
  -- a bare YouTube <iframe> without the IFrame API cannot measure completion, and
  -- fabricating that number is explicitly out of bounds (§19). See the client's
  -- signals module for exactly which of these are real measurements.
  watch_seconds integer CHECK (watch_seconds IS NULL OR watch_seconds >= 0),
  percent_watched smallint CHECK (percent_watched IS NULL OR percent_watched BETWEEN 0 AND 100),

  -- Where it happened, for CTR analysis. Free text from a closed client-side list.
  surface text CHECK (surface IS NULL OR length(surface) <= 40),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS path_signal_events_user_recent_idx
  ON public.path_signal_events (user_id, created_at DESC);
-- Aggregate analytics (§34): Path performance by event type over time, with no user filter.
CREATE INDEX IF NOT EXISTS path_signal_events_path_type_idx
  ON public.path_signal_events (path_id, event_type, created_at DESC) WHERE path_id IS NOT NULL;
-- Cheap "has this user already seen this video" lookup for the repetition penalty.
CREATE INDEX IF NOT EXISTS path_signal_events_user_post_idx
  ON public.path_signal_events (user_id, post_id) WHERE post_id IS NOT NULL;

COMMENT ON TABLE public.path_signal_events IS
  'Append-only behavioural + product event log for Paths. Also the analytics source — deliberately one log rather than a second analytics architecture.';

-- ---------------------------------------------------------------------------
-- 4. INTENT — the incremental rollup. One row per (user, objective, destination).
--
-- Kept separate from the raw log so a read never scans a full watch history (§18), and
-- separate from user_path_state so "interest in working in Portugal" and "is on the
-- Working in Portugal path" stay distinguishable concepts (§33).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_intent_scores (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  intent_type text NOT NULL CHECK (intent_type IN (
    'move_to_country', 'work_in_country', 'study_in_country', 'visit_country',
    'find_accommodation', 'prepare_documents', 'understand_visa', 'settle_in_country',
    'start_business', 'integrate_locally'
  )),
  -- The nil uuid is the sentinel for "this objective, destination unknown". A NULL would
  -- break the primary key, and a real FK cannot express "none" — so this column carries
  -- no FK constraint and uses the all-zero uuid, which countries.id can never hold.
  country_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',

  -- Decayed, weighted evidence. Not a probability and never presented as one (§11).
  score numeric(8,3) NOT NULL DEFAULT 0 CHECK (score >= 0),
  confidence text NOT NULL DEFAULT 'low' CHECK (confidence IN ('low', 'medium', 'high')),
  signal_count integer NOT NULL DEFAULT 0 CHECK (signal_count >= 0),
  -- Distinct posts/entities seen. The guard against "one video watched five times"
  -- reading as strongly as five different videos.
  entity_count integer NOT NULL DEFAULT 0 CHECK (entity_count >= 0),
  negative_count integer NOT NULL DEFAULT 0 CHECK (negative_count >= 0),

  first_signal_at timestamptz NOT NULL DEFAULT now(),
  last_signal_at timestamptz NOT NULL DEFAULT now(),
  -- When decay was last applied, so it can be applied lazily and exactly once per read.
  decayed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (user_id, intent_type, country_id)
);

CREATE INDEX IF NOT EXISTS user_intent_scores_user_rank_idx
  ON public.user_intent_scores (user_id, score DESC);

COMMENT ON TABLE public.user_intent_scores IS
  'Incremental per-user intent evidence. country_id 0 means "destination unknown". Score is decayed evidence, never a probability, and is never shown to the user as a fact.';

-- ---------------------------------------------------------------------------
-- 5. PATH STATE — the user's relationship with a Path. Private to that user.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_path_state (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  path_id uuid NOT NULL REFERENCES public.paths(id) ON DELETE CASCADE,

  -- Snapshot of the intent confidence that made this Path eligible.
  confidence text NOT NULL DEFAULT 'low' CHECK (confidence IN ('low', 'medium', 'high')),
  score numeric(8,3) NOT NULL DEFAULT 0 CHECK (score >= 0),
  -- 'suggested'  — inferred, not yet acted on. May be shown if confidence is high.
  -- 'active'     — the user opened it. Their choice, so it outranks inference.
  -- 'dismissed'  — "not relevant". Suppressed for dismiss_cooldown_days (§10, §11).
  -- 'completed'  — user marked it done.
  status text NOT NULL DEFAULT 'suggested'
    CHECK (status IN ('suggested', 'active', 'dismissed', 'completed')),

  last_activity_at timestamptz NOT NULL DEFAULT now(),
  opened_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (user_id, path_id)
);

CREATE INDEX IF NOT EXISTS user_path_state_user_status_idx
  ON public.user_path_state (user_id, status, score DESC);

COMMENT ON TABLE public.user_path_state IS
  'Per-user Path state. Private: a user may read and change only their own rows. A dismissal is durable and respected for a configurable cooldown.';

-- ---------------------------------------------------------------------------
-- 6. updated_at maintenance.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.paths_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.paths_touch_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS paths_touch_updated_at ON public.paths;
CREATE TRIGGER paths_touch_updated_at
  BEFORE UPDATE ON public.paths
  FOR EACH ROW EXECUTE FUNCTION public.paths_touch_updated_at();

DROP TRIGGER IF EXISTS user_path_state_touch_updated_at ON public.user_path_state;
CREATE TRIGGER user_path_state_touch_updated_at
  BEFORE UPDATE ON public.user_path_state
  FOR EACH ROW EXECUTE FUNCTION public.paths_touch_updated_at();

DROP TRIGGER IF EXISTS paths_settings_touch_updated_at ON public.paths_settings;
CREATE TRIGGER paths_settings_touch_updated_at
  BEFORE UPDATE ON public.paths_settings
  FOR EACH ROW EXECUTE FUNCTION public.paths_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 7. Grants.
--
-- Supabase's default privileges granted ALL on every table above to anon AND
-- authenticated. Revoke first, then grant back only what is actually needed.
--
-- NOTHING is granted to anon: anon DB access was revoked platform-wide by
-- 20260827104755, and Paths is authenticated-only by design (§22 — no safe guest
-- persistence mechanism exists on this platform, so rather than inventing one, guests
-- simply get the normal video experience with no Paths).
--
-- No table is client-writable. Every write goes through a SECURITY DEFINER RPC that
-- re-checks authorization in its body, so a user can never write a row for another user.
-- ---------------------------------------------------------------------------
DO $block$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'paths_settings', 'path_keywords', 'path_content_tags', 'paths', 'path_stages',
    'path_signal_events', 'user_intent_scores', 'user_path_state'
  ] LOOP
    EXECUTE format(
      'REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.%I FROM anon, authenticated',
      t
    );
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
  END LOOP;
END;
$block$;

-- Readable by any signed-in user: the shared taxonomy and the classified content graph.
-- None of it is personal — these describe content and objectives, not people.
GRANT SELECT ON public.paths TO authenticated;
GRANT SELECT ON public.path_stages TO authenticated;
GRANT SELECT ON public.path_content_tags TO authenticated;

-- Deliberately NOT granted to authenticated:
--   * paths_settings      — read through paths_get_config(), which returns only the
--                           viewer-relevant subset (flags as resolved for THIS user),
--                           never the raw weights that would let ranking be gamed.
--   * path_keywords       — the classifier vocabulary. Exposing it publishes exactly
--                           which phrases move a score.
--   * path_signal_events  — a user's raw behavioural history. Read through an RPC that
--                           returns aggregates, never the log itself (§20).
--   * user_intent_scores  — same reasoning; surfaced only via paths_my_state().
--   * user_path_state     — surfaced only via paths_my_state().

-- ---------------------------------------------------------------------------
-- 8. Row Level Security.
--
-- RLS is the second layer under the grants above, not a replacement for them. Note that
-- for the four ungranted tables these policies are belt-and-braces: with no SELECT grant
-- the role cannot read them at all, but the policy makes the intended scope explicit and
-- keeps the table safe if a grant is ever widened.
-- ---------------------------------------------------------------------------
ALTER TABLE public.paths_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.path_keywords ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.path_content_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.paths ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.path_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.path_signal_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_intent_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_path_state ENABLE ROW LEVEL SECURITY;

-- Shared, non-personal reference data: any signed-in user may read the active taxonomy.
DROP POLICY IF EXISTS paths_select_active ON public.paths;
CREATE POLICY paths_select_active ON public.paths
  FOR SELECT TO authenticated
  USING (status = 'active');

DROP POLICY IF EXISTS path_stages_select_active ON public.path_stages;
CREATE POLICY path_stages_select_active ON public.path_stages
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.paths p WHERE p.id = path_id AND p.status = 'active'));

DROP POLICY IF EXISTS path_content_tags_select_all ON public.path_content_tags;
CREATE POLICY path_content_tags_select_all ON public.path_content_tags
  FOR SELECT TO authenticated
  USING (true);

-- Private per-user data: own rows only. This is the policy that makes cross-user access
-- and intent-profile tampering impossible even if a grant were widened by mistake.
DROP POLICY IF EXISTS path_signal_events_select_own ON public.path_signal_events;
CREATE POLICY path_signal_events_select_own ON public.path_signal_events
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_intent_scores_select_own ON public.user_intent_scores;
CREATE POLICY user_intent_scores_select_own ON public.user_intent_scores
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_path_state_select_own ON public.user_path_state;
CREATE POLICY user_path_state_select_own ON public.user_path_state
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- paths_settings and path_keywords intentionally receive no permissive policy: with no
-- grant and no policy, only SECURITY DEFINER functions (which run as the owner) reach
-- them. Admin management goes through paths_admin_* RPCs in the _rpcs migration.
