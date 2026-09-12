-- =====================================================================================
-- Unified search, correction to part 2: the EXECUTE-grant trap on a SECURITY INVOKER RPC.
--
-- THE BUG
-- -------
-- search_hydrate_v1 is SECURITY INVOKER (deliberately - it is what makes every source
-- table's RLS apply under the caller's JWT). It called public.rec_excluded_user_ids(uuid)
-- to get the caller's block/mute set. That function is SECURITY DEFINER and, like most of
-- this database's internal helpers, holds NO EXECUTE grant for `authenticated` - it is
-- only ever reached from inside other DEFINER functions. So every real call failed with
--
--   42501: permission denied for function rec_excluded_user_ids
--
-- This is the same class of trap already recorded for worker_has_permission: a helper that
-- works perfectly when called from a DEFINER function, and fails the moment an INVOKER
-- function calls it, because the privilege context changes with it.
--
-- WHY NOT JUST GRANT EXECUTE ON rec_excluded_user_ids
-- ---------------------------------------------------
-- Because it takes the user id as an ARGUMENT. Granting it to `authenticated` would let
-- any signed-in user call rec_excluded_user_ids('<somebody else>') and read who that
-- person has blocked AND MUTED. A mute on this platform is specified as one-way and
-- silent; publishing mute lists to every user would break that guarantee outright.
--
-- Eleven other functions already call it with a caller-supplied id (rec_viewer_profile
-- passes p_user_id), so adding an auth.uid() guard inside it is not safe either.
--
-- THE FIX
-- -------
-- A self-scoped, argument-free wrapper, which is this codebase's established convention
-- for exactly this situation (ai_my_usage_status(), rec_my_profile()): the privileged
-- unscoped function stays ungranted, and the thing `authenticated` may call can only ever
-- return the caller's own data, because there is no argument with which to ask for
-- anyone else's.
--
-- HOW THE REPLACEMENT IS APPLIED
-- ------------------------------
-- search_hydrate_v1's body is ~300 lines and exactly ONE token in it changes. Re-typing
-- the whole function to alter one call is how a migration silently diverges from the
-- function it claims to be patching, so this reads the live definition, performs the one
-- documented substitution, and ASSERTS that it happened:
--
--   before:  public.rec_excluded_user_ids(v_uid)
--   after:   public.search_excluded_user_ids()
--
-- If the substring is ever absent the migration RAISES instead of quietly applying a
-- no-op, so this cannot leave the function half-patched.
-- =====================================================================================

CREATE OR REPLACE FUNCTION public.search_excluded_user_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT public.rec_excluded_user_ids((SELECT auth.uid()));
$function$;

REVOKE ALL ON FUNCTION public.search_excluded_user_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_excluded_user_ids() TO authenticated;

COMMENT ON FUNCTION public.search_excluded_user_ids() IS
  'Self-scoped wrapper over rec_excluded_user_ids: the caller''s own blocked/muted set. Exists because search_hydrate_v1 is SECURITY INVOKER and cannot execute the unscoped helper, which must stay ungranted since its uuid argument would otherwise expose any user''s mute list.';

DO $patch$
DECLARE
  v_def text;
  v_old CONSTANT text := 'public.rec_excluded_user_ids(v_uid)';
  v_new CONSTANT text := 'public.search_excluded_user_ids()';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.proname = 'search_hydrate_v1'
     AND pg_get_function_identity_arguments(p.oid) = 'p_candidates jsonb';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'search_hydrate_v1(jsonb) not found - cannot patch';
  END IF;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_hydrate_v1 does not contain %, refusing to apply a no-op patch', v_old;
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
END;
$patch$;

-- Prove the patch took, in the same transaction that applied it.
DO $verify$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'search_hydrate_v1'
       AND p.prosrc LIKE '%rec_excluded_user_ids(v_uid)%'
  ) THEN
    RAISE EXCEPTION 'search_hydrate_v1 still calls the ungranted helper';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'search_hydrate_v1'
       AND p.prosecdef = false
  ) THEN
    RAISE EXCEPTION 'search_hydrate_v1 must remain SECURITY INVOKER';
  END IF;
END;
$verify$;

NOTIFY pgrst, 'reload schema';
