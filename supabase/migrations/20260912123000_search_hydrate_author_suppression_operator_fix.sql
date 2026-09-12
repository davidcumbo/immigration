-- =====================================================================================
-- Unified search, correction to part 2: `= ANY (scalar subquery returning an array)`.
--
-- `au.id = ANY ((SELECT ids FROM suppressed_authors))` is parsed as ANY(subquery), not
-- ANY(array): Postgres compares au.id against each ROW the subquery returns, and each row
-- IS a uuid[], so it fails with
--
--   42883: operator does not exist: uuid = uuid[]
--
-- The array form of ANY only applies when the operand is an array EXPRESSION, which a
-- sub-SELECT is not. The sibling uses in the same function (`p.id = ANY (s.profiles)`) are
-- correct, because there the operand is a plain uuid[] COLUMN of a joined CTE — which is
-- exactly why this one was easy to miss.
--
-- Rewritten with the containment operator, which is unambiguous either way.
--
-- Applied as a read-substitute-assert patch rather than a re-typed function body: exactly
-- one expression changes in ~300 lines, and re-typing the rest is how a migration silently
-- diverges from the function it claims to patch.
-- =====================================================================================

DO $patch$
DECLARE
  v_def text;
  v_old CONSTANT text := 'NOT (au.id = ANY ((SELECT ids FROM suppressed_authors)))';
  v_new CONSTANT text := 'NOT ((SELECT ids FROM suppressed_authors) @> ARRAY[au.id])';
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'search_hydrate_v1'
     AND pg_get_function_identity_arguments(p.oid) = 'p_candidates jsonb';

  IF v_def IS NULL THEN
    RAISE EXCEPTION 'search_hydrate_v1(jsonb) not found - cannot patch';
  END IF;
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'search_hydrate_v1 does not contain the expected ANY(subquery) form, refusing a no-op patch';
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
END;
$patch$;

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname='public' AND p.proname='search_hydrate_v1'
       AND p.prosecdef = false
       AND p.prosrc LIKE '%@> ARRAY[au.id]%'
       AND p.prosrc LIKE '%search_excluded_user_ids()%'
  ) THEN
    RAISE EXCEPTION 'search_hydrate_v1 did not end up in the expected state';
  END IF;
END;
$verify$;

NOTIFY pgrst, 'reload schema';
