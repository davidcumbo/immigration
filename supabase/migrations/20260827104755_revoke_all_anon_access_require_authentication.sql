-- Full lockdown: `anon` loses all read access to public-schema data. Every table and
-- application RPC now requires a signed-in session. Explicitly requested and confirmed:
-- this reverses the earlier "public browsing for logged-out visitors" design on purpose
-- (see 20260814192312_public_read_access_for_logged_out_visitors.sql).
--
-- Known, accepted consequence: functions/sitemap.xml.ts reads business_profiles,
-- accommodations, blog_posts and jobs with the anon key for Google's crawler. It degrades
-- gracefully (each failed fetch falls back to an empty array, no crash) but the sitemap
-- will contain only the static route list going forward — individual listing pages stop
-- being discoverable by search engines until that function is given its own service-role
-- or authenticated path, which is a separate follow-up, not done here.
--
-- Scope: this migration touches only the `public` schema (data tables + app RPCs). It
-- does NOT touch Storage bucket policies (avatars/posts/publicity/market/compliance-photos
-- are a distinct object type, out of scope of "the tables") or Auth itself — anon still
-- needs its normal auth.* access to sign up and sign in in the first place.
--
-- Not touched, on purpose: RLS policy definitions. Revoking the underlying GRANT is the
-- outer gate PostgREST checks before RLS is even evaluated, so any policy still naming
-- `anon` or `public` becomes inert rather than needing 60+ individual policy rewrites —
-- safer and easier to reverse than editing every policy body.
--
-- Not touched, on purpose: 31 pg_trgm/pg_net operator-support functions (gtrgm_*,
-- gin_extract_*, similarity*, word_similarity*, show_limit/set_limit/show_trgm). These are
-- required by the query planner itself whenever ANY role's query touches a trigram
-- GIN/GIST index (e.g. idx_services_title_trgm) — they carry no user data and are not an
-- app-facing RPC, so revoking them risks breaking indexed search for every role, not just
-- anon, for no security benefit.
--
-- Follow-up required: this migration's function-lockdown step only revokes FROM anon
-- directly and does not account for Postgres's default EXECUTE-to-PUBLIC grant on newly
-- created functions. See 20260827104942_revoke_anon_access_fix_public_pseudo_role_grants.sql
-- for the correction (get_paginated_turismo_posts remained anon-executable after this
-- migration alone, via its inherited PUBLIC grant).

-- ---------------------------------------------------------------------------
-- 1. Column-level SELECT grants. These are a separate ACL entry from table-level grants
--    (e.g. the curated 20-column `profiles` subset) and are NOT cleared by a table-level
--    REVOKE, so they're walked and dropped explicitly first.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT table_name, column_name
    FROM information_schema.column_privileges
    WHERE table_schema = 'public' AND grantee = 'anon'
  LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON public.%I FROM anon', r.table_name);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Table-level grants (the remaining 62 tables with whole-table anon SELECT).
-- ---------------------------------------------------------------------------
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon;

-- ---------------------------------------------------------------------------
-- 3. Application RPCs. Found dynamically and excluded by name (not by a hand-typed
--    signature list, which risks missing an overload) so nothing new slips through
--    un-revoked, while the trigram/pg_net internals stay untouched by name.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND has_function_privilege('anon', p.oid, 'EXECUTE')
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
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', r.signature);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Outer gate: revoke schema-level USAGE itself, so any object-level grant this
--    migration missed (or any created in the future without an explicit REVOKE) is
--    still unreachable by anon. Belt-and-suspenders on top of steps 1-3, not a
--    replacement for them (Storage/Auth internals live in other schemas and are
--    unaffected). Note: `public` schema also carries a long-standing USAGE-to-PUBLIC
--    grant from Postgres's own defaults, so anon still shows schema USAGE via that
--    pseudo-grant afterward — harmless on its own without any object-level grant, and
--    not touched here since revoking it would affect every role, not just anon.
-- ---------------------------------------------------------------------------
REVOKE USAGE ON SCHEMA public FROM anon;

NOTIFY pgrst, 'reload schema';
