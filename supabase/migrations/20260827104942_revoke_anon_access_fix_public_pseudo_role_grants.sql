-- Corrective follow-up to 20260827104755_revoke_all_anon_access_require_authentication.
--
-- That migration's function-lockdown step revoked EXECUTE FROM anon on every app RPC it
-- found anon-reachable, but verification afterward showed get_paginated_turismo_posts
-- still executable by anon. Root cause: Postgres auto-grants EXECUTE on newly created
-- functions to the PUBLIC pseudo-role by default (unlike tables, which never default to
-- PUBLIC). This function's ACL held `=X/postgres` — a PUBLIC grant, not an anon-specific
-- one — so `REVOKE ... FROM anon` was a legal no-op: anon's effective access flowed
-- through PUBLIC the whole time, untouched by that statement. Every role WITHOUT its own
-- separate explicit grant inherits through PUBLIC, so this affects anon and nothing else
-- here: authenticated and service_role already hold their own independent grant entries
-- on every one of these functions and are unaffected by revoking PUBLIC's.
--
-- (A first attempt at this fix used has_function_privilege('PUBLIC', ...) to detect the
-- pseudo-grant, but 'PUBLIC' is a keyword, not a row in pg_roles, so that raised 42704 and
-- rolled back with no effect. The correct check is aclexplode(proacl), which reports
-- grantee = 0 for a PUBLIC grant.)

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT DISTINCT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN LATERAL aclexplode(p.proacl) a ON true
    WHERE n.nspname = 'public'
      AND a.privilege_type = 'EXECUTE'
      AND (a.grantee = 0 OR a.grantee = 'anon'::regrole)
      AND p.proname NOT IN (
        'gin_extract_query_trgm','gin_extract_value_trgm','gin_trgm_consistent',
        'gin_trgm_triconsistent','gtrgm_compress','gtrgm_consistent','gtrgm_decompress',
        'gtrgm_distance','gtrgm_in','gtrgm_options','gtrgm_out','gtrgm_penalty',
        'gtrgm_picksplit','gtrgm_same','gtrgm_union','set_limit','show_limit','show_trgm',
        'similarity','similarity_dist','similarity_op','strict_word_similarity',
        'strict_word_similarity_commutator_op','strict_word_similarity_dist_commutator_op',
        'strict_word_similarity_dist_op','strict_word_similarity_op','word_similarity',
        'word_similarity_commutator_op','word_similarity_dist_commutator_op',
        'word_similarity_dist_op','word_similarity_op'
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon, PUBLIC', r.signature);
    -- authenticated/service_role hold their own explicit grants already (confirmed via
    -- proacl inspection); this GRANT only guarantees `authenticated` specifically can
    -- never be left without EXECUTE by this step, even transiently.
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.signature);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
