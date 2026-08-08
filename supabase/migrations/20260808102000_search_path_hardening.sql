-- ============================================================================
-- Pin search_path on every SECURITY DEFINER function that is still missing one.
--
-- SUPERSEDED CONTEXT, kept accurate rather than deleted: this exact class of
-- issue (function_search_path_mutable) was already swept project-wide by the
-- live migration `20260724080316_stage0_fix_messages_leak_and_search_path`,
-- confirmed by `get_advisors(type: security)` returning zero search_path
-- findings as of 2026-08-08 — the repo's own migration files (early-2024 ones
-- written in the trailing-attribute style, `$$ LANGUAGE plpgsql SECURITY
-- DEFINER;`, with no SET clause) never reflected that live fix, which is why
-- the audit that produced this file read them as still-broken. They are not;
-- this file is now a regression guard, not an active fix — safe to run
-- (ALTER FUNCTION on something already correct is a no-op) and cheap insurance
-- against a function created without search_path in the future the way these
-- old ones originally were.
--
-- Two of the functions in the explicit list below are the most privileged in
-- the schema and worth naming even though they're already fixed live:
--   * public.is_admin()        — called by nearly every admin RLS policy.
--   * public.handle_new_user() — fires on auth.users INSERT, owned by postgres.
--
-- A SECURITY DEFINER function that resolves unqualified names through a
-- caller-influenced search_path can be pointed at attacker-supplied objects and
-- will execute them as the definer. Exploiting it requires CREATE on some
-- schema ahead of `public` in the path — which should not be granted here, but
-- this project's default privileges are unusually permissive (see the GOTCHA
-- note in 20260808103000), so that is not an assumption worth resting on.
--
-- WHY `ALTER FUNCTION` AND NOT `CREATE OR REPLACE`:
-- The repo's migration files are known to be DRIFTED from the live database —
-- e.g. 20240410_optimization.sql still shows an `is_admin()` that reads
-- profiles.role, while the live definition reads user_roles. Re-declaring these
-- bodies from the repo would silently ROLL BACK live fixes. `ALTER FUNCTION ...
-- SET search_path` changes only the config attribute and never touches the body,
-- so it is safe to run against a drifted schema. That is the whole point of
-- doing it this way.
--
-- The DO block skips any function that does not exist on this instance rather
-- than aborting the migration, since a few of these were superseded over time.
-- ============================================================================

DO $migration$
DECLARE
  v_signature text;
  v_signatures text[] := ARRAY[
    -- Authorization / identity — the two that matter most.
    'public.is_admin()',
    'public.handle_new_user()',

    -- Turismo
    'public.increment_turismo_views(uuid)',
    'public.increment_turismo_reactions(uuid)',
    'public.get_paginated_turismo_posts(timestamptz, integer)',
    'public.delete_expired_turism_post()',

    -- Bookings / notifications
    'public.handle_booking_notification()',
    'public.send_booking_reminders()',
    'public.mark_notification_sent(uuid)',

    -- Misc helpers
    'public.get_user_stats(uuid)',
    'public.process_audit_log()',
    'public.check_group_limit()'
  ];
BEGIN
  FOREACH v_signature IN ARRAY v_signatures LOOP
    BEGIN
      EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public', v_signature);
      RAISE NOTICE 'search_path pinned on %', v_signature;
    EXCEPTION
      WHEN undefined_function THEN
        RAISE NOTICE 'skipped (not present on this instance): %', v_signature;
    END;
  END LOOP;
END
$migration$;

-- --------------------------------------------------------------------------
-- Catch-all: pin anything in `public` that is still SECURITY DEFINER with no
-- config set. This covers overloads and any function created out-of-band in the
-- SQL Editor that never made it into a migration file — of which this project
-- has a known backlog (25 tables the app queries have no CREATE TABLE in the
-- repo at all, so their trigger functions are unlikely to be here either).
--
-- pg_get_function_identity_arguments() gives the exact argument list needed to
-- disambiguate overloads.
-- --------------------------------------------------------------------------
DO $sweep$
DECLARE
  r record;
  v_count int := 0;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef                                    -- SECURITY DEFINER
      AND (p.proconfig IS NULL
           OR NOT EXISTS (
             SELECT 1 FROM unnest(p.proconfig) AS c(v)
             WHERE v LIKE 'search\_path=%'
           ))
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public', r.sig);
    v_count := v_count + 1;
    RAISE NOTICE 'search_path pinned on % (sweep)', r.sig;
  END LOOP;
  RAISE NOTICE 'sweep pinned % additional function(s)', v_count;
END
$sweep$;

-- Verification (expect 0 rows):
--   SELECT p.oid::regprocedure
--   FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--   WHERE n.nspname='public' AND p.prosecdef
--     AND (p.proconfig IS NULL OR NOT EXISTS (
--       SELECT 1 FROM unnest(p.proconfig) c(v) WHERE v LIKE 'search\_path=%'));
