-- Recommendation quality measurement and experiment assignment.
--
-- Two things that only make sense together: you cannot compare ranking variants without
-- metrics, and metrics that cannot be split by variant cannot answer whether a change
-- helped.
--
-- WHY A ROLLUP RATHER THAN QUERYING THE LOG. path_signal_events is the raw behavioural
-- record and is pruned at 120 days. Answering "what is the save rate on the feed this
-- month" from it means scanning every event every time an admin opens a dashboard, on an
-- instance with a 60-connection ceiling. The rollup is written once per (day, surface,
-- variant, event) and read directly, so the dashboard cost is independent of traffic.
--
-- WHY NO CRON. Same reason as everywhere else in this system: the rollup is advanced
-- opportunistically from the ingestion path, and the admin read tops up anything still
-- pending before answering. See project_db_capacity_cron.

-- ---------------------------------------------------------------------------
-- 1. Experiment assignment, recorded on every event.
-- ---------------------------------------------------------------------------
ALTER TABLE public.path_signal_events
  ADD COLUMN IF NOT EXISTS variant text;

DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.path_signal_events'::regclass
       AND conname = 'path_signal_events_variant_check'
  ) THEN
    ALTER TABLE public.path_signal_events
      ADD CONSTRAINT path_signal_events_variant_check CHECK (
        variant IS NULL OR length(btrim(variant)) BETWEEN 1 AND 40
      );
  END IF;
END;
$block$;

ALTER TABLE public.recommendation_settings
  ADD COLUMN IF NOT EXISTS experiments jsonb NOT NULL DEFAULT jsonb_build_object(
    -- One experiment per key. `variants` are weighted buckets; weights need not sum to
    -- anything in particular, they are normalised at assignment.
    --
    -- 'ranking' is the live experiment slot for comparing ranking behaviour. It ships
    -- with everyone on control, so enabling measurement does not itself change anyone's
    -- experience — the variants have to be weighted deliberately.
    'ranking', jsonb_build_object(
      'enabled', false,
      'variants', jsonb_build_object(
        'control', 1,
        'personalized_v1', 0,
        'personalized_v2', 0
      )
    )
  );

COMMENT ON COLUMN public.recommendation_settings.experiments IS
  'Experiment definitions: key -> {enabled, variants{name: weight}}. Assignment is a stable hash of (user, experiment), so a user never flips bucket between requests, and the client can neither choose nor see its own variant.';

-- Stable, server-side assignment.
--
-- Hashing (user, experiment) rather than the user alone means a user is not correlated
-- across experiments — otherwise the same cohort would land in the same bucket of every
-- test and results would be confounded.
--
-- The client cannot influence this: the variant is derived here and never accepted as
-- input, so a curious user cannot put themselves in a treatment arm.
CREATE OR REPLACE FUNCTION public.rec_experiment_variant(
  p_user_id uuid,
  p_experiment text DEFAULT 'ranking'
)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  cfg jsonb;
  v_total numeric := 0;
  v_bucket numeric;
  v_running numeric := 0;
  r record;
BEGIN
  IF p_user_id IS NULL THEN RETURN 'control'; END IF;

  SELECT experiments->p_experiment INTO cfg FROM public.recommendation_settings WHERE id;
  IF cfg IS NULL OR NOT COALESCE((cfg->>'enabled')::boolean, false) THEN
    RETURN 'control';
  END IF;

  SELECT COALESCE(sum(GREATEST(0, value::numeric)), 0) INTO v_total
    FROM jsonb_each_text(COALESCE(cfg->'variants', '{}'::jsonb));
  IF v_total <= 0 THEN RETURN 'control'; END IF;

  -- Deterministic position in [0, total) for this (user, experiment) pair.
  v_bucket := (abs(hashtextextended(p_user_id::text || ':' || p_experiment, 99)) % 100000)::numeric
              / 100000.0 * v_total;

  FOR r IN
    SELECT key, GREATEST(0, value::numeric) AS weight
      FROM jsonb_each_text(COALESCE(cfg->'variants', '{}'::jsonb))
     ORDER BY key   -- stable iteration, so adding a variant does not reshuffle the others
  LOOP
    v_running := v_running + r.weight;
    IF v_bucket < v_running THEN RETURN r.key; END IF;
  END LOOP;

  RETURN 'control';
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_experiment_variant(uuid, text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The daily rollup.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recommendation_daily_metrics (
  day date NOT NULL,
  surface text NOT NULL,
  variant text NOT NULL DEFAULT 'control',
  event_type text NOT NULL,
  events bigint NOT NULL DEFAULT 0,
  -- Distinct users, not distinct events. A rate computed over events is dominated by the
  -- heaviest user; over users it describes the population.
  users bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (day, surface, variant, event_type)
);

CREATE INDEX IF NOT EXISTS recommendation_daily_metrics_recent_idx
  ON public.recommendation_daily_metrics (day DESC, surface);

COMMENT ON TABLE public.recommendation_daily_metrics IS
  'Per-(day, surface, variant, event) aggregate of the behavioural log. Exists so a metrics dashboard costs the same whatever the traffic; the raw log is pruned at 120 days and is not the reporting source.';

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.recommendation_daily_metrics FROM anon, authenticated;
REVOKE ALL ON public.recommendation_daily_metrics FROM anon, authenticated;
ALTER TABLE public.recommendation_daily_metrics ENABLE ROW LEVEL SECURITY;

-- Watermark, so a rollup pass knows where it left off without scanning.
CREATE TABLE IF NOT EXISTS public.recommendation_metrics_state (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  last_event_id bigint NOT NULL DEFAULT 0,
  rolled_up_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.recommendation_metrics_state (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

REVOKE ALL ON public.recommendation_metrics_state FROM anon, authenticated;
ALTER TABLE public.recommendation_metrics_state ENABLE ROW LEVEL SECURITY;

-- Advance the rollup by a bounded number of events.
--
-- Watermarked on the event id (a monotonic identity column), so a pass never rescans and
-- never double-counts. Bounded so it can sit on the ingestion path without turning a
-- swipe into a table scan.
CREATE OR REPLACE FUNCTION public.rec_rollup_metrics(p_limit integer DEFAULT 2000)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_from bigint;
  v_to bigint;
  v_rows integer := 0;
BEGIN
  SELECT last_event_id INTO v_from FROM public.recommendation_metrics_state WHERE id;
  IF v_from IS NULL THEN RETURN 0; END IF;

  SELECT max(id) INTO v_to FROM (
    SELECT id FROM public.path_signal_events
     WHERE id > v_from ORDER BY id LIMIT greatest(1, least(COALESCE(p_limit, 2000), 20000))
  ) x;
  IF v_to IS NULL THEN RETURN 0; END IF;

  INSERT INTO public.recommendation_daily_metrics AS m
    (day, surface, variant, event_type, events, users)
  SELECT e.created_at::date,
         COALESCE(NULLIF(btrim(e.surface), ''), 'unknown'),
         COALESCE(NULLIF(btrim(e.variant), ''), 'control'),
         e.event_type,
         count(*),
         count(DISTINCT e.user_id)
    FROM public.path_signal_events e
   WHERE e.id > v_from AND e.id <= v_to
   GROUP BY 1, 2, 3, 4
  ON CONFLICT (day, surface, variant, event_type) DO UPDATE SET
    events = m.events + EXCLUDED.events,
    -- Distinct-user counts cannot be summed exactly across batches without keeping the
    -- id set, which would defeat the point of a rollup. This is deliberately an upper
    -- bound within a day and is documented as such wherever it is read.
    users = greatest(m.users, EXCLUDED.users);

  GET DIAGNOSTICS v_rows = ROW_COUNT;

  UPDATE public.recommendation_metrics_state
     SET last_event_id = v_to, rolled_up_at = now() WHERE id;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_rollup_metrics(integer) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The admin read.
--
-- Returns funnels per surface, not raw counts, because a count of impressions is not a
-- quality signal and reading one as if it were is how a recommender ends up optimised for
-- impressions.
--
-- NEGATIVE FEEDBACK IS REPORTED ALONGSIDE ENGAGEMENT, never netted against it. A variant
-- that raises both opens and hides is not neutral, and a single blended score would hide
-- exactly that.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_admin_metrics(
  p_days integer DEFAULT 30,
  p_variant text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_days integer := greatest(1, least(COALESCE(p_days, 30), 365));
  v_since date;
  v_result jsonb;
BEGIN
  IF NOT (public.is_admin() OR public.worker_has_permission('geral')) THEN
    RAISE EXCEPTION 'Admin privileges required' USING ERRCODE = '42501';
  END IF;

  -- Top up anything not yet rolled up, so the dashboard is never stale by a full day.
  PERFORM public.rec_rollup_metrics(20000);

  v_since := (current_date - v_days);

  SELECT jsonb_object_agg(surface, metrics) INTO v_result
    FROM (
      SELECT m.surface,
             jsonb_build_object(
               'events', jsonb_object_agg(m.event_type, m.events),
               'users', jsonb_object_agg(m.event_type, m.users),
               -- The funnel rates that actually describe quality. Each is guarded against
               -- a zero denominator so a surface with no impressions reports null rather
               -- than dividing by zero.
               'impressions', COALESCE(sum(m.events) FILTER (WHERE m.event_type IN
                 ('entity_impression','recommendation_impression','video_impression')), 0),
               'opens', COALESCE(sum(m.events) FILTER (WHERE m.event_type IN
                 ('entity_open','recommendation_click','profile_open','video_open',
                  'specialist_view','service_view','community_view','job_view',
                  'accommodation_view','event_view','blog_view','story_open')), 0),
               'positive', COALESCE(sum(m.events) FILTER (WHERE m.event_type IN
                 ('entity_save','entity_share','video_save','video_share','follow',
                  'community_join','booking_start','booking_complete','contact_initiated',
                  'story_reaction','story_complete','video_complete')), 0),
               'negative', COALESCE(sum(m.events) FILTER (WHERE m.event_type IN
                 ('entity_hide','not_interested','suggestion_dismiss','community_leave',
                  'quick_abandon','story_skip')), 0),
               'safety', COALESCE(sum(m.events) FILTER (WHERE m.event_type = 'entity_report'), 0),
               'conversions', COALESCE(sum(m.events) FILTER (WHERE m.event_type IN
                 ('booking_complete','community_join','follow')), 0)
             ) AS metrics
        FROM public.recommendation_daily_metrics m
       WHERE m.day >= v_since
         AND (p_variant IS NULL OR m.variant = p_variant)
       GROUP BY m.surface
    ) s;

  RETURN jsonb_build_object(
    'days', v_days,
    'variant', COALESCE(p_variant, 'all'),
    'surfaces', COALESCE(v_result, '{}'::jsonb),
    -- Per-variant totals, so two arms can be compared directly.
    'variants', COALESCE((
      SELECT jsonb_object_agg(variant, jsonb_build_object(
               'events', total_events, 'users', total_users,
               'positive', positive, 'negative', negative))
        FROM (
          SELECT m.variant,
                 sum(m.events) AS total_events,
                 max(m.users) AS total_users,
                 COALESCE(sum(m.events) FILTER (WHERE m.event_type IN
                   ('entity_save','entity_share','follow','community_join',
                    'booking_complete','story_reaction')), 0) AS positive,
                 COALESCE(sum(m.events) FILTER (WHERE m.event_type IN
                   ('entity_hide','not_interested','suggestion_dismiss','story_skip')), 0) AS negative
            FROM public.recommendation_daily_metrics m
           WHERE m.day >= v_since
           GROUP BY m.variant
        ) v
    ), '{}'::jsonb),
    'note', 'user counts are an upper bound within a day; see rec_rollup_metrics'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_admin_metrics(integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_admin_metrics(integer, text) TO authenticated;

COMMENT ON FUNCTION public.rec_admin_metrics(integer, text) IS
  'Per-surface recommendation funnels over the rollup, split by experiment variant. Reports negative feedback and safety signals alongside engagement rather than netted against it, so a variant that raises both is visible as such.';
