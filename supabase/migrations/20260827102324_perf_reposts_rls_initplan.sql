-- Performance: reposts RLS policies re-evaluated auth.uid() once per row instead of
-- once per statement (flagged by Supabase's performance advisor as auth_rls_initplan).
-- Wrapping the call as (select auth.uid()) lets Postgres evaluate it once via InitPlan
-- and reuse the result, which matters as `reposts` grows since Feed.tsx now batches a
-- `.in('post_id', postIds)` read against this table on every feed page.
--
-- Semantics are byte-for-byte identical — same predicate, same rows returned/affected,
-- same security guarantee (a user can only insert/delete their own repost). This is the
-- standard Postgres/Supabase-documented RLS rewrite, not a policy relaxation.
--
-- Applied directly to production via mcp__supabase__apply_migration on 2026-08-27
-- during the incident remediation described in that session; this file makes the
-- change reproducible from a fresh environment and keeps migration history in sync
-- with the live schema.

ALTER POLICY "Authenticated users can repost" ON public.reposts
  WITH CHECK ((select auth.uid()) = author_id);

ALTER POLICY "Users can remove their own repost" ON public.reposts
  USING ((select auth.uid()) = author_id);
