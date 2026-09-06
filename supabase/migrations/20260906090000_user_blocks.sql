-- Platform-level blocking and muting.
--
-- This platform had no block system at all. Recommendation surfaces could therefore be
-- asked to rank a person the viewer never wants to see again, and the only defence was
-- that nothing had built people discovery yet. That is now no longer true, so this has to
-- exist before people recommendations are promoted anywhere.
--
-- TWO STRENGTHS, ONE TABLE. They are genuinely different product actions and collapsing
-- them would make one of them wrong:
--
--   block  SYMMETRIC and loud. Neither party is recommended to the other, on any surface,
--          and neither can message the other. It is a safety tool, so it must not be
--          possible to route around it by being the other party.
--   mute   ONE-WAY and quiet. The muter stops seeing the muted; the muted is unaffected,
--          is not told, and can still message. It is a taste tool, not a safety tool.
--
-- WHAT A BLOCK DOES *NOT* DO, and this is a deliberate product decision worth stating
-- because the alternative is tempting and wrong:
--
--   It does not delete history and it does not hide already-visible authorship. If A
--   blocks B, a post B wrote in a community A is in does not vanish, and B's name still
--   renders on it. Enforcing that would mean making profiles.id unreadable to the blocker,
--   and profiles is read by the feed, comments, messages, event attendance and admin —
--   a profile row disappearing mid-join renders a post with no author rather than no post.
--   The blast radius is the whole app, and the failure mode is silent corruption of
--   unrelated screens.
--
--   So the rule this migration implements is: blocking removes DISCOVERY and INTERACTION,
--   not the historical record. Every recommendation surface, people search, and direct
--   messaging are covered. Reading an already-reachable profile page is not.
--
-- Direction, stated explicitly because "A blocks B" is ambiguous in every product:
--
--   A blocks B  ->  A is never recommended B, anywhere.
--               ->  B is never recommended A, anywhere.  (symmetric: safety)
--               ->  A cannot message B; B cannot message A.
--               ->  Neither is told the block exists. B sees no error attributable to A.
--   A mutes B   ->  A is never recommended B.
--               ->  B is unaffected in every respect.
--
-- PERFORMANCE. The naive implementation is a correlated NOT EXISTS per candidate row,
-- which is an N+1 inside every ranking query. Instead rec_excluded_user_ids() resolves the
-- viewer's entire exclusion set ONCE per request into a uuid[], and surfaces filter with
-- `<> ALL(...)`. One index scan per request, not per row.

-- ---------------------------------------------------------------------------
-- 1. The table.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,

  kind text NOT NULL DEFAULT 'block' CHECK (kind IN ('block', 'mute')),
  -- Optional and never required of the user. A closed list so it cannot become a
  -- free-text field about another person.
  reason text CHECK (reason IS NULL OR reason IN (
    'harassment', 'spam', 'inappropriate', 'not_interested', 'other'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (blocker_id, blocked_id),
  -- Blocking yourself is always a bug, and it would silently remove the viewer from their
  -- own surfaces.
  CONSTRAINT user_blocks_not_self CHECK (blocker_id <> blocked_id)
);

-- The forward direction is the primary key. The REVERSE direction is what makes a block
-- symmetric, and it is queried just as often — without this index, "who has blocked me"
-- is a sequential scan on every recommendation request.
CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx
  ON public.user_blocks (blocked_id, kind);

COMMENT ON TABLE public.user_blocks IS
  'Platform blocking and muting. A block is symmetric and removes discovery plus messaging in both directions; a mute is one-way, silent, and affects only the muter''s own surfaces. Neither deletes history or hides existing authorship — see the migration header for why.';

-- ---------------------------------------------------------------------------
-- 2. Grants and RLS.
--
-- Readable by its owner so the settings screen can list who they blocked. NOT writable
-- directly: every write goes through an RPC that validates the target and rate-limits,
-- so a client cannot insert a row naming someone else as the blocker.
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.user_blocks FROM anon, authenticated;
REVOKE ALL ON public.user_blocks FROM anon;
GRANT SELECT ON public.user_blocks TO authenticated;

ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

-- Deliberately blocker-only, not "either party". Letting the blocked party read the row
-- would turn a silent safety action into a notification.
DROP POLICY IF EXISTS user_blocks_select_own ON public.user_blocks;
CREATE POLICY user_blocks_select_own ON public.user_blocks
  FOR SELECT TO authenticated
  USING (blocker_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. The eligibility primitives.
-- ---------------------------------------------------------------------------

-- Is there a BLOCK between these two, in either direction? Mutes deliberately do not
-- count here: a mute must never stop the muted party from doing anything.
--
-- Used in RLS and in triggers, so it is STABLE and takes both ids explicitly rather than
-- reading auth.uid() — the messaging check needs to evaluate it for a row, not a session.
CREATE OR REPLACE FUNCTION public.users_are_blocked(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_blocks b
     WHERE b.kind = 'block'
       AND ((b.blocker_id = p_a AND b.blocked_id = p_b)
         OR (b.blocker_id = p_b AND b.blocked_id = p_a))
  );
$function$;

REVOKE ALL ON FUNCTION public.users_are_blocked(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.users_are_blocked(uuid, uuid) TO authenticated;

COMMENT ON FUNCTION public.users_are_blocked(uuid, uuid) IS
  'True when a block exists in EITHER direction between two users. Mutes are excluded by design: a mute must never restrict the muted party.';

-- The whole exclusion set for one viewer, as an array, resolved once per request.
--
-- This is the function that keeps blocking cheap. Ranking queries filter with
-- `author_id <> ALL (v_excluded)` against a local array instead of running a correlated
-- subquery against user_blocks for every candidate row.
CREATE OR REPLACE FUNCTION public.rec_excluded_user_ids(p_user_id uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT COALESCE(array_agg(DISTINCT other), '{}'::uuid[])
    FROM (
      -- People this viewer blocked or muted.
      SELECT b.blocked_id AS other
        FROM public.user_blocks b
       WHERE b.blocker_id = p_user_id
      UNION
      -- People who blocked this viewer. Mutes are NOT included: a mute is one-way, so
      -- being muted must not remove the muter from the muted party's surfaces.
      SELECT b.blocker_id AS other
        FROM public.user_blocks b
       WHERE b.blocked_id = p_user_id AND b.kind = 'block'
    ) s;
$function$;

REVOKE ALL ON FUNCTION public.rec_excluded_user_ids(uuid) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.rec_excluded_user_ids(uuid) IS
  'Every user id that must be excluded from this viewer''s recommendations: people they blocked or muted, plus people who blocked them. Resolved once per request into an array so ranking avoids a per-row block join.';

-- ---------------------------------------------------------------------------
-- 4. Write path.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.block_user(
  p_user_id uuid,
  p_kind text DEFAULT 'block',
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_kind text := COALESCE(NULLIF(btrim(p_kind), ''), 'block');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id = v_uid THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE = '22023';
  END IF;
  IF v_kind NOT IN ('block', 'mute') THEN
    RAISE EXCEPTION 'Invalid kind' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE = '22023';
  END IF;

  -- Bounded so the table cannot be used to enumerate the user base or to build an
  -- arbitrarily large per-user exclusion array that every ranking request must load.
  IF NOT public.rec_rate_limit('user_block', 60, 3600) THEN
    RAISE EXCEPTION 'Too many requests. Please wait and try again.' USING ERRCODE = '53400';
  END IF;

  INSERT INTO public.user_blocks (blocker_id, blocked_id, kind, reason)
  VALUES (v_uid, p_user_id, v_kind, NULLIF(btrim(COALESCE(p_reason, '')), ''))
  ON CONFLICT (blocker_id, blocked_id) DO UPDATE
    SET kind = EXCLUDED.kind,
        reason = COALESCE(EXCLUDED.reason, public.user_blocks.reason),
        created_at = now();

  -- A block is also the strongest possible "not interested" signal. Recording it means
  -- the recommender stops surfacing this person's content even where the entity is not
  -- the person themselves (a service they provide, a community they created).
  INSERT INTO public.user_negative_feedback (user_id, scope, key, reason, expires_at)
  VALUES (v_uid, 'author', p_user_id::text, 'other', NULL)
  ON CONFLICT (user_id, scope, key) DO UPDATE
    SET expires_at = NULL, created_at = now();

  RETURN jsonb_build_object('ok', true, 'kind', v_kind);
END;
$function$;

REVOKE ALL ON FUNCTION public.block_user(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_user(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.unblock_user(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.user_blocks WHERE blocker_id = v_uid AND blocked_id = p_user_id;
  -- The paired negative-feedback row is removed too, so unblocking actually restores the
  -- person rather than leaving them permanently suppressed by an invisible leftover.
  DELETE FROM public.user_negative_feedback
   WHERE user_id = v_uid AND scope = 'author' AND key = p_user_id::text;

  RETURN jsonb_build_object('ok', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.unblock_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unblock_user(uuid) TO authenticated;

-- The viewer's own list, for a settings screen. Returns only people THEY acted on.
CREATE OR REPLACE FUNCTION public.my_blocked_users()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', p.id, 'kind', b.kind, 'fullName', p.full_name,
             'username', p.username, 'avatarUrl', p.avatar_url,
             'createdAt', b.created_at)
           ORDER BY b.created_at DESC)
      FROM public.user_blocks b
      JOIN public.profiles p ON p.id = b.blocked_id
     WHERE b.blocker_id = v_uid
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.my_blocked_users() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_blocked_users() TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. MESSAGING ENFORCEMENT.
--
-- Server-side, in the INSERT policy itself, so it holds regardless of which client or
-- route the write arrives through — the app writes direct messages both directly and via
-- the Worker's /api/social/message route, and a check in either one alone would be
-- bypassable by using the other.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Usuários enviam suas próprias mensagens diretas" ON public.direct_messages;
CREATE POLICY "Usuários enviam suas próprias mensagens diretas" ON public.direct_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = sender_id
    AND NOT public.users_are_blocked(sender_id, receiver_id)
  );

COMMENT ON POLICY "Usuários enviam suas próprias mensagens diretas" ON public.direct_messages IS
  'A user may insert only their own messages, and never to or from someone they are blocked with. The block half is symmetric on purpose: a blocked sender must not be able to reach the blocker by being the other party.';

-- Existing conversations stay READABLE after a block. Deleting or hiding history would
-- destroy evidence the blocker may need for a report, which is the opposite of what a
-- safety feature should do.
