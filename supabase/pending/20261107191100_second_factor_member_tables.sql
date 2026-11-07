-- The second factor enforced where the data lives, for members (2 of 2): one RESTRICTIVE policy on every member-private
-- table, so a session of a member who enrolled TOTP reads and writes nothing there until it has passed the challenge.
-- Requires 20261107191000_second_factor_member_functions.sql (the helper). Kept in its own file so the owner can apply
-- the functions first and this one when ready: it changes the access of every enrolled member at once.
--
-- THE GAP (2026-11-07 audit, AUTH-1). The challenge gate lived in the browser only (App.tsx › MfaChallengeGate). An
-- aal1 token — what GoTrue hands anyone who knows the password of an enrolled member — worked unchanged at PostgREST:
-- GET /rest/v1/direct_messages, the Painel de Viagem, notifications, bookings, the AI credit ledger, and every write
-- those tables accept. Two-factor added nothing against a stolen password.
--
-- THE POLICY. On each table below:
--   create policy second_factor_when_enrolled on public.<t> as restrictive for all to authenticated
--     using ((select public.session_has_second_factor())) with check ((select public.session_has_second_factor()));
-- RESTRICTIVE: it is AND-ed with the table's own policies, which stay as they are. The subselect is an initplan,
-- evaluated once per statement: a JWT claim read and, for an aal1 session only, one indexed lookup of
-- auth.mfa_factors (mfa_factors_user_id_idx). A member with no verified factor is unaffected: the helper is true
-- for them. The owner (postgres) and service_role bypass RLS, so every trigger, SECURITY DEFINER function, scheduled
-- job and Worker service call keeps working; anon is not named, so public reads are untouched.
--
-- COVERED (49 tables; checked in production on 2026-11-07: all exist with RLS on and a client policy, anon holds no
-- table privilege on any of them, and none is needed by a request the site, the Worker or the native app must make
-- before the gate — push registration goes through push_register_device(), which 20261107191000 already holds to
-- the second factor; the bootstrap's pulse is THE PULSE below. HIMMIH Business and HIMMIH Ads reach the database
-- only through allow-listed RPCs, none of which is SECURITY INVOKER over a covered table, checked in pg_proc):
--   messaging        direct_messages, admin_user_messages, messages, journey_chat_starred_messages, journey_discovery_messages
--   notifications    notifications
--   Painel de Viagem journey_ai_outputs, journey_arrival_checklist, journey_audit_events, journey_budget_items, journey_courses,
--                    journey_document_ai_reviews, journey_documents, journey_emergency_contacts, journey_expenses,
--                    journey_milestones, journey_notes, journey_packing_list, journey_profiles, journey_task_dependencies,
--                    journey_tasks
--   assessment       immigration_assessments, immigration_assessment_pathways
--   bookings, money  bookings, market_purchases, market_wallets, payment_claims, payment_assistance_sessions,
--                    ai_credit_purchase_requests, ai_credit_purchases, ai_credit_transactions, ai_credit_wallets,
--                    ai_stripe_checkouts, ai_subscription_requests, ai_subscriptions, ai_usage_events, ai_usage_sessions,
--                    ai_usage_weeks
--   private social   saved_items, saved_collections, saved_collection_items, user_blocks, user_follows, user_locations,
--                    dating_profiles, dating_likes, compliance_demands, professional_client_notes,
--                    professional_client_relationships
--
-- EXCLUDED, and why:
--   profiles                     read and written before the gate (session_bootstrap(), the avatar claimed at signup,
--                                the deactivated / incomplete-profile screens that App.tsx draws first); profiles_private is
--                                a definer view, so a policy on profiles would not reach it anyway. The Worker's own check
--                                of the second factor is the control for this one (follow-up in the code).
--   activation_requests          DeactivatedPage is rendered before the gate and writes here.
--   workers, user_roles          staff: handled by the staff migration.
--   ad_*, ads_*, organization_*, business_*, talent_*, platform_sso_grants, first_visit_guide_progress
--                                HIMMIH Ads and HIMMIH Business sessions are magic-link sessions minted by the Worker after
--                                an aal2 handoff: aal1 by construction. Nothing of theirs is named here (and none of their
--                                allow-listed functions runs as the invoker, so they never meet a table policy).
--   public content               posts, comments, stamps, reposts, comment_likes, post_reactions, post_community_groups,
--                                shorts and short_* engagement, stories, turismo_*, video_posts, blog_posts, events,
--                                event_participants, polls, poll_*, group_members, group_topics, geo_pins, geo_pin_reactions,
--                                publicity_screens, community_*, market_items, reviews, scholarships, accommodations,
--                                menu_*, interactive_menus, services, business_profiles, reports, countries, continents.
--   behavioural data             recommendation_*, user_affinity_scores, user_intent_scores, user_negative_feedback,
--                                user_content_preferences, user_path_state, path_signal_events, short_user_signals,
--                                short_uploads, turismo_story_uploads: written by the Worker's service role, read-own only.
--   function-only tables         device_push_tokens, notification_preferences, mfa_reset_tokens, account_deletions,
--                                mentoring_sessions, availability_*, booking_notes, payment_* ledgers, panfilo_*…: no client
--                                policy, so nothing to narrow.
--   staff and finance            financial_*, bank_accounts, worker_*, ai_settings, ai_model_prices, ai_plans, ai_credit_costs,
--                                ai_credit_packages, official_sources, time_zone_names, paths, path_*.
--
-- THE PULSE. session_pulse() (SECURITY INVOKER; also inside session_bootstrap()) reads four covered tables. Left as it
-- was, at the gate it would answer "nothing unread, no compliance demand", and the Worker's edge pulse
-- (worker/session/pulse.ts, on in production) caches an answer per ACCOUNT for up to ten minutes: the member would
-- then cross the gate into an app with no badges and no compliance lock until the entry expired. It now answers
-- nothing (null) while the session has not passed a second factor the member enrolled — exactly what it answers with
-- no session. The Worker reads that as no pulse (503, nothing cached), the browser keeps its last flags and asks again
-- on its backoff, and the bootstrap's own parser already takes a null pulse ("let the pulse ask for itself").
-- Members without a factor, and every session at aal2, get the same answer as before.
--
-- PERFORMANCE. The policy adds one initplan per statement (supabase/tests/second_factor.sql asserts the plan): a JWT
-- claim read and, only for an aal1 session, one probe of mfa_factors_user_id_idx. No per-row call, no new index.
--
-- COMPATIBILITY. The site and the Worker deployed today keep working for every member without a factor (all but two
-- accounts in production on 2026-11-07) and for every enrolled member past the gate. A refused write surfaces as
-- 42501 "new row violates row-level security policy"; a refused read or update simply finds no row. What an enrolled
-- member meets with the code deployed today, and the follow-up in the code that removes it:
--   - App.tsx renders the whole app for a moment before its assurance check flips `mfaRequired`, so the first queries
--     run at aal1 and come back empty; React Query (staleTime 60 s) may show those empty answers for up to a minute
--     after the challenge. Follow-up: hold the app until the assurance level is known, and invalidate the query cache
--     and refresh the pulse (fresh) on MFA_CHALLENGE_VERIFIED.
--   - supabase-js gives Realtime the token of SIGNED_IN (aal1) and does not pass it the aal2 token of
--     MFA_CHALLENGE_VERIFIED, so live inserts on direct_messages / admin_user_messages / messages are not delivered
--     until the next TOKEN_REFRESHED (at most an hour) after an in-page sign-in. Follow-up: call
--     supabase.realtime.setAuth(session.access_token) on MFA_CHALLENGE_VERIFIED.
--   - DeactivatedPage is drawn before the challenge gate and reads the member's support conversation
--     (admin_user_messages): an enrolled, deactivated member sees it empty (production has none). Follow-up: draw the
--     challenge gate before DeactivatedPage and CompleteProfilePage.
-- Apply this file once those three changes are deployed; 20261107191000 does not depend on them.
--
-- APPLY. Every table in the list must exist with RLS on, or the migration stops (a renamed or dropped table means the
-- list needs a review). On a test database (its name ends in _test) a missing table or a shim without RLS is skipped
-- with a NOTICE instead, so the suite can run against the tables the shim has. CREATE POLICY takes a brief
-- ACCESS EXCLUSIVE lock on each table, held until commit: apply at a quiet moment; lock_timeout is 5s.
--
-- ROLLBACK (in one transaction):
--   do $$ declare r record; begin
--     for r in select schemaname, tablename from pg_policies where policyname = 'second_factor_when_enrolled' loop
--       execute format('drop policy if exists second_factor_when_enrolled on %I.%I', r.schemaname, r.tablename);
--     end loop;
--   end $$;
--   then session_pulse() from 20261022150000_session_pulse_next_session.sql (the production definition this file
--   was written against).
--
-- REHEARSE before applying: inside BEGIN … ROLLBACK, then supabase/tests/run_second_factor_db_tests.sh and the
-- live-database suites, run_ads_db_tests.sh and run_business_db_tests.sh included (AGENTS.md).

set local lock_timeout = '5s';

do $apply$
declare
  v_tables constant text[] := array[
    -- messaging
    'direct_messages', 'admin_user_messages', 'messages', 'journey_chat_starred_messages', 'journey_discovery_messages',
    -- notifications
    'notifications',
    -- Painel de Viagem
    'journey_ai_outputs', 'journey_arrival_checklist', 'journey_audit_events', 'journey_budget_items', 'journey_courses',
    'journey_document_ai_reviews', 'journey_documents', 'journey_emergency_contacts', 'journey_expenses',
    'journey_milestones', 'journey_notes', 'journey_packing_list', 'journey_profiles', 'journey_task_dependencies',
    'journey_tasks',
    -- assessment
    'immigration_assessments', 'immigration_assessment_pathways',
    -- bookings and money
    'bookings', 'market_purchases', 'market_wallets', 'payment_claims', 'payment_assistance_sessions',
    'ai_credit_purchase_requests', 'ai_credit_purchases', 'ai_credit_transactions', 'ai_credit_wallets',
    'ai_stripe_checkouts', 'ai_subscription_requests', 'ai_subscriptions', 'ai_usage_events', 'ai_usage_sessions',
    'ai_usage_weeks',
    -- private social
    'saved_items', 'saved_collections', 'saved_collection_items', 'user_blocks', 'user_follows', 'user_locations',
    'dating_profiles', 'dating_likes', 'compliance_demands', 'professional_client_notes',
    'professional_client_relationships'
  ];
  v_lenient constant boolean := current_database() like '%\_test';
  v_t text;
  v_oid oid;
  v_rls boolean;
  v_covered integer := 0;
  v_skipped text[] := '{}';
begin
  if to_regprocedure('public.session_has_second_factor()') is null then
    raise exception 'second factor: apply 20261107191000_second_factor_member_functions.sql first';
  end if;
  if array_length(v_tables, 1) <> 49 or (select count(distinct t) from unnest(v_tables) t) <> 49 then
    raise exception 'second factor: the table list is not the 49 distinct tables the header names';
  end if;

  foreach v_t in array v_tables loop
    v_oid := null;
    v_rls := null;
    select c.oid, c.relrowsecurity
      into v_oid, v_rls
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = v_t and c.relkind in ('r', 'p');
    if v_oid is null or not v_rls then
      if v_lenient then
        v_skipped := v_skipped || v_t;
        continue;
      end if;
      raise exception 'second factor: public.% is missing or has no row level security; the list in this migration needs a review', v_t;
    end if;
    execute format('drop policy if exists second_factor_when_enrolled on public.%I', v_t);
    execute format(
      'create policy second_factor_when_enrolled on public.%I as restrictive for all to authenticated '
      'using ((select public.session_has_second_factor())) with check ((select public.session_has_second_factor()))',
      v_t);
    v_covered := v_covered + 1;
  end loop;

  raise notice 'second factor: % tables covered%', v_covered,
    case when v_skipped = '{}' then '' else ', skipped on this test database: ' || array_to_string(v_skipped, ', ') end;
end
$apply$;

-- ── The pulse answers nothing before the second factor (THE PULSE above) ─────────────────────────────────────────

-- Never overwrite a definition someone changed since: production's (20261022150000) or the one this file writes.
do $drift$
declare
  v_found text := md5(pg_get_functiondef(to_regprocedure('public.session_pulse()')));
begin
  if v_found is null or not (v_found = any (array['ef94ee3d8313040573092739ce3871c1', 'ce8a4c813a3355025114f24157f26ecd'])) then
    raise exception 'public.session_pulse() is not the definition 20261107191100 was written against (md5 %), refusing to replace it', v_found;
  end if;
end
$drift$;

create or replace function public.session_pulse()
 returns jsonb
 language sql
 stable
 set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'unread_messages',
      exists (
        select 1 from public.direct_messages m
         where m.receiver_id = viewer.id and m.is_read = false
      )
      or exists (
        select 1 from public.admin_user_messages m
         where m.receiver_id = viewer.id and m.is_read = false
      ),
    'unread_notifications',
      exists (
        select 1 from public.notifications n
         where n.user_id = viewer.id and n.is_read = false
      ),
    'pending_compliance',
      exists (
        select 1 from public.compliance_demands d
         where d.user_id = viewer.id and d.status = 'pending'
      ),
    -- The countdown's session (20261022150000): null when there is none.
    'next_session', public.session_next_session()
  )
  from (select auth.uid() as id) viewer
  where viewer.id is not null
    -- 20261107191100: no answer before the second factor the member enrolled. The tables it reads hide every row
    -- from such a session, and "nothing unread" would be cached by the edge pulse for the whole account.
    and (select public.session_has_second_factor());
$function$;
revoke all on function public.session_pulse() from public, anon;
grant execute on function public.session_pulse() to authenticated;

-- Self-check: every covered table carries the policy as intended; no table outside the list carries it.
do $check$
declare
  v_bad text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v_bad
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
     and c.relname in (
       'direct_messages', 'admin_user_messages', 'messages', 'journey_chat_starred_messages', 'journey_discovery_messages',
       'notifications',
       'journey_ai_outputs', 'journey_arrival_checklist', 'journey_audit_events', 'journey_budget_items', 'journey_courses',
       'journey_document_ai_reviews', 'journey_documents', 'journey_emergency_contacts', 'journey_expenses',
       'journey_milestones', 'journey_notes', 'journey_packing_list', 'journey_profiles', 'journey_task_dependencies',
       'journey_tasks',
       'immigration_assessments', 'immigration_assessment_pathways',
       'bookings', 'market_purchases', 'market_wallets', 'payment_claims', 'payment_assistance_sessions',
       'ai_credit_purchase_requests', 'ai_credit_purchases', 'ai_credit_transactions', 'ai_credit_wallets',
       'ai_stripe_checkouts', 'ai_subscription_requests', 'ai_subscriptions', 'ai_usage_events', 'ai_usage_sessions',
       'ai_usage_weeks',
       'saved_items', 'saved_collections', 'saved_collection_items', 'user_blocks', 'user_follows', 'user_locations',
       'dating_profiles', 'dating_likes', 'compliance_demands', 'professional_client_notes',
       'professional_client_relationships')
     and not exists (
       select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'second_factor_when_enrolled'
          and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL' and p.roles = '{authenticated}'::name[]
          and p.qual ~ 'session_has_second_factor' and p.with_check ~ 'session_has_second_factor');
  if v_bad is not null then
    raise exception 'second factor: the policy is missing or not as intended on: %', v_bad;
  end if;

  select string_agg(p.schemaname || '.' || p.tablename, ', ' order by p.tablename) into v_bad
    from pg_policies p
   where p.policyname = 'second_factor_when_enrolled'
     and (p.schemaname <> 'public' or p.tablename not in (
       'direct_messages', 'admin_user_messages', 'messages', 'journey_chat_starred_messages', 'journey_discovery_messages',
       'notifications',
       'journey_ai_outputs', 'journey_arrival_checklist', 'journey_audit_events', 'journey_budget_items', 'journey_courses',
       'journey_document_ai_reviews', 'journey_documents', 'journey_emergency_contacts', 'journey_expenses',
       'journey_milestones', 'journey_notes', 'journey_packing_list', 'journey_profiles', 'journey_task_dependencies',
       'journey_tasks',
       'immigration_assessments', 'immigration_assessment_pathways',
       'bookings', 'market_purchases', 'market_wallets', 'payment_claims', 'payment_assistance_sessions',
       'ai_credit_purchase_requests', 'ai_credit_purchases', 'ai_credit_transactions', 'ai_credit_wallets',
       'ai_stripe_checkouts', 'ai_subscription_requests', 'ai_subscriptions', 'ai_usage_events', 'ai_usage_sessions',
       'ai_usage_weeks',
       'saved_items', 'saved_collections', 'saved_collection_items', 'user_blocks', 'user_follows', 'user_locations',
       'dating_profiles', 'dating_likes', 'compliance_demands', 'professional_client_notes',
       'professional_client_relationships'));
  if v_bad is not null then
    raise exception 'second factor: the policy sits outside the covered list on: %', v_bad;
  end if;

  select string_agg(p.tablename, ', ' order by p.tablename) into v_bad
    from pg_policies p
   where p.policyname = 'second_factor_when_enrolled'
     and (p.schemaname <> 'public' or p.tablename in ('profiles', 'activation_requests', 'workers', 'user_roles')
          or p.tablename like 'ad\_%' or p.tablename like 'ads\_%' or p.tablename like 'organization\_%'
          or p.tablename like 'business\_%' or p.tablename like 'talent\_%');
  if v_bad is not null then
    raise exception 'second factor: the policy must never sit on: %', v_bad;
  end if;

  -- The pulse: still a STABLE, SECURITY INVOKER sql function for members only, and silent before the second factor.
  if not exists (
    select 1 from pg_proc p
     where p.oid = 'public.session_pulse()'::regprocedure
       and not p.prosecdef and p.provolatile = 's'
       and p.prosrc ~ 'session_has_second_factor' and p.prosrc ~ 'session_next_session'
  ) then
    raise exception 'second factor: session_pulse() is not as intended';
  end if;
  if not has_function_privilege('authenticated', 'public.session_pulse()', 'execute')
     or has_function_privilege('anon', 'public.session_pulse()', 'execute') then
    raise exception 'second factor: session_pulse() grants changed';
  end if;
end
$check$;
