-- Least-privilege pass over the Community Management functions, from the
-- Supabase security advisor run after the module landed.
--
-- 1. Trigger functions inherit PUBLIC EXECUTE by default, which PostgREST then
--    publishes at /rest/v1/rpc/<name> — including to `anon`. Postgres refuses to
--    run a trigger function outside a trigger, so this was not exploitable, but a
--    privileged trigger body must not be a published endpoint at all.
--
-- 2. The scope-resolution helpers are only ever called from inside other
--    SECURITY DEFINER functions, where the owner's privileges apply. They do not
--    need to be reachable by a session.
--
-- Deliberately still granted to `authenticated`:
--   community_can()               — evaluated inside RLS policies, which run as
--   community_is_organizer_of()     the querying role and need EXECUTE (the same
--                                   trap that broke worker_has_permission() for
--                                   anon in 20260814181551).
--   community_city_key()          — a pure string normalizer with no data access,
--                                   also used by expression indexes.

-- 1. Trigger functions: not endpoints.
revoke all on function public.community_sync_role_ledger() from public, anon, authenticated;
revoke all on function public.community_block_mutation() from public, anon, authenticated;

-- 2. Internal scope helpers: reachable only from SECURITY DEFINER callers.
revoke all on function public.community_role() from public, anon, authenticated;
revoke all on function public.community_scope_country() from public, anon, authenticated;
revoke all on function public.community_scope_city_key() from public, anon, authenticated;
revoke all on function public.community_role_grants(text, text) from public, anon, authenticated;
revoke all on function public.community_resolve_scope(text, uuid, text) from public, anon, authenticated;

comment on table public.community_rate_limits is
  'Deny-all by design: RLS is enabled with no policies and no role holds table '
  'privileges, so the counters are reachable only from community_rate_limit(). '
  'The advisor''s rls_enabled_no_policy notice on this table is expected.';
