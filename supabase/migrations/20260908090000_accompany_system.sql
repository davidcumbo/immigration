-- "Acompanhar" — the person-to-person social relationship system (product terms:
-- Acompanhar/Acompanhando/Companheiro/Companheiros; internal name stays technical, as the
-- brief explicitly allows).
--
-- ARCHITECTURE DECISION, stated up front because it is the one place this migration departs
-- from "one unified graph" and it needs the reasoning on record.
--
-- This platform ALREADY has a follow-like table: business_followers (profiles -> business_
-- profiles), fully built — trigger-maintained followers_count, RLS, a Worker-routed rate-
-- limited write path (`/api/social/follow`), and a live component (FollowBusinessButton) used
-- on BusinessPage, AdminBusinessDetail and Shorts. §1 of the brief says to inspect first and
-- extend existing infrastructure rather than duplicate it, and §41 forbids redesigning
-- existing recommendation/profile systems. Folding business_followers into a new polymorphic
-- table would be exactly that: a schema migration of an already-working, already-tested edge
-- with no functional gain, for the sake of a single table.
--
-- So: user_follows below is NEW and handles ONLY the genuinely missing edge, profiles ->
-- profiles. Specialists keep using business_followers, untouched, and this migration only
-- relabels its user-facing copy to the "Acompanhar" vocabulary (see the i18n changes in the
-- same commit) and teaches the recommendation engine to read both sets as one signal (next
-- migration). That is where "one unified account relationship graph" (§7) actually lives for
-- this phase: at the read/ranking layer, not in storage.
--
-- Everything else here mirrors user_blocks (20260906090000) on purpose: same PK shape, same
-- "RLS lets you read your own edges, every write goes through a validated RPC" split, same
-- rate-limiting primitive (rec_rate_limit), same notification-dedupe idiom as
-- shorts_notify_author. Reusing conventions that are already tested beats inventing new ones.

-- ---------------------------------------------------------------------------
-- 1. The table.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_follows (
  follower_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  followed_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (follower_id, followed_id),
  CONSTRAINT user_follows_not_self CHECK (follower_id <> followed_id)
);

-- The primary key already serves "who do I accompany" (follower_id, *). The reverse
-- direction — "who accompanies me", and the mutual-companion lookups the recommendation
-- engine does from the other side — is queried just as often, so it gets its own index for
-- the same reason user_blocks_blocked_idx exists.
CREATE INDEX IF NOT EXISTS user_follows_followed_idx
  ON public.user_follows (followed_id, follower_id);

COMMENT ON TABLE public.user_follows IS
  'Directional person-to-person "Acompanhar" relationships. A row means follower_id accompanies followed_id; follower_id is then a Companheiro of followed_id. Specialist/business follows stay on business_followers — see the migration header for why this is deliberately not one polymorphic table.';

-- ---------------------------------------------------------------------------
-- 2. Denormalised counters, same trigger shape as sync_business_followers_count
--    (20260726000004_business_followers.sql). profiles has no column-level grants anywhere
--    in this codebase (PII goes through the separate profiles_private view instead), so
--    adding columns here cannot narrow an existing grant.
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS companions_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS accompanying_count integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.profiles.companions_count IS
  'Denormalised count of accounts that accompany this profile (Companheiros). Kept in sync by sync_user_follows_count; never computed with COUNT(*) on read.';
COMMENT ON COLUMN public.profiles.accompanying_count IS
  'Denormalised count of accounts this profile accompanies (Acompanhando). Kept in sync by sync_user_follows_count.';

CREATE OR REPLACE FUNCTION public.sync_user_follows_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.profiles SET accompanying_count = accompanying_count + 1 WHERE id = NEW.follower_id;
    UPDATE public.profiles SET companions_count   = companions_count + 1   WHERE id = NEW.followed_id;
    RETURN NEW;
  ELSE
    UPDATE public.profiles SET accompanying_count = GREATEST(accompanying_count - 1, 0) WHERE id = OLD.follower_id;
    UPDATE public.profiles SET companions_count   = GREATEST(companions_count - 1, 0)   WHERE id = OLD.followed_id;
    RETURN OLD;
  END IF;
END;
$fn$;

DROP TRIGGER IF EXISTS user_follows_count_sync ON public.user_follows;
CREATE TRIGGER user_follows_count_sync
  AFTER INSERT OR DELETE ON public.user_follows
  FOR EACH ROW EXECUTE FUNCTION public.sync_user_follows_count();

-- ---------------------------------------------------------------------------
-- 3. Grants and RLS. Same split as user_blocks: readable for your own edges (either
--    direction — unlike a block, being accompanied is not something to hide from the other
--    party), never writable directly.
-- ---------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.user_follows FROM anon, authenticated;
REVOKE ALL ON public.user_follows FROM anon;
GRANT SELECT ON public.user_follows TO authenticated;

ALTER TABLE public.user_follows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_follows_select_own ON public.user_follows;
CREATE POLICY user_follows_select_own ON public.user_follows
  FOR SELECT TO authenticated
  USING (follower_id = (SELECT auth.uid()) OR followed_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- 4. Write path.
-- ---------------------------------------------------------------------------

-- Internal only — called from follow_user after every validation (target eligible, not
-- self, no block) has already passed, never reachable directly from a client. Same
-- dedupe-key idiom as shorts_notify_author: re-following after an unfollow does not
-- re-notify, which is a deliberate, minor product choice (the target already knows the
-- relationship exists) rather than an oversight.
CREATE OR REPLACE FUNCTION public.notify_new_follow(p_follower_id uuid, p_target_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_name text;
BEGIN
  SELECT COALESCE(NULLIF(btrim(full_name), ''), 'Alguém') INTO v_name
    FROM public.profiles WHERE id = p_follower_id;

  INSERT INTO public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
  VALUES (
    p_target_id, 'new_companion', 'Novo companheiro',
    v_name || ' começou a acompanhar-te.', 'sent',
    '/profile/' || p_follower_id,
    'follow:' || p_follower_id || ':' || p_target_id
  )
  ON CONFLICT (dedupe_key) DO NOTHING;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_new_follow(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.follow_user(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_rows integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id = v_uid THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE = '22023';
  END IF;

  -- Target must exist and be an eligible, discoverable account — the same bar
  -- rec_surface_people already holds every people-recommendation candidate to.
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles pr
     WHERE pr.id = p_user_id
       AND NOT COALESCE(pr.is_banned, false)
       AND COALESCE(pr.status, 'active') = 'active'
       AND (pr.deactivated_until IS NULL OR pr.deactivated_until < now())
  ) THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE = '22023';
  END IF;

  -- Symmetric: a block in EITHER direction forbids the edge, matching §4's "B cannot
  -- accompany A while block exists / A cannot accompany B while block exists".
  IF public.users_are_blocked(v_uid, p_user_id) THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE = '22023';
  END IF;

  -- Accompanying is an ordinary, frequent browsing action rather than a safety action
  -- (contrast block_user's 60/hour), so the abuse-prevention budget is wider.
  IF NOT public.rec_rate_limit('user_follow', 300, 3600) THEN
    RAISE EXCEPTION 'Too many requests. Please wait and try again.' USING ERRCODE = '53400';
  END IF;

  INSERT INTO public.user_follows (follower_id, followed_id)
  VALUES (v_uid, p_user_id)
  ON CONFLICT (follower_id, followed_id) DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;

  -- Only notify on a row that is actually new — calling this twice must stay silent the
  -- second time, both for the relationship (idempotent per §5) and for the notification.
  IF v_rows > 0 THEN
    PERFORM public.notify_new_follow(v_uid, p_user_id);
  END IF;

  RETURN jsonb_build_object('ok', true, 'following', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.follow_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.follow_user(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.unfollow_user(p_user_id uuid)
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

  -- No rate limit, matching unblock_user: undoing a relationship is never the abuse case.
  DELETE FROM public.user_follows WHERE follower_id = v_uid AND followed_id = p_user_id;

  RETURN jsonb_build_object('ok', true, 'following', false);
END;
$function$;

REVOKE ALL ON FUNCTION public.unfollow_user(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unfollow_user(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. Reads.
-- ---------------------------------------------------------------------------

-- One cheap check for a single profile's action button — following/followedBy, nothing
-- else. Mirrors rec_relationship_status exactly in shape and intent.
CREATE OR REPLACE FUNCTION public.rec_accompany_status(p_user_id uuid)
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
  IF p_user_id IS NULL OR p_user_id = v_uid THEN
    RETURN jsonb_build_object('following', false, 'followedBy', false);
  END IF;

  RETURN jsonb_build_object(
    'following', EXISTS (
      SELECT 1 FROM public.user_follows WHERE follower_id = v_uid AND followed_id = p_user_id),
    'followedBy', EXISTS (
      SELECT 1 FROM public.user_follows WHERE follower_id = p_user_id AND followed_id = v_uid)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_accompany_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_accompany_status(uuid) TO authenticated;

-- Batch resolution for cards/lists (§12): one round trip for N profiles instead of N.
-- Bounded to 200 — generous for any single page of cards, cheap enough to carry.
CREATE OR REPLACE FUNCTION public.rec_accompany_status_batch(p_user_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ids uuid[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT array_agg(DISTINCT x) INTO v_ids
    FROM unnest(COALESCE(p_user_ids, '{}'::uuid[])) x
   WHERE x IS NOT NULL AND x <> v_uid;
  v_ids := v_ids[1:200];

  RETURN COALESCE((
    SELECT jsonb_object_agg(pid::text, jsonb_build_object(
             'following', EXISTS (
               SELECT 1 FROM public.user_follows WHERE follower_id = v_uid AND followed_id = pid),
             'followedBy', EXISTS (
               SELECT 1 FROM public.user_follows WHERE follower_id = pid AND followed_id = v_uid)
           ))
      FROM unnest(v_ids) pid
  ), '{}'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.rec_accompany_status_batch(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rec_accompany_status_batch(uuid[]) TO authenticated;

-- Companheiros: who accompanies p_user_id. Any signed-in viewer may call this for any
-- profile (§9 — the list is public between non-blocked accounts, the same openness level
-- profile pages already have on this platform; there is no private-account concept anywhere
-- in HIMMIH today, so a request-to-follow/approval flow is out of scope for this pass — see
-- the final report). What IS enforced: an entry the viewer has blocked or muted, or who has
-- blocked the viewer, never appears, in either direction.
CREATE OR REPLACE FUNCTION public.list_companions(
  p_user_id uuid, p_limit integer DEFAULT 40, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_excluded uuid[];
  v_limit integer := greatest(1, least(COALESCE(p_limit, 40), 100));
  v_offset integer := greatest(0, COALESCE(p_offset, 0));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE = '22023';
  END IF;

  v_excluded := public.rec_excluded_user_ids(v_uid);

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', p.id, 'fullName', p.full_name, 'username', p.username,
             'avatarUrl', p.avatar_url, 'profession', p.profession,
             'createdAt', uf.created_at, 'accompanying', (v.follower_id IS NOT NULL)
           ) ORDER BY uf.created_at DESC)
      FROM public.user_follows uf
      JOIN public.profiles p ON p.id = uf.follower_id
      LEFT JOIN public.user_follows v ON v.follower_id = v_uid AND v.followed_id = p.id
     WHERE uf.followed_id = p_user_id
       AND NOT (p.id = ANY (v_excluded))
       AND NOT COALESCE(p.is_banned, false)
       AND COALESCE(p.status, 'active') = 'active'
     OFFSET v_offset LIMIT v_limit
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.list_companions(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_companions(uuid, integer, integer) TO authenticated;

-- Acompanhando: who p_user_id accompanies. Same shape and same privacy discipline.
CREATE OR REPLACE FUNCTION public.list_accompanying(
  p_user_id uuid, p_limit integer DEFAULT 40, p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_excluded uuid[];
  v_limit integer := greatest(1, least(COALESCE(p_limit, 40), 100));
  v_offset integer := greatest(0, COALESCE(p_offset, 0));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE = '22023';
  END IF;

  v_excluded := public.rec_excluded_user_ids(v_uid);

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', p.id, 'fullName', p.full_name, 'username', p.username,
             'avatarUrl', p.avatar_url, 'profession', p.profession,
             'createdAt', uf.created_at, 'accompanying', (v.follower_id IS NOT NULL)
           ) ORDER BY uf.created_at DESC)
      FROM public.user_follows uf
      JOIN public.profiles p ON p.id = uf.followed_id
      LEFT JOIN public.user_follows v ON v.follower_id = v_uid AND v.followed_id = p.id
     WHERE uf.follower_id = p_user_id
       AND NOT (p.id = ANY (v_excluded))
       AND NOT COALESCE(p.is_banned, false)
       AND COALESCE(p.status, 'active') = 'active'
     OFFSET v_offset LIMIT v_limit
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.list_accompanying(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_accompanying(uuid, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Blocking integration (§4). Reproduces block_user's full phase-2 body
--    (20260906090000_user_blocks.sql) with one addition: a BLOCK (never a mute) tears down
--    any accompany edge in either direction, transactionally with the block itself. Unblock
--    intentionally does NOT restore it — §4 requires the user to choose to accompany again.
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

  IF NOT public.rec_rate_limit('user_block', 60, 3600) THEN
    RAISE EXCEPTION 'Too many requests. Please wait and try again.' USING ERRCODE = '53400';
  END IF;

  INSERT INTO public.user_blocks (blocker_id, blocked_id, kind, reason)
  VALUES (v_uid, p_user_id, v_kind, NULLIF(btrim(COALESCE(p_reason, '')), ''))
  ON CONFLICT (blocker_id, blocked_id) DO UPDATE
    SET kind = EXCLUDED.kind,
        reason = COALESCE(EXCLUDED.reason, public.user_blocks.reason),
        created_at = now();

  INSERT INTO public.user_negative_feedback (user_id, scope, key, reason, expires_at)
  VALUES (v_uid, 'author', p_user_id::text, 'other', NULL)
  ON CONFLICT (user_id, scope, key) DO UPDATE
    SET expires_at = NULL, created_at = now();

  -- NEW: a block removes any accompany edge in EITHER direction. A mute must not touch it
  -- — muting is a quiet taste tool, not a relationship-ending one.
  IF v_kind = 'block' THEN
    DELETE FROM public.user_follows
     WHERE (follower_id = v_uid AND followed_id = p_user_id)
        OR (follower_id = p_user_id AND followed_id = v_uid);
  END IF;

  RETURN jsonb_build_object('ok', true, 'kind', v_kind);
END;
$function$;

REVOKE ALL ON FUNCTION public.block_user(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_user(uuid, text, text) TO authenticated;

COMMENT ON FUNCTION public.block_user(uuid, text, text) IS
  'Creates or updates a block/mute. A block (not a mute) also tears down any accompany edge between the two accounts in either direction — see the accompany-system migration header.';

-- ---------------------------------------------------------------------------
-- 7. Event vocabulary: one new type, 'unfollow', alongside the already-existing 'follow'
--    (event_weights already has follow=5.0 from the ingestion migration). Mirrors
--    community_leave (-3.0): a mild relationship-removal signal, explicitly NOT a safety
--    signal — §18 forbids treating an unfollow like a "not interested".
--
--    Both the table CHECK and the rec_record_events allowlist must change together, per the
--    "three places" trap documented on this codebase (RecEventType, the CHECK, the
--    allowlist) — this migration and the next both update all three.
-- ---------------------------------------------------------------------------
ALTER TABLE public.path_signal_events DROP CONSTRAINT IF EXISTS path_signal_events_event_type_check;
ALTER TABLE public.path_signal_events
  ADD CONSTRAINT path_signal_events_event_type_check CHECK (event_type IN (
    'video_impression', 'video_open', 'video_watch', 'video_complete', 'video_repeat',
    'video_save', 'video_share', 'related_click', 'related_impression', 'quick_abandon',
    'search', 'country_view',
    'job_view', 'accommodation_view', 'specialist_view', 'community_view', 'event_view',
    'path_impression', 'path_open', 'path_dismiss', 'path_action_click', 'path_return',
    'path_contextual_impression', 'path_contextual_open',
    'not_interested',
    'entity_impression', 'entity_open', 'entity_dwell', 'entity_save', 'entity_share',
    'entity_hide', 'entity_report',
    'profile_open', 'follow', 'unfollow', 'suggestion_dismiss',
    'community_join', 'community_leave', 'community_participate',
    'service_view', 'contact_initiated', 'booking_start', 'booking_complete',
    'story_open', 'story_complete', 'story_skip', 'story_reaction',
    'blog_view',
    'recommendation_impression', 'recommendation_click'
  ));

UPDATE public.recommendation_settings
   SET event_weights = event_weights || jsonb_build_object('unfollow', -3.0)
 WHERE id;

NOTIFY pgrst, 'reload schema';
