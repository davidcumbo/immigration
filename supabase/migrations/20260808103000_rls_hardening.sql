-- ============================================================================
-- RLS hardening — findings verified against the LIVE database, not the repo.
--
-- The repo's migration files are known-drifted from the live schema (see
-- reference_supabase memory / the comment on is_admin() below). Before writing
-- this file, every policy touched here was re-read live via
--   SELECT * FROM pg_policies WHERE schemaname='public' AND tablename = '...'
-- plus `get_advisors(type: security)` and the actual SQL of the relevant past
-- migrations (read from supabase_migrations.schema_migrations.statements — the
-- live migration HISTORY is itself ahead of the repo's migrations/ directory;
-- e.g. 20260724080316_stage0_fix_messages_leak_and_search_path and
-- 20260724080427_stage0_revoke_execute_trigger_functions exist live with no
-- corresponding file in this repo at all), so this migration targets what is
-- actually deployed and extends its established patterns, rather than
-- guessing from what an old repo file implies.
--
-- A few things the repo suggested needed fixing turned out to already be
-- correct live (direct_messages, notifications INSERT, is_admin(),
-- posts/comments/stamps SELECT, and — per stage0_fix_messages_leak_and_search_path
-- — the messages SELECT leak specifically, already closed 2026-07-24 — all
-- confirmed fine, left alone below). One thing was confirmed WORSE live than
-- the repo showed (profiles). Two things were genuinely new finds only visible
-- from live state that the repo could not have shown:
--   * the messages INSERT bug (section 2) — a regression from AFTER the
--     2026-07-24 fix above; that pass closed the SELECT leak but never touched
--     INSERT, and a later migration (not in the repo) introduced three
--     overlapping INSERT policies, two with no group check at all;
--   * five newer trigger functions callable directly as public RPCs
--     (section 7) — the exact class of issue
--     stage0_revoke_execute_trigger_functions already fixed project-wide on
--     2026-07-24, just not re-run against functions added after that date
--     (business_moderation, business_followers_system, events_module all
--     shipped later). Section 7 below re-runs that exact proven sweep.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. profiles — currently readable with NO login at all.
--
-- Live: `profiles_select_public` is `USING (true)` for role {public}, which in
-- Postgres includes `anon`. Combined with this project's default privileges
-- (anon has grant-level SELECT on every table — see part 4 below), that means
-- literally anyone holding the published anon key — no account, no captcha, no
-- rate limit — can page through every user's email, birth_date, gender,
-- current_city, origin_country, profession, etc.
--
-- Fix: require `authenticated`. This is safe with no application changes:
-- App.tsx's top-level route guard already redirects every route except
-- /auth,/reset-password,/terms,/privacy,/cookies,/about,/accessibility to
-- /auth when there is no session — so truly anonymous profile reads were never
-- part of a working user flow. functions/sitemap.xml.ts (the one legitimate
-- pre-login data need) queries business_profiles/accommodations/blog_posts/jobs,
-- never `profiles`, so it is unaffected.
--
-- NOT fixed here, and flagged explicitly rather than silently left half-done:
-- once restricted to `authenticated`, every logged-in user can still read every
-- other user's email/birth_date/etc — RLS is row-level, not column-level, so
-- closing that fully means routing the ~40 call sites that embed
-- `profiles(...)` through a column-limited view, which changes PostgREST's
-- embedding relationship and needs to be tested against a running app before
-- it ships. That is a follow-up, not something to guess at blind.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_public" ON public.profiles;
CREATE POLICY "profiles_select_public" ON public.profiles
  FOR SELECT TO authenticated
  USING (true);


-- ----------------------------------------------------------------------------
-- 2. messages — any authenticated user can currently post into ANY group chat,
--    not just ones they belong to. Confirmed live, not visible from the repo.
--
-- Three INSERT policies exist (permissive policies OR together, so the
-- weakest one governs):
--   * messages_insert_authenticated       — WITH CHECK (user_id = current_user_id())
--       No group check at all. The app never even sets `user_id` on insert
--       (see ChatGroupPage.tsx — it sends group_id/sender_id/text/...), so this
--       policy serves no legitimate purpose and only widens the hole.
--   * messages_insert_any_authenticated   — WITH CHECK (user_id=... OR sender_id=...)
--       Same problem, and broader: satisfiable via sender_id alone, still no
--       group check.
--   * messages_insert_group_members       — WITH CHECK (... AND gm.group_id = gm.group_id)
--       Self-referential tautology (a column compared to itself is always
--       true) instead of `gm.group_id = messages.group_id`. Reduces to "the
--       caller is a member of *some* group", not *this* group.
--
-- Only messages_insert_authenticated_sender_group is correct:
--   WITH CHECK (auth.uid() = sender_id AND EXISTS (
--     SELECT 1 FROM group_members gm WHERE gm.user_id = auth.uid()
--       AND gm.group_id = COALESCE(messages.group_id,
--                                   (SELECT group_id FROM group_topics WHERE id = messages.topic_id))
--   ))
-- which matches exactly how the app inserts (group_id always set directly —
-- verified against ChatGroupPage.tsx's two .insert() call sites), so dropping
-- the other three changes nothing for legitimate use and closes the hole.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "messages_insert_authenticated"     ON public.messages;
DROP POLICY IF EXISTS "messages_insert_any_authenticated" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_group_members"     ON public.messages;
-- messages_insert_authenticated_sender_group and compliance_gate_insert_messages
-- (RESTRICTIVE, verified) are left untouched — they are correct as-is.

-- messages_select_group_members (role public) is redundant with the correctly
-- authenticated-scoped messages_select_authenticated (it evaluates to false for
-- anon anyway, since auth.uid() is null and group_members.user_id is NOT NULL),
-- but redundant is not broken — left alone to minimize unrelated diff.


-- ----------------------------------------------------------------------------
-- 3. events — no UPDATE or DELETE policy exists at all (confirmed live: only
--    events_select and events_insert are present). RLS default-denies anything
--    with no matching policy, so organizers cannot edit or cancel an event they
--    created, and admins cannot moderate one — EventManagePage's edit/cancel
--    actions fail silently against the database today.
--
-- Mirrors events_insert's existing authorization shape (organizer_id = self AND
-- admin/leader/coordinator role) for UPDATE, restricted to the organizer or an
-- admin for UPDATE, and organizer-or-admin for DELETE. participant_count is
-- maintained only by the trg_event_participants_count trigger (SECURITY
-- DEFINER) — excluding it from what the organizer can set here would require a
-- column-check trigger; simpler and sufficient for v1 is a WITH CHECK that pins
-- organizer_id so it cannot be reassigned.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "events_update" ON public.events;
CREATE POLICY "events_update" ON public.events
  FOR UPDATE TO authenticated
  USING (organizer_id = (select auth.uid()) OR (select public.is_admin()))
  WITH CHECK (organizer_id = (select auth.uid()) OR (select public.is_admin()));

DROP POLICY IF EXISTS "events_delete" ON public.events;
CREATE POLICY "events_delete" ON public.events
  FOR DELETE TO authenticated
  USING (organizer_id = (select auth.uid()) OR (select public.is_admin()));


-- ----------------------------------------------------------------------------
-- 4. Default privileges — the root cause behind every "new table shipped
--    anon-writable" incident this project has had (see the GOTCHA in
--    reference_supabase memory, and 20260726000001_ai_credits_revoke_default_write_grants.sql
--    doing this per-table after the fact for one feature).
--
-- Confirmed live via pg_default_acl: BOTH `postgres` and `supabase_admin` carry
-- a default ACL entry granting full table privileges (arwdDxtm = ALL) to `anon`
-- on every future table created in `public`, regardless of which role runs the
-- migration. This REVOKE only changes the DEFAULT applied to tables created
-- FROM NOW ON — it does not retroactively touch existing tables (each of those
-- needs, and in the well-hardened recent migrations already gets, an explicit
-- REVOKE). `authenticated` is intentionally left alone: this codebase's whole
-- RLS design assumes authenticated has table-level access with RLS as the real
-- gate, and changing that default would require re-auditing every existing
-- table's grants, a much larger and riskier change than the anon fix.
-- ----------------------------------------------------------------------------
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM anon;

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM anon;


-- ----------------------------------------------------------------------------
-- 5. geo_pins — visibility='community' has been a UI-only promise since it
--    shipped (CreatePinModal.tsx / pinVisibilityCommunity label). The SELECT
--    policy collapses 'all' and 'community' into the same "anyone
--    authenticated" bucket, so a pin marked "Community only" — including
--    housing/safety/alert categories — has been fully public. Confirmed live:
--    the deployed geo_pins_select policy matches the repo file exactly.
--
-- RESOLVED (owner decision, 2026-08-08): IMMIH Pins are an AR *discovery*
-- feature — any signed-in user who physically points their camera at a pin's
-- location should see it. So 'community' is NOT a narrower audience than
-- 'all'; both mean "any authenticated user". Only 'private' is restricted, to
-- its owner (plus admins, for moderation).
--
-- This file originally shipped an interim fail-closed policy that collapsed
-- 'community' into the same bucket as 'private' while the definition was
-- undecided (deliberately the safe-but-wrong direction — it could only ever
-- under-share). Superseded live by
-- 20260808104000_geo_pins_community_visible_to_all_authenticated; the final
-- form is inlined here so this file alone reflects reality.
--
-- Written positively (IN ('all','community')) rather than as the original
-- `visibility <> 'private'`, so each level is explicit and a future 4th
-- visibility value cannot silently inherit "public" by default.
--
-- Physical proximity is enforced separately and independently:
-- get_nearby_geo_pins() clamps its radius server-side to 1-500m, so granting
-- row access here does not make pins browsable in bulk — the caller still has
-- to actually be near them.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "geo_pins_select" ON public.geo_pins;
CREATE POLICY "geo_pins_select" ON public.geo_pins
  FOR SELECT TO authenticated
  USING (
    visibility IN ('all', 'community')
    OR user_id = (select auth.uid())
    OR (select public.is_admin())
  );


-- ----------------------------------------------------------------------------
-- 6. Bounded text — applying the principle geo_pins_hardening.sql already
--    states correctly ("the client is not a security boundary: PostgREST is
--    reachable directly with any authenticated JWT") to the three other
--    highest-traffic content tables, none of which had any server-side length
--    limit. Current live max lengths (posts 82 chars, comments 63, messages.text
--    1868) confirm these caps reject nothing real — the bulk of post content
--    lives in post_slides, not posts.content directly.
-- ----------------------------------------------------------------------------
ALTER TABLE public.posts
  ADD CONSTRAINT posts_content_length_check CHECK (char_length(content) <= 50000);

ALTER TABLE public.comments
  ADD CONSTRAINT comments_content_length_check CHECK (char_length(content) <= 5000);

ALTER TABLE public.messages
  ADD CONSTRAINT messages_text_length_check CHECK (text IS NULL OR char_length(text) <= 6000),
  ADD CONSTRAINT messages_body_length_check CHECK (body IS NULL OR char_length(body) <= 6000);


-- ----------------------------------------------------------------------------
-- 7. Trigger functions directly callable as public RPCs — re-running an
--    already-proven fix, not inventing a new one.
--
-- get_advisors(security) flags 5 functions as callable via
-- /rest/v1/rpc/<name> by anon and/or authenticated:
--   enforce_business_moderation, notify_new_event, notify_owner_pending_booking,
--   sync_business_followers_count, sync_event_participant_count
-- Every one of these is AFTER INSERT/UPDATE trigger machinery (reads NEW/OLD,
-- returns trigger) — never meant to be invoked directly, and calling one
-- outside trigger context errors immediately (NEW/OLD are undefined there), so
-- today this is a needless-exposure/reconnaissance issue rather than an active
-- exploit — but each was ALSO the exact shape of a real, already-fixed bug: see
-- 20260726000002_forced_compliance's caution that create_booking_reminders
-- "even toggles RLS off", i.e. a trigger-only function's blast radius if ever
-- invoked out of its intended context is not something to leave to chance.
--
-- This is the identical sweep 20260724080427_stage0_revoke_execute_trigger_functions
-- already ran live — it just predates these 5 functions (business_moderation,
-- business_followers_system, and events_module all shipped after 2026-07-24).
-- Re-running the same proven, generic query (matches on prorettype = trigger,
-- not a hardcoded name list) closes the gap for these and stays closed for any
-- trigger function added in the future without a matching REVOKE.
--
-- Triggers keep firing normally — invoking a function AS a trigger does not
-- check the firing role's EXECUTE privilege on it, only direct calls (RPC or
-- SQL) do, so this has no effect on the INSERT/UPDATE paths that rely on these.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  fn regprocedure;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prorettype = 'pg_catalog.trigger'::regtype
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
  END LOOP;
END $$;
