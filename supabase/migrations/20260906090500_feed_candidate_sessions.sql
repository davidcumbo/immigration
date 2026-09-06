-- Server-side personalized Feed candidate generation, with stable pagination.
--
-- STATUS: backend is complete, tested and deployed. The CLIENT is deliberately NOT switched
-- over in this phase — see the note at the end and docs/recommendation-engine.md.
--
-- THE PROBLEM THIS SOLVES. The deployed feed reorders only within already-loaded pages,
-- because ranking across pages with an offset is unsafe: a score is a function of
-- behaviour, behaviour changes while you scroll, and a row whose score moves between
-- page 1 and page 2 is either served twice or skipped entirely. Neither is acceptable on
-- the app's front page, and "sort by score OFFSET n" has exactly that failure mode.
--
-- THE FIX: SNAPSHOT THE ORDERING, THEN PAGINATE THE SNAPSHOT.
-- Rank once, freeze the resulting id list, and page through the frozen list. Within a
-- session the order cannot move, so pagination is exact by construction rather than by
-- hoping scores are stable. This is the same reason the existing turismo cursor is keyset
-- rather than offset — it is the established shape here, applied to a ranked list.
--
-- The snapshot is bounded (a few hundred ids), short-lived, and per user. It is a cursor,
-- not a cache: it stores an ORDER, never content, so nothing in it can go stale or leak —
-- every post is re-fetched and re-authorized through the normal path when rendered.

CREATE TABLE IF NOT EXISTS public.recommendation_feed_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- The frozen ordering. Ids only.
  post_ids uuid[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Sessions are short-lived on purpose: a snapshot that outlives a browsing session
  -- becomes a stale feed that never shows anything new.
  expires_at timestamptz NOT NULL DEFAULT now() + interval '2 hours'
);

CREATE INDEX IF NOT EXISTS recommendation_feed_sessions_user_idx
  ON public.recommendation_feed_sessions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS recommendation_feed_sessions_expiry_idx
  ON public.recommendation_feed_sessions (expires_at);

COMMENT ON TABLE public.recommendation_feed_sessions IS
  'A frozen personalized post ordering for one viewer, paginated as a snapshot so cross-page ranking cannot duplicate or skip rows. Stores ids only — never content — so it is a cursor, not a cache.';

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.recommendation_feed_sessions FROM anon, authenticated;
REVOKE ALL ON public.recommendation_feed_sessions FROM anon, authenticated;
ALTER TABLE public.recommendation_feed_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS recommendation_feed_sessions_select_own ON public.recommendation_feed_sessions;
CREATE POLICY recommendation_feed_sessions_select_own ON public.recommendation_feed_sessions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- Open a session: rank once, freeze, return the first page.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_feed_open_session(
  p_pool integer DEFAULT 200,
  p_limit integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pool integer := greatest(20, least(COALESCE(p_pool, 200), 500));
  v_limit integer := greatest(1, least(COALESCE(p_limit, 20), 50));
  v_ids uuid[];
  v_session uuid;
  v_personalized boolean;
  v_payload jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT public.rec_rate_limit('feed_session', 60, 60) THEN
    RAISE EXCEPTION 'Too many requests. Please wait and try again.' USING ERRCODE = '53400';
  END IF;

  -- Reuse the SAME ranker the in-page reordering already uses, so there is one definition
  -- of a good feed rather than a second one that can drift from it.
  v_payload := public.rec_feed_posts(v_pool, 0);
  v_personalized := COALESCE((v_payload->>'personalized')::boolean, false);

  SELECT COALESCE(array_agg((i->>'id')::uuid ORDER BY ord), '{}'::uuid[])
    INTO v_ids
    FROM jsonb_array_elements(v_payload->'items') WITH ORDINALITY AS t(i, ord);

  IF array_length(v_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('sessionId', NULL, 'personalized', false,
                              'total', 0, 'items', '[]'::jsonb);
  END IF;

  -- Opportunistic cleanup, bounded to this caller's own stale snapshots.
  DELETE FROM public.recommendation_feed_sessions
   WHERE user_id = v_uid AND expires_at < now();

  INSERT INTO public.recommendation_feed_sessions (user_id, post_ids)
  VALUES (v_uid, v_ids)
  RETURNING id INTO v_session;

  RETURN jsonb_build_object(
    'sessionId', v_session,
    'personalized', v_personalized,
    'total', array_length(v_ids, 1),
    'items', public.rec_feed_session_page(v_session, 0, v_limit)
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- Read one page of a frozen snapshot.
--
-- Re-checks eligibility at READ time. The snapshot is minutes old, and in that window a
-- post can be deleted, moderated, or its author blocked — serving it because it was
-- eligible when the snapshot was taken would turn a cursor into a way to see removed
-- content. Ids that are no longer eligible are dropped from the page rather than
-- backfilled, so offsets stay exact.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rec_feed_session_page(
  p_session uuid,
  p_offset integer DEFAULT 0,
  p_limit integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ids uuid[];
  v_offset integer := greatest(0, COALESCE(p_offset, 0));
  v_limit integer := greatest(1, least(COALESCE(p_limit, 20), 50));
  v_excluded uuid[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT post_ids INTO v_ids
    FROM public.recommendation_feed_sessions
   WHERE id = p_session AND user_id = v_uid AND expires_at > now();
  IF v_ids IS NULL THEN RETURN '[]'::jsonb; END IF;

  v_excluded := public.rec_excluded_user_ids(v_uid);

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', p.id) ORDER BY s.ord)
      FROM unnest(v_ids) WITH ORDINALITY AS s(post_id, ord)
      JOIN public.posts p ON p.id = s.post_id
     WHERE s.ord > v_offset AND s.ord <= v_offset + v_limit
       -- Re-authorized at read time, not trusted from the snapshot.
       AND p.status = 'approved'
       AND (p.author_id IS NULL OR p.author_id <> ALL (v_excluded))
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_feed_open_session(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_feed_open_session(integer, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.rec_feed_session_page(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_feed_session_page(uuid, integer, integer) TO authenticated;

COMMENT ON FUNCTION public.rec_feed_open_session(integer, integer) IS
  'Ranks a bounded personalized post pool once and freezes the ordering into a short-lived session, so pages can be served from a stable order. The client is not yet switched onto this — see docs/recommendation-engine.md.';

-- ---------------------------------------------------------------------------
-- Client rollout flag. OFF: the frontend keeps its current in-page reordering, which is
-- what production runs today. Flipping it on is the entire switch, and flipping it back
-- is the entire rollback — no deploy either way.
-- ---------------------------------------------------------------------------
UPDATE public.recommendation_settings
   SET surfaces = surfaces || jsonb_build_object('home_feed_sessions', false)
 WHERE id;
