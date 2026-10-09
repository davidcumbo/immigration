-- =====================================================================================
-- rec_discovery_profile — the one read behind the Home Feed's discovery mix
--
-- The feed's suggestion cadence stopped being arithmetic (a rail at post 3, another at 13)
-- and became a share of the feed that moves with the reader: how many people and groups they
-- follow, whether the loaded pages hold anything from them, what they did today, and how they
-- have treated suggestions over the last week. Four of those five inputs live in the database.
--
-- WHY ONE FUNCTION. Before this, the people rail and the community rail each made their own
-- counting query on every feed open (two requests), and the week's record was not available to
-- the client at all — the tables that hold it (path_signal_events, recommendation_exposures)
-- carry no grants to anyone and are reachable only through the engine's own functions. This
-- answers all of it in one call, so the richer cadence costs FEWER requests than the one it
-- replaces. That is the standing rule for anything on the feed's path.
--
-- SECURITY DEFINER with no viewer argument: the viewer is always auth.uid(), so this cannot
-- be pointed at somebody else, and the follow/membership lists it returns are the caller's own
-- either way. Executable by authenticated only; anon has no business asking (and, since
-- 2026-08-27, no database access at all).
--
-- STABLE, not volatile: it reads and records nothing. Unlike rec_recommend, asking for a
-- discovery profile must not write an exposure.
--
-- The returned id lists are CAPPED. They exist to classify the ~40 items a feed draws, not to
-- ship somebody's entire social graph to the browser on every feed open; the newest edges are
-- the ones that matter for "is this post from someone I follow".
--
-- ADDITIVE. The frontend keeps the reads it already made as a fallback while this does not
-- exist (src/lib/discovery/client.ts, via isMissingRpc), so this migration and that deploy can
-- go in either order.
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.rec_discovery_profile(
  p_day_start timestamptz DEFAULT NULL,
  p_day_end timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  -- The reader's own calendar day, in their own timezone, which only the device knows. A
  -- window that is missing, inverted or implausibly wide falls back to the last 24 hours:
  -- "accompanied today" is a frequency input, never an authorization decision.
  v_start timestamptz;
  v_end timestamptz;
  v_followed uuid[];
  v_businesses uuid[];
  v_accompanying integer;
  v_communities integer;
  v_since timestamptz := now() - interval '7 days';
  v_positives integer;
  v_negatives integer;
  v_exposures integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF p_day_start IS NULL OR p_day_end IS NULL
     OR p_day_end <= p_day_start
     OR p_day_end - p_day_start > interval '48 hours' THEN
    -- "The last 24 hours", with no upper bound: the rows counted here are server-stamped, and
    -- an exclusive end of now() would drop an edge the caller cannot see coming (it dropped a
    -- follow made in the same transaction when this was first tested).
    v_start := now() - interval '24 hours';
    v_end := 'infinity'::timestamptz;
  ELSE
    v_start := p_day_start;
    v_end := p_day_end;
  END IF;

  -- ── Who this reader follows ──────────────────────────────────────────────────────────
  SELECT count(*)::integer INTO v_accompanying
    FROM public.user_follows WHERE follower_id = v_uid;

  SELECT COALESCE(array_agg(followed_id ORDER BY created_at DESC), '{}'::uuid[])
    INTO v_followed
    FROM (SELECT followed_id, created_at FROM public.user_follows
           WHERE follower_id = v_uid ORDER BY created_at DESC LIMIT 500) newest;

  SELECT COALESCE(array_agg(business_id), '{}'::uuid[]) INTO v_businesses
    FROM (SELECT business_id FROM public.business_followers
           WHERE user_id = v_uid ORDER BY created_at DESC LIMIT 200) pages;

  SELECT count(*)::integer INTO v_communities
    FROM public.group_members WHERE user_id = v_uid;

  -- ── The week's record ────────────────────────────────────────────────────────────────
  -- Discovery surfaces only: a like on a friend's post says nothing about whether this
  -- reader wants MORE from strangers, which is the only question the budget is asking.
  --
  -- BOUNDED ON PURPOSE. The budget reads RATIOS out of these three counts, so the most
  -- recent 2000 discovery events answer it exactly as well as 200000 would — and this runs
  -- on every feed open. Without the cap, a reader with a heavy week puts their whole week
  -- through the aggregate on each one; with it, the work per call has a ceiling whatever
  -- the table grows to. Measured against production on 2026-10-09 (24k events, the heaviest
  -- reader holding 7.3k of them): 2.9 ms bounded against 6.1 ms unbounded — the numbers are
  -- small today, the CEILING is the point. The index this is meant to ride is
  -- path_signal_events_user_recent_idx (user_id, created_at DESC); on a 28-profile table the
  -- planner still prefers the created_at index because user_id is barely selective yet, and
  -- the LIMIT is what keeps that choice cheap until it stops being made.
  WITH recent AS (
    SELECT event_type
      FROM public.path_signal_events
     WHERE user_id = v_uid
       AND created_at >= v_since
       AND COALESCE(surface, '') IN ('home_feed', 'stories', 'people', 'communities', 'shorts')
     ORDER BY created_at DESC
     LIMIT 2000
  )
  SELECT
    count(*) FILTER (WHERE event_type IN (
      'recommendation_click', 'follow', 'community_join', 'entity_save', 'entity_share', 'entity_open'
    ))::integer,
    count(*) FILTER (WHERE event_type IN (
      'suggestion_dismiss', 'not_interested', 'entity_hide'
    ))::integer,
    count(*) FILTER (WHERE event_type IN (
      'recommendation_impression', 'entity_impression'
    ))::integer
    INTO v_positives, v_negatives, v_exposures
    FROM recent;

  RETURN jsonb_build_object(
    'accompanying', v_accompanying,
    'communities', v_communities,
    'added_today', (SELECT count(*)::integer FROM public.user_follows
                     WHERE follower_id = v_uid AND created_at >= v_start AND created_at < v_end),
    'joined_today', (SELECT count(*)::integer FROM public.group_members
                      WHERE user_id = v_uid AND joined_at >= v_start AND joined_at < v_end),
    'positives', v_positives,
    'negatives', v_negatives,
    'exposures', v_exposures,
    'followed_user_ids', to_jsonb(v_followed),
    'followed_business_ids', to_jsonb(v_businesses)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_discovery_profile(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_discovery_profile(timestamptz, timestamptz) TO authenticated;

-- PostgREST caches the schema. Without this it answers PGRST202 for a function it has not
-- introspected yet, and every caller takes the frontend's three-read fallback until its next
-- reload (which this project sees ~53 times a day for reasons of its own). The reload lands a
-- few seconds after the notify.
NOTIFY pgrst, 'reload schema';

COMMENT ON FUNCTION public.rec_discovery_profile(timestamptz, timestamptz) IS
  'One read for the Home Feed discovery mix: the caller''s follow/membership sets (capped), '
  'their network sizes, what they followed or joined in their own day, and the engine''s '
  '7-day record of how they treat suggestions (the most recent 2000 events). auth.uid() only; '
  'records nothing.';
