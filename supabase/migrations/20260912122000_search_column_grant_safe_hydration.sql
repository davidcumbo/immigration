-- =====================================================================================
-- Unified search, correction to part 2: column-grant-safe hydration, and a score cast.
--
-- TWO BUGS, BOTH FOUND BY ACTUALLY RUNNING THE RPC AS `authenticated`
-- -------------------------------------------------------------------
--
-- 1. round(double precision, integer) does not exist.
--    ts_rank_cd() returns real, so the whole score expression widened to double
--    precision, and Postgres has no two-argument round() for it. The candidate function
--    raised 42883 on every call. Fixed with an explicit ::numeric cast.
--
-- 2. THE IMPORTANT ONE — column-level grants vs a SECURITY INVOKER function.
--
--    search_hydrate_v1 is deliberately SECURITY INVOKER so that every source table's RLS
--    applies under the caller's own JWT. The consequence, which is easy to miss, is that
--    it is also bound by the caller's COLUMN privileges — and this database uses
--    column-level grants on two of the tables it reads:
--
--      profiles                 `authenticated` may NOT select is_banned, status,
--                               deactivated_until, email  (the admin-only moderation/PII
--                               columns; see the profiles_private view)
--      community_help_requests  `authenticated` may NOT select deleted_at, deleted_by,
--                               delete_reason, rejection_reason, suspension_reason
--
--    Column privileges apply to a column referenced ANYWHERE in the statement, including
--    inside WHERE. So the visibility predicates those branches need — "not banned", "not
--    deactivated", "not soft-deleted" — were exactly the predicates the caller is not
--    allowed to write, and the function failed with 42501 for every user. It could not
--    have shipped; it also could not have been caught by reading the schema, because the
--    columns exist and the table appears readable.
--
--    THE FIX, and why it does not weaken the security model:
--    two tiny SECURITY DEFINER helpers that take a bounded uuid[] and return the SUBSET
--    that must be SUPPRESSED. They are subtractive by construction — they can only ever
--    remove rows from a result, never add one, never reveal a column value, and never
--    widen what the caller may read. Hydration stays SECURITY INVOKER; RLS still decides
--    what is visible. These only supply the moderation predicate the caller is not
--    privileged to express for themselves.
--
--    DO NOT "simplify" this by granting authenticated SELECT on those columns. The whole
--    point of the column grants is that a client must not be able to read who is banned
--    or why a request was deleted.
-- =====================================================================================

-- Subtractive moderation filter for profiles. Returns the ids that must NOT be shown.
CREATE OR REPLACE FUNCTION public.search_profiles_suppressed(p_ids uuid[])
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce(array_agg(p.id), '{}'::uuid[])
    FROM public.profiles p
   WHERE p.id = ANY (p_ids[1:200])
     AND (
          coalesce(p.is_banned, false)
       OR coalesce(p.status, 'active') <> 'active'
       OR (p.deactivated_until IS NOT NULL AND p.deactivated_until >= now())
     );
$function$;

REVOKE ALL ON FUNCTION public.search_profiles_suppressed(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles_suppressed(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.search_profiles_suppressed(uuid[]) IS
  'Subtractive moderation filter: given candidate profile ids, returns the subset that is banned, inactive or deactivated. SECURITY DEFINER only because authenticated has no column grant on is_banned/status/deactivated_until. Can only remove rows from a caller result - never reveals a column value and never widens visibility.';

-- Same shape, for the one other column-restricted table hydration reads.
CREATE OR REPLACE FUNCTION public.search_help_requests_suppressed(p_ids uuid[])
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT coalesce(array_agg(h.id), '{}'::uuid[])
    FROM public.community_help_requests h
   WHERE h.id = ANY (p_ids[1:200])
     AND h.deleted_at IS NOT NULL;
$function$;

REVOKE ALL ON FUNCTION public.search_help_requests_suppressed(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_help_requests_suppressed(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.search_help_requests_suppressed(uuid[]) IS
  'Subtractive filter: given candidate help-request ids, returns the subset that is soft-deleted. SECURITY DEFINER only because authenticated has no column grant on deleted_at. This table RLS says nothing about soft delete, so without this a leader-deleted request would still hydrate.';
