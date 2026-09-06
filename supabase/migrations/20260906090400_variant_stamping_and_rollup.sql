-- Stamp the experiment variant on every behavioural event, and advance the rollup.
--
-- A TRIGGER RATHER THAN EDITING THE INGESTION FUNCTIONS. Three different functions write
-- to path_signal_events — rec_record_events, rec_bridge_short_engagement and the retained
-- paths_record_signals — and a variant stamped by only some of them would silently bias
-- every comparison toward whichever surfaces happened to be instrumented. One trigger
-- covers all present and future writers, and is a fraction of the code of duplicating
-- three large function bodies to add one assignment.

CREATE OR REPLACE FUNCTION public.path_signal_events_stamp_variant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  -- Only ever fills a gap. A writer that already resolved the variant keeps its value,
  -- and re-stamping an existing row would let a mid-experiment weight change rewrite
  -- history.
  IF NEW.variant IS NULL THEN
    NEW.variant := public.rec_experiment_variant(NEW.user_id, 'ranking');
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.path_signal_events_stamp_variant() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS path_signal_events_stamp_variant ON public.path_signal_events;
CREATE TRIGGER path_signal_events_stamp_variant
  BEFORE INSERT ON public.path_signal_events
  FOR EACH ROW EXECUTE FUNCTION public.path_signal_events_stamp_variant();

-- ---------------------------------------------------------------------------
-- Advance the metrics rollup on the same amortised schedule as retention.
--
-- rec_prune_retention is already called on a 2% sample of ingestion calls, which is
-- exactly the cadence wanted here: frequent enough that the dashboard is never far behind,
-- rare enough that it is not on the hot path. Reusing that hook rather than adding a
-- second sampling point keeps there being one answer to "when does background work run".
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_prune_retention(p_limit integer DEFAULT 500)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  lim jsonb;
  v_event_days integer;
  v_exposure_days integer;
  v_deleted integer := 0;
  v_budget integer := greatest(1, least(COALESCE(p_limit, 500), 5000));
BEGIN
  SELECT limits INTO lim FROM public.recommendation_settings WHERE id;
  IF lim IS NULL THEN RETURN 0; END IF;

  v_event_days    := greatest(7, COALESCE((lim->>'event_retention_days')::integer, 120));
  v_exposure_days := greatest(1, COALESCE((lim->>'exposure_retention_days')::integer, 45));

  -- Roll up BEFORE pruning. Deleting raw events that were never aggregated would lose
  -- them from the metrics permanently, and the watermark would skip straight past them.
  PERFORM public.rec_rollup_metrics(5000);

  WITH doomed AS (
    SELECT id FROM public.path_signal_events
     WHERE created_at < now() - make_interval(days => v_event_days)
     ORDER BY created_at
     LIMIT v_budget
  )
  DELETE FROM public.path_signal_events e USING doomed d WHERE e.id = d.id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  WITH doomed AS (
    SELECT user_id, entity_kind, entity_id FROM public.recommendation_exposures
     WHERE last_seen_at < now() - make_interval(days => v_exposure_days)
     ORDER BY last_seen_at
     LIMIT v_budget
  )
  DELETE FROM public.recommendation_exposures x USING doomed d
   WHERE x.user_id = d.user_id AND x.entity_kind = d.entity_kind AND x.entity_id = d.entity_id;

  DELETE FROM public.user_negative_feedback
   WHERE expires_at IS NOT NULL AND expires_at < now();

  RETURN v_deleted;
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_prune_retention(integer) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_prune_retention(integer) IS
  'Bounded maintenance pass: advances the metrics rollup, then prunes raw events, exposures and expired negative feedback. Rollup runs first so pruning can never discard events the metrics never saw.';
