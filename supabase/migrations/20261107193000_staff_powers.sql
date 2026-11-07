-- Staff powers: RBAC, finance and moderation privacy (2026-11-07 staff audit).
--
-- Every gap below was confirmed against the live catalog (function bodies, policies, grants, column
-- privileges) on 2026-11-07. Each CREATE OR REPLACE starts from the PRODUCTION body of the function
-- (pg_get_functiondef) and changes only what the gap needs; signatures, owners, SECURITY DEFINER,
-- search_path and grants are kept (CREATE OR REPLACE keeps the ACL, service_role included).
--
-- WHAT THIS FILE DOES NOT TOUCH, AND WHERE IT IS DONE
--   * The second factor of staff accounts (aal2, the enrolment deadline, the staff MFA reset, the inline
--     user_roles policies on profiles and journey_ai_instructions): 20261107194000_staff_second_factor.sql.
--   * The member's support chat (SMP-02: admin_user_messages_insert) and the moderation-trigger drift
--     (SMP-03: enforce_menu_moderation / enforce_business_moderation honour the flag moderate_menu and
--     moderate_business raise; an 'approvals' worker's decision is no longer reverted):
--     20261107190500_member_integrity_and_privacy.sql. moderate_* are not restated here, so its patches stand.
--   * The member side of the e-mail MFA reset: 20261107191000. HIMMIH Ads / Business money: 20261107195000.
--   * staff_account(p_user) is defined here with the same name, parameter and body as in 20261107194000,
--     so that file's CREATE OR REPLACE of it is a no-op and there is one definition of "a staff account".
--   * 20261107194000 restates worker_has_permission(), worker_is_active(), is_active_worker() and
--     fin_my_rank() after this file runs. The ban/deactivation fix below does not depend on those bodies
--     (section 1b revokes the worker row and the finance rank as data), but each predicate also carries an
--     account_in_good_standing() conjunct here, which a later restatement should keep. The same file
--     restates profiles_private; it must start from the definition in section 7 (column masks), or the
--     masks are lost.
--
-- 1. Bans and deactivations had no effect (SMP-01, RBAC-3). worker_manage_user() wrote profiles.status /
--    is_banned and nothing consumed them: no policy, no auth lock, and the staff predicates read only
--    workers.is_active or user_roles. A banned member kept posting and messaging; a banned or deactivated
--    worker kept every console power; a revoked worker kept a financial rank. Now:
--    (a) account_in_good_standing(uuid) is the one definition of a usable account (not banned, status
--        'active' — the only other values profiles_status_check allows are 'deactivated' and 'banned';
--        an elapsed deactivated_until does not reactivate, as search_profiles_suppressed() already reads it).
--        worker_has_permission, worker_is_active, is_active_worker, is_platform_leader and fin_my_rank
--        require it (the administrator's read rank is kept outside it; is_admin() is not changed: a worker
--        can no longer act on the administrator, section 2).
--    (b) a trigger on profiles (AFTER UPDATE OF status, is_banned) carries the decision out:
--        - ban: auth.users.banned_until = 9999-12-31 (GoTrue refuses sign-in and refresh with
--          'user_banned', which worker/auth/gateway.ts already maps to account_suspended), the account's
--          auth.sessions and auth.refresh_tokens are deleted, app_metadata.account_status = 'banned';
--        - deactivation: app_metadata.account_status = 'deactivated'; auth stays open, because the way back
--          is the signed-in DeactivatedPage (activation_requests + the support chat, staff_review_activation);
--        - either: an active worker row is revoked (workers.is_active = false) and an 'employee' or
--          'finance_admin' rank is cleared, audited as the roster's own actions are; reinstating staff access
--          after an 'activate' is the administrator's separate decision (Funcionários › Reativar acesso);
--        - activate: the ban sentinel and account_status are cleared. An account account_delete_self()
--          closed (app_metadata.deleted_at) is never touched.
--    (c) RESTRICTIVE policies standing_gate_<cmd>_<table> refuse every INSERT, UPDATE and DELETE by a
--        session whose account is not in good standing on the 63 member content tables listed in section
--        1c, and every SELECT on direct_messages and messages. Left open on purpose: profiles (session
--        bootstrap), activation_requests, admin_user_messages, notifications and reports — a deactivated
--        member can still ask to come back and reach the team. The subselect is an initplan: one primary-key
--        read of profiles per statement. auth.uid() null (service role, cron, the SQL editor) is never gated,
--        and postgres-owned SECURITY DEFINER functions bypass RLS as before (rolbypassrls).
--    (d) worker_set_active(false) also clears an 'employee' or 'finance_admin' rank, so "Revogar acesso"
--        means what the roster shows; existing revoked workers holding such a rank are cleaned up once
--        (none in production today).
--    No legitimate caller needs the old behaviour: an account in good standing passes every new predicate.
--
-- 2. A worker holding 'users' could ban, deactivate or reinstate the administrator, other staff or
--    themselves (RBAC-1, CW-1, SMP-05): worker_manage_user() tested only the caller. It now refuses the
--    caller's own account for everyone (hint 'self_target') and a staff account — administrator, finance /
--    Ads / Business role holder, active worker — for a non-administrator (hint 'staff_target').
--    staff_resolve_report 'ban' and staff_review_activation 'approve' inherit the rule (they call it).
--
-- 3. A worker holding 'leadership' could appoint themselves National Leader or City Leader (RBAC-2)
--    through appoint_national_leader / add_coordinator / replace_national_leader or a PATCH of their own
--    profiles row (Tier 2 of enforce_admin_status_changes admitted them). Both paths now refuse a
--    self-assignment, and the RPCs refuse an administrator as target, for a non-administrator, as
--    community_assign_role already did. No production function changes its caller's own leadership row
--    (checked: community_revoke_role, remove_*, community_assign_role act on others), so the new trigger
--    clause meets only a staff member acting on themselves.
--
-- 4. user_roles accepted INSERT/UPDATE/DELETE/MAINTAIN from `authenticated` (relacl authenticated=arwdm;
--    RBAC-4 and the user_roles half of STAFF-MFA-3): one PostgREST request with an administrator's token
--    minted an unaudited second administrator or deleted the only one. Nothing but SECURITY DEFINER
--    functions owned by postgres writes the table (production: fin_set_employee_role only; no client
--    code), so the privileges are revoked and `role` gains the CHECK ('user', 'admin') the other role
--    columns already had. SELECT and user_roles_select_own are unchanged.
--
-- 5. worker_create() on an existing worker reactivated them with their OLD permissions while the audit
--    row recorded the requested ones (RBAC-5). The conflict branch now stores what is audited.
--
-- 6. Finance (SF-01..SF-06).
--    * fin_verify_payment_claim / fin_reject_payment_claim were open to fin_can_view() (the lowest tier),
--      took any amount or currency and let a verifier settle their own claim. They now require
--      fin_can_manage() ("Can change money: … payment verification", 20260813100000), refuse the
--      verifier's own claim, and bind the confirmed amount (positive, not above the claim; a larger payment
--      is a new claim) and currency (the claim's). The console sends neither value, so nothing changes there.
--    * fin_refund_payment_claim refunds the charge row's amount and currency (what was verified).
--    * fin_set_employee_role: once a CEO exists, nobody changes their own financial role; only a CEO
--      appoints a CEO or changes a CEO's role. An administrator can still bootstrap the first CEO.
--    * 'ai_credits' (admin_grant_credits, ai_admin_fulfill_credit_purchase, ai_admin_activate_subscription):
--      never the caller's own account; a worker must cite the member's request to fulfil or activate, and
--      a cited request must be a pending request of that member (for activation: of that plan, and a
--      worker grants no more cycles than were asked for; before, any uuid passed and the request of one
--      member could pay another's credits); a worker's manual adjustment is bounded to 500 credits per
--      call (the largest pack) and 2 000 per rolling 24 hours, counted under a per-actor lock
--      (plan-included credits are not counted, and an adjustment may not borrow their reason); a cited
--      bank claim must be a verified claim of that member that has paid no plan (current subscription or
--      any earlier activation in financial_audit_logs) and no advertising deposit.
--      The two catalogue policies are administrator-only; workers keep reading (packages gain a read policy
--      so inactive packs stay listed). The console writes both tables directly, so the table grants stay.
--    * A BEFORE INSERT trigger on financial_transactions refuses a second approval charge for the same
--      page, service, menu or property while the first is not reversed. The four moderation hooks wrap
--      fin_record in `exception when others` (checked), so the refusal skips the charge, as a missing price
--      already does; fin_record returns an existing idempotency key before inserting, so retries are unaffected.
--    * fin_process_recurring_billing passes p_billing_interval and the page owner as subject.
--
-- 7. profiles_private (owner's rights; the one read path to e-mail, status, ban and deactivation fields)
--    opened every column of every member to ANY active worker and any finance role (SF-07, SMP-04,
--    STAFF-MFA-5). It keeps its 40 columns, order, types and owner's rights (guard event trigger of
--    20261030103000), and each tier now sees what its console screens show (read 2026-11-07):
--      own row, administrator ............... every column
--      'users' (Utilizadores, user detail) .. + e-mail, status, is_banned, deactivated_until
--      'deactivated' (Desativados) .......... + e-mail, status, is_banned, deactivated_until
--      'reports' (Denúncias) ................ + e-mail, status, is_banned
--      finance tiers, 'approvals', 'activations', 'messages', 'businesses', 'leadership', 'ai_credits',
--      'badreviews' ......................... + e-mail
--      any other permission ................. own row only
--    The columns every member may already read from profiles (column grants) are not masked. gender,
--    birth_date and deactivation_reason are shown by no staff screen: own row and administrator only.
--
-- 8. Moderation privacy (SMP-06..SMP-10). 'reports' read every group message and every private location
--    pin (now only rows a report references); 'geral' read every booking, post, service and business row
--    although its dashboard reads one aggregate RPC (branch removed); a reported post, message or pin
--    could be deleted by its author before staff saw it (reports keep a 500-character snapshot of the
--    referenced row, taken by the database, never from the request); a city or country leader could
--    publish news under the team's byline (every non-administrator's article is signed with their own
--    name, and the column default no longer reads as the team); reports could be inserted pre-resolved
--    and without limit, inflating "N denúncias" (now pending only, 20 per reporter per hour).
--
-- 9. Security-code lockout (CW-2). Nine functions re-implemented the code check inline without the
--    advisory lock platform_check_security_code() takes, so a burst of parallel guesses was all judged
--    before the key locked. Each now calls that helper (same `reason` values; the console reads only
--    `reason`); admin_set_security_code() takes the same lock before its own check.
--
-- CODE THAT FOLLOWS (the deployed Worker, site and console keep working with this file alone):
--   * src/App.tsx: draw DeactivatedPage on profile.is_banned or profile.status !== 'active' (today it
--     tests profile.is_active, a column that does not exist).
--   * worker/auth: refuse a token whose app_metadata.account_status is 'banned', and on a ban revoke the
--     account's sessions through the Auth admin API as well (the database already deletes them).
--   * src/pages/AdminPage.tsx: hide the credit costs / packages editors from workers; map 42501 with hint
--     self_target / staff_target to its own message; src/components/console/PeopleList.tsx: hide Ban /
--     Deactivate on staff rows for a worker.
--   * src/lib/consoleLists.ts: show reports.subject_snapshot when the reported row is gone; count distinct
--     reporters of non-dismissed reports for "N denúncias".
--
-- ROLLBACK: every function is a CREATE OR REPLACE of a live body; the previous bodies are in the
-- migrations each section names (or production's schema_migrations). Policies and triggers drop by name;
-- the revoked user_roles privileges were used by nothing. Dropping the profiles trigger does not undo a
-- ban already written to auth.users (clear banned_until by hand if a ban must be lifted) nor a worker row
-- it revoked (worker_set_active(id, true)).

set local lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------
-- 0. Helpers
-- ------------------------------------------------------------------------------------------------

-- The one definition of an account the platform still lets act: no ban, status active. A missing
-- profile is not a judgement (nothing is held against it). Internal: it answers for any account, so
-- clients never call it (they would learn who is banned); the predicates, the view and
-- session_in_good_standing() call it as its owner.
create or replace function public.account_in_good_standing(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_user_id is not null
     and not exists (
       select 1 from public.profiles p
        where p.id = p_user_id
          and (coalesce(p.is_banned, false) or coalesce(p.status, 'active') <> 'active'));
$$;
revoke all on function public.account_in_good_standing(uuid) from public, anon, authenticated;
grant execute on function public.account_in_good_standing(uuid) to service_role;

-- The caller only: true for server-side paths (no JWT), which are never gated. The standing gates'
-- policies call it as the invoking role, so `authenticated` executes it.
create or replace function public.session_in_good_standing()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is null or public.account_in_good_standing(auth.uid());
$$;
revoke all on function public.session_in_good_standing() from public, anon;
grant execute on function public.session_in_good_standing() to authenticated, service_role;

-- Who counts as staff: an administrator, a holder of a financial, Ads or Business role, or an active
-- worker. Same name, parameter and body as in 20261107194000 (which restates it for the second factor),
-- so both files keep one definition. Never granted to clients.
create or replace function public.staff_account(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_user is not null and (
    exists (select 1 from public.user_roles ur
             where ur.user_id = p_user
               and (ur.role = 'admin' or ur.financial_role is not null
                    or ur.ads_role is not null or ur.business_role is not null))
    or exists (select 1 from public.workers w where w.id = p_user and w.is_active)
  );
$$;
revoke all on function public.staff_account(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------
-- 1. Bans and deactivations take effect (SMP-01, RBAC-3)
-- ------------------------------------------------------------------------------------------------

-- 1a. The staff predicates (20260813140000, 20260813190000, 20260821170000, 20260903120000,
--     20260813100000) require good standing. Bodies otherwise unchanged.
create or replace function public.worker_is_active()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (select 1 from public.workers where id = auth.uid() and is_active)
     and public.account_in_good_standing(auth.uid());
$$;

create or replace function public.is_active_worker()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (select 1 from public.workers w where w.id = auth.uid() and w.is_active)
     and public.account_in_good_standing(auth.uid());
$$;

create or replace function public.worker_has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.workers
    where id = auth.uid() and is_active
      and permissions @> to_jsonb(array[p_permission])
  ) and public.account_in_good_standing(auth.uid());
$$;

create or replace function public.is_platform_leader()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid())
      and platform_role in ('leader', 'coordinator')
  ) and public.account_in_good_standing((select auth.uid()));
$$;

create or replace function public.fin_my_rank()
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select greatest(
    case
      -- A revoked worker or an account that is banned or deactivated holds no financial rank.
      when exists (select 1 from public.workers w where w.id = auth.uid() and not w.is_active)
        or not public.account_in_good_standing(auth.uid())
      then 0
      else coalesce((select public.fin_role_rank(ur.financial_role)
                     from public.user_roles ur where ur.user_id = auth.uid()), 0)
    end,
    -- A platform admin can always read finance, but reading is all this grants.
    case when public.is_admin() then 1 else 0 end
  );
$$;

-- 1b. The decision is carried out. Owned by postgres, which may write auth.users, auth.sessions and
--     auth.refresh_tokens (account_delete_self already does). Sessions and refresh tokens of a banned
--     account end at once; its access token dies at its own expiry, and until then the standing gates
--     (1c) refuse its writes. Staff access ends with good standing, as data, so it holds whatever the
--     bodies of the staff predicates are; restoring it is the administrator's separate decision.
create or replace function public.profiles_account_status_to_auth()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_banned boolean := coalesce(new.is_banned, false) or new.status = 'banned';
  v_status text := case
                     when v_banned then 'banned'
                     when coalesce(new.status, 'active') <> 'active' then new.status
                   end;
  v_closed boolean;
begin
  if v_status is not null then
    update public.workers
       set is_active = false, updated_at = now(), updated_by = auth.uid()
     where id = new.id and is_active;
    if found then
      perform public.fin_audit('worker_active_set', 'worker', new.id,
                               jsonb_build_object('active', false, 'cause', 'account_' || v_status));
    end if;
    update public.user_roles
       set financial_role = null, updated_at = now()
     where user_id = new.id and financial_role in ('employee', 'finance_admin');
    if found then
      perform public.fin_audit('employee_financial_role_set', 'user', new.id,
                               jsonb_build_object('role', null, 'cause', 'account_' || v_status));
    end if;
  end if;

  select (u.raw_app_meta_data ->> 'deleted_at') is not null into v_closed
    from auth.users u where u.id = new.id;
  if not found or v_closed then
    -- No sign-in identity, or an account account_delete_self() closed: its marks stay as they are.
    return new;
  end if;

  if v_banned then
    update auth.users
       set banned_until = '9999-12-31 00:00:00+00'::timestamptz,
           raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('account_status', 'banned'),
           updated_at = now()
     where id = new.id;
    delete from auth.sessions where user_id = new.id;
    delete from auth.refresh_tokens where user_id = new.id::text;
  else
    update auth.users
       set banned_until = case when banned_until = '9999-12-31 00:00:00+00'::timestamptz then null else banned_until end,
           raw_app_meta_data = case
                                 when v_status is null then coalesce(raw_app_meta_data, '{}'::jsonb) - 'account_status'
                                 else coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('account_status', v_status)
                               end,
           updated_at = now()
     where id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_account_status_to_auth() from public, anon, authenticated, service_role;

drop trigger if exists profiles_account_status_to_auth on public.profiles;
create trigger profiles_account_status_to_auth
  after update of status, is_banned on public.profiles
  for each row
  when (old.status is distinct from new.status or old.is_banned is distinct from new.is_banned)
  execute function public.profiles_account_status_to_auth();

-- 1c. The content tables refuse a write by an account that is not in good standing, and the two
--     chat tables refuse its reads. RESTRICTIVE: AND-ed with whatever each table already allows.
--     Only tables that already run RLS are touched (the forced-compliance rule, 20260726000002).
do $$
declare
  t text;
  v_rls boolean;
  skipped text[] := '{}';
  gated text[] := array[
    'posts', 'comments', 'post_reactions', 'comment_likes', 'reposts', 'post_community_groups',
    'stories', 'turismo_posts', 'turismo_journeys', 'turismo_journey_steps', 'turismo_journey_sub_steps',
    'turismo_journey_comments', 'turismo_journey_comment_likes', 'turismo_journey_reposts',
    'turismo_journey_stamps', 'stamps',
    'direct_messages', 'messages', 'group_members', 'group_topics',
    'market_items', 'market_purchases', 'bookings', 'reviews',
    'accommodations', 'accommodation_photos', 'services', 'blog_posts',
    'menu_requests', 'menu_packages', 'menu_services', 'interactive_menus',
    'saved_items', 'saved_collections', 'saved_collection_items',
    'geo_pins', 'geo_pin_reactions', 'events', 'event_participants',
    'dating_profiles', 'dating_likes', 'short_likes', 'short_reposts', 'video_posts',
    'polls', 'poll_options', 'poll_votes', 'immigration_assessments',
    'journey_ai_outputs', 'journey_arrival_checklist', 'journey_budget_items',
    'journey_chat_starred_messages', 'journey_courses', 'journey_discovery_messages',
    'journey_documents', 'journey_emergency_contacts', 'journey_expenses', 'journey_milestones',
    'journey_notes', 'journey_packing_list', 'journey_profiles', 'journey_task_dependencies',
    'journey_tasks'
  ];
begin
  foreach t in array gated loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    select relrowsecurity into v_rls from pg_class where oid = to_regclass('public.' || t);
    if not v_rls then
      skipped := skipped || t;
      continue;
    end if;
    execute format('drop policy if exists %I on public.%I', 'standing_gate_insert_' || t, t);
    execute format('create policy %I on public.%I as restrictive for insert to authenticated with check ((select public.session_in_good_standing()))',
                   'standing_gate_insert_' || t, t);
    execute format('drop policy if exists %I on public.%I', 'standing_gate_update_' || t, t);
    execute format('create policy %I on public.%I as restrictive for update to authenticated using ((select public.session_in_good_standing()))',
                   'standing_gate_update_' || t, t);
    execute format('drop policy if exists %I on public.%I', 'standing_gate_delete_' || t, t);
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using ((select public.session_in_good_standing()))',
                   'standing_gate_delete_' || t, t);
  end loop;
  foreach t in array array['direct_messages', 'messages'] loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    select relrowsecurity into v_rls from pg_class where oid = to_regclass('public.' || t);
    if not v_rls then
      continue;
    end if;
    execute format('drop policy if exists %I on public.%I', 'standing_gate_select_' || t, t);
    execute format('create policy %I on public.%I as restrictive for select to authenticated using ((select public.session_in_good_standing()))',
                   'standing_gate_select_' || t, t);
  end loop;
  if array_length(skipped, 1) is not null then
    raise warning 'standing gate NOT applied (RLS disabled on these tables): %', array_to_string(skipped, ', ');
  end if;
end $$;

-- 1d. "Revogar acesso" ends the finance rank too (20260813140000). The CEO's own role is not a worker
--     permission and changes only through fin_set_employee_role.
create or replace function public.worker_set_active(p_worker_id uuid, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  update public.workers
  set is_active = p_active, updated_at = now(), updated_by = v_uid
  where id = p_worker_id;

  if not found then
    raise exception 'Worker not found' using errcode = 'P0002';
  end if;

  if not p_active then
    update public.user_roles
       set financial_role = null, updated_at = now()
     where user_id = p_worker_id and financial_role in ('employee', 'finance_admin');
    if found then
      perform public.fin_audit('employee_financial_role_set', 'user', p_worker_id,
                               jsonb_build_object('role', null, 'cause', 'worker_revoked'));
    end if;
  end if;

  perform public.fin_audit('worker_active_set', 'worker', p_worker_id, jsonb_build_object('active', p_active));
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.worker_set_active(uuid, boolean) from public, anon;
grant execute on function public.worker_set_active(uuid, boolean) to authenticated;

-- 1e. The state the rules above would have produced, once (production 2026-11-07: no revoked worker holds
--     a rank and no account is banned or deactivated, so this changes nothing there; a replay stays honest).
do $cleanup$
declare
  r record;
begin
  for r in
    select ur.user_id from public.user_roles ur
     where ur.financial_role in ('employee', 'finance_admin')
       and (exists (select 1 from public.workers w where w.id = ur.user_id and not w.is_active)
            or not public.account_in_good_standing(ur.user_id))
  loop
    update public.user_roles set financial_role = null, updated_at = now() where user_id = r.user_id;
    perform public.fin_audit('employee_financial_role_set', 'user', r.user_id,
                             jsonb_build_object('role', null, 'cause', 'migration_20261107193000'));
  end loop;
  for r in
    select w.id from public.workers w where w.is_active and not public.account_in_good_standing(w.id)
  loop
    update public.workers set is_active = false, updated_at = now() where id = r.id;
    perform public.fin_audit('worker_active_set', 'worker', r.id,
                             jsonb_build_object('active', false, 'cause', 'migration_20261107193000'));
  end loop;
end
$cleanup$;

-- ------------------------------------------------------------------------------------------------
-- 2. A worker acts on members only (RBAC-1, CW-1, SMP-05) — 20261106110000 body plus the shield
-- ------------------------------------------------------------------------------------------------
create or replace function public.worker_manage_user(p_user_id uuid, p_action text, p_reason text default null, p_months integer default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_is_admin boolean := public.is_admin();
  v_until timestamptz;
  v_hold jsonb;
begin
  if not (v_is_admin or public.worker_has_permission('users')) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_action not in ('ban', 'activate', 'deactivate', 'delete') then
    raise exception 'Invalid action' using errcode = '22023';
  end if;
  if p_action = 'delete' and not v_is_admin then
    raise exception 'Only an admin can delete a user' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  -- The staff act on members: never on their own account, and a worker never on an administrator,
  -- a role holder or an active colleague (the administrator may: v_is_admin).
  if p_user_id = auth.uid() then
    raise exception 'Staff cannot act on their own account' using errcode = '42501', hint = 'self_target';
  end if;
  if not v_is_admin and public.staff_account(p_user_id) then
    raise exception 'Only an administrator can act on a staff account' using errcode = '42501', hint = 'staff_target';
  end if;

  -- The same rule for the staff: deactivating or deleting a specialist who has confirmed services to perform strands the customers.
  -- Ban and activate stay free (an emergency tool). The message is the console's, in Portuguese.
  if p_action in ('deactivate', 'delete') then
    v_hold := public.account_exit_hold(p_user_id);
    if (v_hold ->> 'count')::integer > 0 then
      perform public.booking_refuse(409, 'confirmed_services',
        'Este especialista tem serviços confirmados por realizar; o último termina em '
        || to_char((v_hold ->> 'until')::timestamptz at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC. '
        || 'Só pode ser desativado ou eliminado depois disso (banir continua possível numa emergência).',
        v_hold::text);
    end if;
  end if;

  if p_action = 'delete' then
    delete from public.profiles where id = p_user_id;
  elsif p_action = 'ban' then
    update public.profiles set status = 'banned', is_banned = true where id = p_user_id;
  elsif p_action = 'activate' then
    update public.profiles set status = 'active', is_banned = false, deactivated_until = null where id = p_user_id;
  elsif p_action = 'deactivate' then
    v_until := now() + make_interval(months => coalesce(p_months, 1));
    update public.profiles
    set status = 'deactivated', deactivated_until = v_until, deactivation_reason = p_reason
    where id = p_user_id;
  end if;

  perform public.worker_log_action('users', p_action, 'profile', p_user_id);
  perform public.fin_audit('worker_user_action', 'profile', p_user_id, jsonb_build_object('action', p_action));

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'action', p_action);
end;
$$;
revoke all on function public.worker_manage_user(uuid, text, text, integer) from public, anon;
grant execute on function public.worker_manage_user(uuid, text, text, integer) to authenticated;

-- ------------------------------------------------------------------------------------------------
-- 3. Leadership is given, never taken (RBAC-2) — 20260813160000 and 20260821140000 bodies
-- ------------------------------------------------------------------------------------------------
create or replace function public.appoint_national_leader(p_country_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_existing_leader uuid;
begin
  if not (public.is_admin() or public.worker_has_permission('leadership')) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() and not public.is_admin() then
    raise exception 'You cannot assign a leadership role to yourself' using errcode = '42501';
  end if;
  if not public.is_admin() and exists (select 1 from public.user_roles ur where ur.user_id = p_user_id and ur.role = 'admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if not exists (select 1 from public.countries where id = p_country_id) then
    raise exception 'Country not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  select id into v_existing_leader
  from public.profiles
  where leadership_country_id = p_country_id and platform_role = 'leader'
  for update;

  if v_existing_leader is not null and v_existing_leader <> p_user_id then
    raise exception 'This country already has a National Leader. Use Replace instead.' using errcode = 'P0001';
  end if;

  update public.profiles
  set platform_role = 'leader',
      leadership_country_id = p_country_id,
      leadership_city = null,
      appointed_at = now(),
      appointed_by = auth.uid()
  where id = p_user_id;

  perform public.worker_log_action('leadership', 'leader_appointed', 'profile', p_user_id);

  return jsonb_build_object('user_id', p_user_id, 'country_id', p_country_id, 'platform_role', 'leader');
end;
$$;
revoke all on function public.appoint_national_leader(uuid, uuid) from public, anon;
grant execute on function public.appoint_national_leader(uuid, uuid) to authenticated;

create or replace function public.add_coordinator(p_country_id uuid, p_user_id uuid, p_city text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_city text := nullif(btrim(coalesce(p_city, '')), '');
begin
  if not (public.is_admin() or public.worker_has_permission('leadership')) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() and not public.is_admin() then
    raise exception 'You cannot assign a leadership role to yourself' using errcode = '42501';
  end if;
  if not public.is_admin() and exists (select 1 from public.user_roles ur where ur.user_id = p_user_id and ur.role = 'admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_city is null then
    raise exception 'City is required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.countries where id = p_country_id) then
    raise exception 'Country not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  update public.profiles
  set platform_role = 'coordinator',
      leadership_country_id = p_country_id,
      leadership_city = v_city,
      appointed_at = now(),
      appointed_by = auth.uid()
  where id = p_user_id;

  perform public.worker_log_action('leadership', 'coordinator_added', 'profile', p_user_id);

  return jsonb_build_object('user_id', p_user_id, 'country_id', p_country_id, 'city', v_city, 'platform_role', 'coordinator');
end;
$$;
revoke all on function public.add_coordinator(uuid, uuid, text) from public, anon;
grant execute on function public.add_coordinator(uuid, uuid, text) to authenticated;

create or replace function public.replace_national_leader(p_country_id uuid, p_new_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_current_leader uuid;
  v_result jsonb;
begin
  if not (public.is_admin() or public.worker_has_permission('leadership')) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_new_user_id = auth.uid() and not public.is_admin() then
    raise exception 'You cannot assign a leadership role to yourself' using errcode = '42501';
  end if;
  if not public.is_admin() and exists (select 1 from public.user_roles ur where ur.user_id = p_new_user_id and ur.role = 'admin') then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if not exists (select 1 from public.countries where id = p_country_id) then
    raise exception 'Country not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.profiles where id = p_new_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  select id into v_current_leader
  from public.profiles
  where leadership_country_id = p_country_id and platform_role = 'leader'
  for update;

  if v_current_leader is not null and v_current_leader <> p_new_user_id then
    update public.profiles
    set platform_role = 'user', leadership_country_id = null, leadership_city = null,
        appointed_at = null, appointed_by = null
    where id = v_current_leader;
  end if;

  select public.appoint_national_leader(p_country_id, p_new_user_id) into v_result;

  perform public.worker_log_action('leadership', 'leader_replaced', 'profile', p_new_user_id);

  return v_result;
end;
$$;
revoke all on function public.replace_national_leader(uuid, uuid) from public, anon;
grant execute on function public.replace_national_leader(uuid, uuid) to authenticated;

-- The profiles guard: a staff member never changes their own leadership row (the administrator
-- excepted). Tiers 1 and 3 unchanged.
create or replace function public.enforce_admin_status_changes()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- Tier 1: identity/privilege fields. Admin only, no worker permission and no
  -- community role ever widens this — it is the one column set that could mint
  -- a new admin.
  if (NEW.role  is distinct from OLD.role
   or NEW.email is distinct from OLD.email)
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'Only an admin can change privileged profile fields (role/email).';
  end if;

  -- Leadership is given, never taken: nobody but an admin changes their own leadership row,
  -- whatever permission or community role they hold.
  if (NEW.platform_role         is distinct from OLD.platform_role
   or NEW.leadership_country_id is distinct from OLD.leadership_country_id
   or NEW.leadership_city       is distinct from OLD.leadership_city)
     and auth.uid() is not null
     and NEW.id = auth.uid()
     and not public.is_admin() then
    raise exception 'You cannot change your own leadership role.';
  end if;

  -- Tier 2: leadership assignment fields. Admin, a worker holding the
  -- 'leadership' permission, or a Country Leader acting on a City Leader inside
  -- their own country (see community_may_change_leadership).
  if (NEW.platform_role         is distinct from OLD.platform_role
   or NEW.leadership_country_id is distinct from OLD.leadership_country_id
   or NEW.leadership_city       is distinct from OLD.leadership_city
   or NEW.appointed_at          is distinct from OLD.appointed_at
   or NEW.appointed_by          is distinct from OLD.appointed_by)
     and auth.uid() is not null
     and not (
       public.is_admin()
       or public.worker_has_permission('leadership')
       or public.community_may_change_leadership(
            OLD.platform_role, OLD.leadership_country_id, OLD.leadership_city,
            NEW.platform_role, NEW.leadership_country_id, NEW.leadership_city)
     ) then
    raise exception 'Only an admin or an authorized worker can change leadership fields.';
  end if;

  -- Tier 3: moderation status fields. Admin, or a worker holding the 'users'
  -- permission. Community-level discipline lives in community_member_status and
  -- deliberately does NOT reach these columns.
  if (NEW.status    is distinct from OLD.status
   or NEW.is_banned is distinct from OLD.is_banned)
     and auth.uid() is not null
     and not (public.is_admin() or public.worker_has_permission('users')) then
    raise exception 'Only an admin or an authorized worker can change status/ban fields.';
  end if;

  return NEW;
end;
$$;
revoke all on function public.enforce_admin_status_changes() from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------
-- 4. user_roles is written by its RPCs only (RBAC-4; the user_roles half of STAFF-MFA-3)
-- ------------------------------------------------------------------------------------------------
revoke insert, update, delete, truncate, references, trigger on table public.user_roles from anon, authenticated;
do $$
begin
  if current_setting('server_version_num')::integer >= 170000 then
    execute 'revoke maintain on table public.user_roles from anon, authenticated';
  end if;
end $$;
alter table public.user_roles drop constraint if exists user_roles_role_check;
alter table public.user_roles add constraint user_roles_role_check check (role in ('user', 'admin'));
-- Harmless defence in depth, through the platform's single admin predicate (also lets an
-- administrator keep reading every row).
alter policy user_roles_modify_admin on public.user_roles
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ------------------------------------------------------------------------------------------------
-- 5. worker_create stores the permissions it audits (RBAC-5) — 20260813140000 body
-- ------------------------------------------------------------------------------------------------
create or replace function public.worker_create(p_user_id uuid, p_permissions jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if jsonb_typeof(p_permissions) <> 'array' then
    raise exception 'permissions must be a JSON array' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  insert into public.workers (id, permissions, created_by, updated_by)
  values (p_user_id, coalesce(p_permissions, '[]'::jsonb), v_uid, v_uid)
  on conflict (id) do update
    set is_active = true,
        permissions = coalesce(p_permissions, '[]'::jsonb),
        updated_at = now(),
        updated_by = v_uid;

  perform public.fin_audit('worker_created', 'worker', p_user_id, jsonb_build_object('permissions', p_permissions));
  return jsonb_build_object('ok', true, 'worker_id', p_user_id);
end;
$$;
revoke all on function public.worker_create(uuid, jsonb) from public, anon;
grant execute on function public.worker_create(uuid, jsonb) to authenticated;

-- ------------------------------------------------------------------------------------------------
-- 6. Finance (SF-01..SF-06)
-- ------------------------------------------------------------------------------------------------

-- 6a. Payment claims (20260813130000). Verification and rejection are fin_can_manage() powers
--     (financial_core.sql: "Can change money: … payment verification"); a verifier never settles
--     their own claim; the confirmed amount is positive and never above the claim (a larger
--     payment is a new claim), the currency is the claim's.
create or replace function public.fin_verify_payment_claim(p_claim_id uuid, p_category_code text, p_confirmed_amount numeric default null, p_confirmed_currency text default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_claim public.payment_claims%rowtype;
  v_amount numeric(20, 4);
  v_currency text;
  v_charge_id uuid;
  v_payment_id uuid;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  select * into v_claim from public.payment_claims where id = p_claim_id for update;
  if v_claim.id is null then
    raise exception 'Claim not found' using errcode = 'P0002';
  end if;
  if v_claim.user_id = v_uid then
    raise exception 'A staff member cannot verify their own payment' using errcode = '42501';
  end if;
  if v_claim.status <> 'claimed' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', v_claim.status);
  end if;
  if p_confirmed_currency is not null and p_confirmed_currency <> v_claim.currency then
    raise exception 'Currency must match the claim' using errcode = '22023';
  end if;
  if p_confirmed_amount is not null and (p_confirmed_amount <= 0 or p_confirmed_amount > v_claim.amount_claimed) then
    raise exception 'Confirmed amount must be positive and not above the claimed amount' using errcode = '22023';
  end if;

  v_amount := coalesce(p_confirmed_amount, v_claim.amount_claimed);
  v_currency := coalesce(p_confirmed_currency, v_claim.currency);

  v_charge_id := public.fin_record(
    p_kind => 'charge', p_category_code => p_category_code,
    p_idempotency_key => 'payment_claim_charge:' || p_claim_id::text,
    p_amount => v_amount, p_currency => v_currency,
    p_entity_type => 'payment_claim', p_entity_id => p_claim_id,
    p_subject_user_id => v_claim.user_id, p_description => 'Payment claim verified'
  );

  v_payment_id := public.fin_record(
    p_kind => 'payment', p_category_code => p_category_code,
    p_idempotency_key => 'payment_claim_payment:' || p_claim_id::text,
    p_amount => v_amount, p_currency => v_currency,
    p_entity_type => 'payment_claim', p_entity_id => p_claim_id,
    p_subject_user_id => v_claim.user_id, p_description => 'Bank payment verified',
    p_settles => v_charge_id
  );

  update public.payment_claims
  set status = 'verified', charge_transaction_id = v_charge_id, payment_transaction_id = v_payment_id,
      reviewed_by = v_uid, reviewed_at = now(), review_note = p_note
  where id = p_claim_id;

  perform public.fin_audit('payment_verified', 'payment_claim', p_claim_id,
    jsonb_build_object('amount', v_amount, 'currency', v_currency, 'charge_id', v_charge_id, 'payment_id', v_payment_id));

  return jsonb_build_object('ok', true, 'claim_id', p_claim_id, 'charge_id', v_charge_id, 'payment_id', v_payment_id);
end;
$$;
revoke all on function public.fin_verify_payment_claim(uuid, text, numeric, text, text) from public, anon;
grant execute on function public.fin_verify_payment_claim(uuid, text, numeric, text, text) to authenticated;

create or replace function public.fin_reject_payment_claim(p_claim_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  update public.payment_claims
  set status = 'rejected', reviewed_by = v_uid, reviewed_at = now(), review_note = p_note
  where id = p_claim_id and status = 'claimed';

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;

  perform public.fin_audit('payment_rejected', 'payment_claim', p_claim_id, jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.fin_reject_payment_claim(uuid, text) from public, anon;
grant execute on function public.fin_reject_payment_claim(uuid, text) to authenticated;

-- 6b. A refund returns what was verified: the charge row's amount and currency (SF-02).
create or replace function public.fin_refund_payment_claim(p_claim_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_claim public.payment_claims%rowtype;
  v_category_code text;
  v_amount numeric(20, 4);
  v_currency text;
  v_refund_id uuid;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  select * into v_claim from public.payment_claims where id = p_claim_id for update;
  if v_claim.id is null then
    raise exception 'Claim not found' using errcode = 'P0002';
  end if;
  if v_claim.status <> 'verified' or v_claim.charge_transaction_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_verified');
  end if;

  select c.code, t.amount_original, t.currency into v_category_code, v_amount, v_currency
  from public.financial_transactions t join public.financial_categories c on c.id = t.category_id
  where t.id = v_claim.charge_transaction_id;

  v_refund_id := public.fin_record(
    p_kind => 'refund', p_category_code => v_category_code,
    p_idempotency_key => 'payment_claim_refund:' || p_claim_id::text,
    p_amount => v_amount, p_currency => v_currency,
    p_entity_type => 'payment_claim', p_entity_id => p_claim_id,
    p_subject_user_id => v_claim.user_id, p_description => coalesce(p_reason, 'Refund'),
    p_settles => v_claim.charge_transaction_id
  );

  update public.payment_claims set status = 'refunded', reviewed_by = v_uid, reviewed_at = now(), review_note = p_reason
  where id = p_claim_id;

  perform public.fin_audit('payment_refunded', 'payment_claim', p_claim_id, jsonb_build_object('refund_id', v_refund_id, 'reason', p_reason));
  return jsonb_build_object('ok', true, 'refund_id', v_refund_id);
end;
$$;
revoke all on function public.fin_refund_payment_claim(uuid, text) from public, anon;
grant execute on function public.fin_refund_payment_claim(uuid, text) to authenticated;

-- 6c. Financial roles (SF-03) — 20260813170000 body with the guards 20260813120000 had meant to
--     keep: no change of one's own role once a CEO exists (so the first CEO can still be the
--     administrator bootstrapping), a CEO appointed only by a CEO, a CEO changed only by a CEO.
create or replace function public.fin_set_employee_role(p_user_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_is_ceo()) and not (select public.is_admin()) then
    raise exception 'CEO or admin authority only' using errcode = '42501';
  end if;
  if p_role is not null and p_role not in ('employee', 'finance_admin', 'ceo') then
    raise exception 'Invalid financial role' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() and exists (select 1 from public.user_roles where financial_role = 'ceo') then
    raise exception 'A staff member cannot change their own financial role' using errcode = '42501';
  end if;
  if p_role = 'ceo' and not (select public.fin_is_ceo())
     and exists (select 1 from public.user_roles where financial_role = 'ceo') then
    raise exception 'Only an existing CEO can appoint another CEO' using errcode = '42501';
  end if;
  if not (select public.fin_is_ceo())
     and exists (select 1 from public.user_roles where user_id = p_user_id and financial_role = 'ceo') then
    raise exception 'Only a CEO can change a CEO''s role' using errcode = '42501';
  end if;

  insert into public.user_roles (user_id, financial_role)
  values (p_user_id, p_role)
  on conflict (user_id) do update set financial_role = excluded.financial_role, updated_at = now();

  perform public.fin_audit('employee_financial_role_set', 'user', p_user_id, jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'financial_role', p_role);
end;
$$;
revoke all on function public.fin_set_employee_role(uuid, text) from public, anon;
grant execute on function public.fin_set_employee_role(uuid, text) to authenticated;

-- 6d. Panfilo credits, the 'ai_credits' permission (SF-04) — 20260813160000, 20260820120000 and 20261106120000 bodies.
create or replace function public.admin_grant_credits(p_user_id uuid, p_amount integer, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
DECLARE
    v_new_balance INT;
    v_transaction_id UUID;
    v_type TEXT;
    v_today INT;
BEGIN
    IF NOT (public.is_admin() OR public.worker_has_permission('ai_credits')) THEN
        RAISE EXCEPTION 'Apenas um administrador pode ajustar créditos.' USING ERRCODE = '42501';
    END IF;

    IF p_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Não pode creditar a própria conta.' USING ERRCODE = '42501';
    END IF;

    IF p_amount = 0 THEN
        RAISE EXCEPTION 'O valor do ajuste não pode ser zero.' USING ERRCODE = '22023';
    END IF;

    IF p_reason IS NULL OR char_length(trim(p_reason)) < 3 THEN
        RAISE EXCEPTION 'É necessário indicar um motivo para o ajuste.' USING ERRCODE = '22023';
    END IF;

    -- A worker's adjustment is bounded: 500 credits per operation (the largest pack on sale) and 2 000
    -- per rolling 24 hours, counted under a per-actor lock so parallel calls cannot all read the same
    -- total. Credits a plan includes (ai_admin_activate_subscription) are not adjustments and do not
    -- count; they are told apart by their reason, so an adjustment may not borrow that reason.
    -- An administrator is not bounded.
    IF NOT public.is_admin() THEN
        IF p_reason LIKE 'Créditos incluídos no plano %' THEN
            RAISE EXCEPTION 'Motivo reservado aos créditos incluídos num plano.' USING ERRCODE = '22023';
        END IF;
        IF abs(p_amount) > 500 THEN
            RAISE EXCEPTION 'Um funcionário ajusta até 500 créditos por operação.' USING ERRCODE = '22023';
        END IF;
        PERFORM pg_advisory_xact_lock(hashtextextended('admin_grant_credits:' || auth.uid()::text, 0));
        SELECT coalesce(sum(abs(t.amount)), 0) INTO v_today
          FROM public.ai_credit_transactions t
         WHERE t.actor_id = auth.uid()
           AND t.type IN ('admin_grant', 'admin_adjustment')
           AND t.reason NOT LIKE 'Créditos incluídos no plano %'
           AND t.created_at > now() - interval '24 hours';
        IF v_today + abs(p_amount) > 2000 THEN
            RAISE EXCEPTION 'Limite diário de ajustes de um funcionário atingido (2000 créditos).' USING ERRCODE = '22023';
        END IF;
    END IF;

    INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

    -- Clamped at 0, never forced negative — the requested amount is still logged in full below.
    UPDATE public.ai_credit_wallets
    SET balance = GREATEST(balance + p_amount, 0),
        lifetime_purchased = lifetime_purchased + GREATEST(p_amount, 0)
    WHERE id = p_user_id
    RETURNING balance INTO v_new_balance;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    v_type := CASE WHEN p_amount > 0 THEN 'admin_grant' ELSE 'admin_adjustment' END;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
    VALUES (p_user_id, v_type, p_amount, v_new_balance, p_reason, auth.uid())
    RETURNING id INTO v_transaction_id;

    PERFORM public.worker_log_action('ai_credits', v_type, 'ai_credit_wallet', p_user_id);

    RETURN jsonb_build_object('success', true, 'new_balance', v_new_balance, 'transaction_id', v_transaction_id);
END;
$$;
revoke all on function public.admin_grant_credits(uuid, integer, text) from public, anon;
grant execute on function public.admin_grant_credits(uuid, integer, text) to authenticated;

create or replace function public.ai_admin_fulfill_credit_purchase(p_user_id uuid, p_package_id uuid, p_request_id uuid default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
DECLARE
    v_uid UUID := auth.uid();
    v_req_id UUID;
    v_credits INT;
    v_pkg_name TEXT;
    v_new_balance INT;
    v_transaction_id UUID;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;
    IF p_user_id = v_uid THEN
        RAISE EXCEPTION 'Não pode creditar a própria conta.' USING ERRCODE = '42501';
    END IF;
    -- A worker fulfils the member's request; only an administrator records a purchase without one.
    IF p_request_id IS NULL AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Indique o pedido do membro.' USING ERRCODE = '42501';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    SELECT name INTO v_pkg_name FROM public.ai_credit_packages WHERE id = p_package_id;
    IF v_pkg_name IS NULL THEN
        RAISE EXCEPTION 'Pacote não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    IF p_request_id IS NOT NULL THEN
        -- The cited request must be this member's: another member's pending request never pays here.
        SELECT id, credits_amount INTO v_req_id, v_credits
        FROM public.ai_credit_purchase_requests
        WHERE id = p_request_id AND user_id = p_user_id AND status = 'pending'
        FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Pedido não encontrado, já processado ou cancelado.' USING ERRCODE = 'P0002';
        END IF;
    ELSE
        SELECT id, credits_amount INTO v_req_id, v_credits
        FROM public.ai_credit_purchase_requests
        WHERE user_id = p_user_id AND package_id = p_package_id AND status = 'pending'
        FOR UPDATE;

        IF NOT FOUND THEN
            SELECT credits_amount INTO v_credits FROM public.ai_credit_packages WHERE id = p_package_id;
        END IF;
    END IF;

    INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

    UPDATE public.ai_credit_wallets
    SET balance = balance + v_credits,
        lifetime_purchased = lifetime_purchased + v_credits
    WHERE id = p_user_id
    RETURNING balance INTO v_new_balance;

    INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
    VALUES (p_user_id, 'purchase', v_credits, v_new_balance, 'Compra manual: ' || v_pkg_name, v_uid)
    RETURNING id INTO v_transaction_id;

    IF v_req_id IS NOT NULL THEN
        UPDATE public.ai_credit_purchase_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(),
            transaction_id = v_transaction_id, handled_note = p_note
        WHERE id = v_req_id;
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_credit_purchase_fulfilled', 'ai_credit_transaction', v_transaction_id);
    PERFORM public.fin_audit('ai_credit_purchase_fulfilled', 'ai_credit_transaction', v_transaction_id,
        jsonb_build_object('user_id', p_user_id, 'package_id', p_package_id, 'credits_amount', v_credits));

    RETURN jsonb_build_object('success', true, 'transaction_id', v_transaction_id, 'new_balance', v_new_balance);
END;
$$;
revoke all on function public.ai_admin_fulfill_credit_purchase(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.ai_admin_fulfill_credit_purchase(uuid, uuid, uuid, text) to authenticated;

create or replace function public.ai_admin_activate_subscription(p_user_id uuid, p_plan_id uuid, p_cycles integer default 1, p_request_id uuid default null, p_payment_claim_id uuid default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
DECLARE
    v_uid UUID := auth.uid();
    v_plan public.ai_plans%ROWTYPE;
    v_existing public.ai_subscriptions%ROWTYPE;
    v_start TIMESTAMPTZ := now();
    v_end TIMESTAMPTZ;
    v_duration INTERVAL;
    v_sub_id UUID;
    v_new_balance INT;
    v_claim_used BOOLEAN;
    v_req_cycles INT;
BEGIN
    IF NOT public.ai_can_manage() THEN
        RAISE EXCEPTION 'Apenas administradores ou funcionários com permissão de créditos de IA.' USING ERRCODE = '42501';
    END IF;
    IF p_user_id = v_uid THEN
        RAISE EXCEPTION 'Não pode creditar a própria conta.' USING ERRCODE = '42501';
    END IF;
    -- A worker activates the member's request; only an administrator activates a plan without one.
    IF p_request_id IS NULL AND NOT public.is_admin() THEN
        RAISE EXCEPTION 'Indique o pedido do membro.' USING ERRCODE = '42501';
    END IF;
    -- A cited request is a pending request of this member for this plan (the console sends exactly
    -- that); a worker grants at most the cycles the member asked for.
    IF p_request_id IS NOT NULL THEN
        SELECT r.cycles INTO v_req_cycles
          FROM public.ai_subscription_requests r
         WHERE r.id = p_request_id AND r.user_id = p_user_id AND r.plan_id = p_plan_id AND r.status = 'pending'
         FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Pedido não encontrado, já processado ou cancelado.' USING ERRCODE = 'P0002';
        END IF;
        IF NOT public.is_admin() AND p_cycles > coalesce(v_req_cycles, 1) THEN
            RAISE EXCEPTION 'Um funcionário ativa no máximo a duração pedida pelo membro.' USING ERRCODE = '22023';
        END IF;
    END IF;
    -- R4b (card payments): staff cannot activate a manual plan over a running card subscription.
    PERFORM public.payment_assert_no_card_subscription(p_user_id);
    IF p_cycles IS NULL OR p_cycles < 1 OR p_cycles > 24 THEN
        RAISE EXCEPTION 'Duração inválida.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_plan FROM public.ai_plans WHERE id = p_plan_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Plano não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Utilizador não encontrado.' USING ERRCODE = 'P0002';
    END IF;

    -- A cited bank claim is a verified claim of this member that paid nothing else yet (not a plan,
    -- not an advertising deposit).
    IF p_payment_claim_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.payment_claims c
                        WHERE c.id = p_payment_claim_id AND c.user_id = p_user_id AND c.status = 'verified') THEN
            RAISE EXCEPTION 'Pagamento não verificado.' USING ERRCODE = '22023';
        END IF;
        -- An extension overwrites ai_subscriptions.payment_claim_id, so the audit trail of every earlier
        -- activation is read as well.
        IF EXISTS (SELECT 1 FROM public.ai_subscriptions s WHERE s.payment_claim_id = p_payment_claim_id)
           OR EXISTS (SELECT 1 FROM public.financial_audit_logs l
                       WHERE l.action = 'ai_subscription_activated'
                         AND l.metadata ->> 'payment_claim_id' = p_payment_claim_id::text) THEN
            RAISE EXCEPTION 'Este comprovativo já pagou um plano.' USING ERRCODE = '22023';
        END IF;
        IF to_regclass('public.ad_manual_deposits') IS NOT NULL THEN
            EXECUTE 'select exists (select 1 from public.ad_manual_deposits d where d.payment_claim_id = $1)'
               INTO v_claim_used USING p_payment_claim_id;
            IF coalesce(v_claim_used, false) THEN
                RAISE EXCEPTION 'Este comprovativo já pagou um depósito de anúncios.' USING ERRCODE = '22023';
            END IF;
        END IF;
    END IF;

    -- Cycles are counted in the PLAN's own billing interval: 1 cycle of a quarterly plan is 3
    -- months, not 1 — this is the bug this migration exists to fix.
    v_duration := (p_cycles * public.ai_plan_cycle_months(v_plan.billing_interval)) * INTERVAL '1 month';

    SELECT * INTO v_existing
    FROM public.ai_subscriptions
    WHERE user_id = p_user_id AND status = 'active'
    FOR UPDATE;

    IF FOUND THEN
        IF v_existing.plan_id = p_plan_id AND v_existing.current_period_end > now() THEN
            v_end := v_existing.current_period_end + v_duration;
            UPDATE public.ai_subscriptions
            SET current_period_end = v_end,
                payment_claim_id = COALESCE(p_payment_claim_id, payment_claim_id),
                activated_by = v_uid,
                note = COALESCE(p_note, note)
            WHERE id = v_existing.id
            RETURNING id INTO v_sub_id;
        ELSE
            UPDATE public.ai_subscriptions
            SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid
            WHERE id = v_existing.id;
            -- A card row whose renewal failed keeps status 'active' after its period (HandyPay is still retrying the card):
            -- closing it here must also stop the billing there, as ai_admin_cancel_subscription does.
            IF v_existing.source = 'card' AND v_existing.provider_subscription_id IS NOT NULL THEN
                PERFORM public.payment_enqueue_provider_cancel(v_existing.provider_subscription_id, FALSE, 'replaced_manual');
            END IF;
        END IF;
    END IF;

    IF v_sub_id IS NULL THEN
        v_end := v_start + v_duration;
        INSERT INTO public.ai_subscriptions (
            user_id, plan_id, status, started_at, current_period_start, current_period_end,
            activated_by, payment_claim_id, note
        ) VALUES (
            p_user_id, p_plan_id, 'active', v_start, v_start, v_end, v_uid, p_payment_claim_id, p_note
        )
        RETURNING id INTO v_sub_id;

        UPDATE public.ai_usage_sessions SET expires_at = now()
        WHERE user_id = p_user_id AND expires_at > now();
    END IF;

    IF v_plan.included_credits > 0 THEN
        INSERT INTO public.ai_credit_wallets (id) VALUES (p_user_id) ON CONFLICT (id) DO NOTHING;

        UPDATE public.ai_credit_wallets
        SET balance = balance + v_plan.included_credits,
            lifetime_purchased = lifetime_purchased + v_plan.included_credits
        WHERE id = p_user_id
        RETURNING balance INTO v_new_balance;

        INSERT INTO public.ai_credit_transactions (user_id, type, amount, balance_after, reason, actor_id)
        VALUES (p_user_id, 'admin_grant', v_plan.included_credits, v_new_balance,
                'Créditos incluídos no plano ' || v_plan.name, v_uid);
    END IF;

    IF p_request_id IS NOT NULL THEN
        UPDATE public.ai_subscription_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(), subscription_id = v_sub_id, handled_note = p_note
        WHERE id = p_request_id AND status = 'pending';
    ELSE
        UPDATE public.ai_subscription_requests
        SET status = 'approved', handled_by = v_uid, handled_at = now(), subscription_id = v_sub_id, handled_note = p_note
        WHERE user_id = p_user_id AND plan_id = p_plan_id AND status = 'pending';
    END IF;

    PERFORM public.worker_log_action('ai_credits', 'ai_subscription_activated', 'ai_subscription', v_sub_id);
    PERFORM public.fin_audit('ai_subscription_activated', 'ai_subscription', v_sub_id,
        jsonb_build_object('user_id', p_user_id, 'plan', v_plan.code, 'cycles', p_cycles, 'payment_claim_id', p_payment_claim_id));

    RETURN jsonb_build_object('success', true, 'subscription_id', v_sub_id, 'current_period_end', COALESCE(v_end, now()));
END;
$$;
revoke all on function public.ai_admin_activate_subscription(uuid, uuid, integer, uuid, uuid, text) from public, anon;
grant execute on function public.ai_admin_activate_subscription(uuid, uuid, integer, uuid, uuid, text) to authenticated;

-- The credit catalogue is edited by the administrator alone. Workers holding 'ai_credits' keep
-- reading it (costs were already readable by everyone; packages gain a read policy so the worker's
-- screen keeps listing inactive packs). The table grants stay: the console writes both tables
-- directly (src/pages/AdminPage.tsx) and the policies now decide.
drop policy if exists "Admins can manage AI credit costs" on public.ai_credit_costs;
create policy "Admins can manage AI credit costs" on public.ai_credit_costs
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "Admins can manage AI credit packages" on public.ai_credit_packages;
create policy "Admins can manage AI credit packages" on public.ai_credit_packages
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists ai_credit_packages_select_worker on public.ai_credit_packages;
create policy ai_credit_packages_select_worker on public.ai_credit_packages
  for select to authenticated
  using ((select public.worker_has_permission('ai_credits')));

-- 6e. One approval charge per page, service, menu or property (SF-05). The moderation hooks
--     (20260813150000, 20261006140000) build their idempotency keys with clock_timestamp(), so each
--     pending → active transition was a new charge against the owner and a new figure in the
--     approving employee's statistics. The ledger itself now refuses a second charge for the same
--     entity while an earlier one is not reversed; the hooks catch the refusal and skip the charge,
--     as they already do when no price is configured. A reversal (fin_record p_kind => 'reversal')
--     reopens the entity for a genuine second activation.
create or replace function public.fin_refuse_repeated_approval_charge()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.kind = 'charge'
     and new.entity_type in ('business_profile', 'service', 'menu', 'accommodation')
     and new.entity_id is not null
     and exists (
       select 1 from public.financial_charge_status s
        where s.entity_type = new.entity_type
          and s.entity_id = new.entity_id
          and s.category_id = new.category_id
          and s.settlement_status <> 'reversed') then
    raise exception 'An approval charge for this % already exists; record a reversal before charging it again', new.entity_type
      using errcode = 'P0001', hint = 'approval_charge_exists';
  end if;
  return new;
end;
$$;
revoke all on function public.fin_refuse_repeated_approval_charge() from public, anon, authenticated, service_role;

drop trigger if exists financial_transactions_one_approval_charge on public.financial_transactions;
create trigger financial_transactions_one_approval_charge
  before insert on public.financial_transactions
  for each row execute function public.fin_refuse_repeated_approval_charge();

-- 6f. Recurring billing bills the cycle's cadence and names the owner (SF-06) — 20260813150000 body.
create or replace function public.fin_process_recurring_billing()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row record;
  v_step interval;
  v_processed integer := 0;
  v_failed integer := 0;
begin
  for v_row in
    select bc.id, bc.business_id, bc.next_billing_at, pp.amount, pp.currency, pp.billing_interval, pp.id as plan_id
    from public.billing_cycles bc
    join public.financial_pricing_plans pp on pp.id = bc.pricing_plan_id
    where bc.status = 'active' and bc.next_billing_at <= now()
    order by bc.next_billing_at
  loop
    begin
      perform public.fin_record(
        p_kind => 'charge', p_category_code => 'business_activation',
        p_idempotency_key => 'recurring:' || v_row.id::text || ':' || v_row.next_billing_at::text,
        p_entity_type => 'billing_cycle', p_entity_id => v_row.id,
        p_business_id => v_row.business_id,
        p_subject_user_id => (select bp.owner_id from public.business_profiles bp where bp.id = v_row.business_id),
        p_description => 'Recurring business page fee (' || v_row.billing_interval || ')',
        p_billing_interval => v_row.billing_interval
      );

      v_step := public.fin_billing_interval_step(v_row.billing_interval);
      update public.billing_cycles
      set next_billing_at = v_row.next_billing_at + v_step, updated_at = now()
      where id = v_row.id;

      v_processed := v_processed + 1;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'Recurring billing failed for billing_cycle %: %', v_row.id, sqlerrm;
    end;
  end loop;

  perform public.fin_audit('recurring_billing_run', 'billing_cycle', null,
    jsonb_build_object('processed', v_processed, 'failed', v_failed));

  return jsonb_build_object('ok', true, 'processed', v_processed, 'failed', v_failed);
end;
$$;
revoke all on function public.fin_process_recurring_billing() from public, anon, authenticated;

-- ------------------------------------------------------------------------------------------------
-- 7. profiles_private: each tier sees what its screens show (SF-07, SMP-04, STAFF-MFA-5)
-- ------------------------------------------------------------------------------------------------
-- Same columns, order and types as production (CREATE OR REPLACE VIEW requires it; every masked column
-- is untypmodded, so a CASE keeps its type). Owner's rights (security_invoker = false, required by the
-- guard_profiles_private_owner_rights event trigger) because the WHERE and the masks are the only gate to
-- the private columns: profiles grants `authenticated` no SELECT on email, status, is_banned,
-- deactivated_until or deactivation_reason (and, from 20261107190500, gender and birth_date). Columns
-- every member may read from profiles are not masked: masking them would protect nothing.
-- The console screens and what they read (2026-11-07):
--   'users'        PeopleList, AdminUserDetail: e-mail, status, is_banned, deactivated_until
--   'deactivated'  PeopleList (deactivated), BusinessList owners: the same
--   'reports'      ReportsList: reported/reporter e-mail, reported status
--   finance, 'approvals', 'activations', 'messages', 'businesses', 'leadership', 'ai_credits',
--   'badreviews'   queues, pickers, owner/follower/customer embeds: e-mail
-- No staff screen shows gender, birth_date or deactivation_reason: the row's owner and the
-- administrator only. Each predicate is an initplan, evaluated once per query.
create or replace view public.profiles_private
with (security_barrier = true, security_invoker = false)
as
select
  p.id,
  p.username,
  case when g.email then p.email end as email,
  p.full_name,
  p.created_at,
  p.role,
  p.avatar_url,
  case when g.moderation then p.status end as status,
  case when g.moderation then p.is_banned end as is_banned,
  p.continent,
  p.country,
  p.language,
  p.preferred_language,
  p.theme,
  case when g.full_record then p.gender end as gender,
  case when g.full_record then p.birth_date end as birth_date,
  p.bio,
  p.origin_continent,
  p.origin_country,
  p.origin_city,
  p.current_city,
  p.spoken_languages,
  p.profession,
  p.interests,
  p.platform_role,
  p.leadership_country_id,
  p.leadership_city,
  p.appointed_at,
  p.appointed_by,
  p.community_visas,
  case when g.deactivation then p.deactivated_until end as deactivated_until,
  case when g.full_record then p.deactivation_reason end as deactivation_reason,
  p.poster_url,
  p.poster_background_id,
  p.country_code,
  p.origin_country_code,
  p.current_city_id,
  p.origin_city_id,
  p.destination_country_code,
  p.destination_country,
  -- Added to the view by 20261107200000_account_accessibility: the member's own reading and display
  -- preferences, shown by no staff screen, so the owner and the administrator only.
  case when g.full_record then p.accessibility end as accessibility
from public.profiles p
cross join lateral (
  select
    f.full_record,
    f.full_record or f.people or f.reports as moderation,
    f.full_record or f.people as deactivation,
    f.full_record or f.people or f.reports or f.directory as email
  from (
    select
      (p.id = (select auth.uid()) or (select public.is_admin())) as full_record,
      ((select public.worker_has_permission('users'))
        or (select public.worker_has_permission('deactivated'))) as people,
      (select public.worker_has_permission('reports')) as reports,
      ((select public.fin_can_view())
        or (select public.worker_has_permission('approvals'))
        or (select public.worker_has_permission('activations'))
        or (select public.worker_has_permission('messages'))
        or (select public.worker_has_permission('businesses'))
        or (select public.worker_has_permission('leadership'))
        or (select public.worker_has_permission('ai_credits'))
        or (select public.worker_has_permission('badreviews'))) as directory
  ) f
) g
where g.email;

revoke all on public.profiles_private from public, anon, authenticated;
grant select on public.profiles_private to authenticated;


-- ------------------------------------------------------------------------------------------------
-- 8. Moderation privacy (SMP-06..SMP-10)
-- ------------------------------------------------------------------------------------------------

-- 8a. 'reports' reads the rows a report references, nothing else (20260814100000, 20260814155237).
--     The console embeds message:messages(type, text) and pin:geo_pins(title) of reported rows only.
alter policy geo_pins_select_worker_reports on public.geo_pins
  using ((select public.worker_has_permission('reports'))
         and exists (select 1 from public.reports r where r.pin_id = geo_pins.id));

drop policy if exists messages_select_authenticated on public.messages;
create policy messages_select_authenticated on public.messages
  for select to authenticated
  using (
    user_id = current_user_id()
    or exists (select 1 from public.group_members gm
                where gm.user_id = (select auth.uid()) and gm.group_id = messages.group_id)
    or ((select public.worker_has_permission('reports'))
        and exists (select 1 from public.reports r where r.message_id = messages.id))
  );

-- 8b. 'geral' reads its dashboard RPC, not the rows (SMP-07; 20260814181551, 20260814100000).
--     admin_dashboard_overview() counts for itself; no staff screen reads these tables under 'geral'.
alter policy bookings_select_member on public.bookings
  using (business_id in (select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid()))
         or (select public.is_admin()));
alter policy posts_select_staff on public.posts
  using ((select public.worker_has_permission('approvals'))
         or (select public.worker_has_permission('reports')));
alter policy services_select_staff on public.services
  using ((select public.worker_has_permission('approvals')));
alter policy business_profiles_select_staff on public.business_profiles
  using ((select public.worker_has_permission('businesses'))
         or (select public.worker_has_permission('deactivated'))
         or (select public.worker_has_permission('approvals')));

-- 8c. A report keeps what was reported (SMP-08): a 500-character snapshot of the referenced row, taken
--     by the database at insert time; whatever the request sends in the column is overwritten. The read
--     runs with the reporter's own row security (it copies only what they could already see), and
--     reporters cannot read reports back (reports_select_admin / reports_select_worker). Adding the column makes inherit_platform_table_security() rebuild the table's
--     text-safety trigger with the column included; its other limits are unchanged (reason 20000,
--     status 100), and on UPDATE it skips unchanged columns, so resolving a report never re-checks it.
alter table public.reports add column if not exists subject_snapshot text;

-- SECURITY INVOKER: the snapshot is read with the reporter's own row security, so a report can copy
-- only what its reporter could already read (a report naming the id of a private pin or of a group
-- they are not in keeps no snapshot). The Panfilo report (SECURITY DEFINER) reads as its owner.
create or replace function public.reports_capture_subject()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  new.subject_snapshot := left(coalesce(
    (select coalesce(nullif(p.title, ''), p.content) from public.posts p where p.id = new.post_id),
    (select m.text from public.messages m where m.id = new.message_id and m.type = 'text'),
    (select g.title || E'\n' || coalesce(g.message, '') from public.geo_pins g where g.id = new.pin_id),
    (select s.caption from public.shorts s where s.id = new.short_id)), 500);
  return new;
end;
$$;
revoke all on function public.reports_capture_subject() from public, anon, authenticated, service_role;

drop trigger if exists reports_capture_subject on public.reports;
create trigger reports_capture_subject
  before insert on public.reports
  for each row execute function public.reports_capture_subject();

-- 8d. Every article is signed by its author (SMP-09). On INSERT a non-administrator's byline is their
--     own name (what BlogPage.tsx already sends); on UPDATE the author re-signs with their own name and
--     anyone else keeps the stored byline. An administrator keeps the free byline (the console always
--     sends one). RLS WITH CHECK runs after BEFORE triggers; is_news is not touched, so specialists'
--     articles (is_news = false) and leaders' news (is_news = true) keep passing their policies.
create or replace function public.blog_posts_sign_byline()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' or new.author_id = auth.uid() then
      new.author_name := coalesce(
        (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = auth.uid()),
        'Comunidade HIMMIH TRIP');
    else
      new.author_name := old.author_name;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.blog_posts_sign_byline() from public, anon, authenticated, service_role;

drop trigger if exists blog_posts_sign_byline on public.blog_posts;
create trigger blog_posts_sign_byline
  before insert or update on public.blog_posts
  for each row execute function public.blog_posts_sign_byline();

-- The production default ('Equipe Immigration') read as the team's when a byline was omitted.
alter table public.blog_posts alter column author_name set default 'Comunidade HIMMIH TRIP';

-- 8e. A report starts pending, 20 per reporter per hour (SMP-10). Every client insert sends 'pending' or
--     relies on the column default (PostCard, ChatGroupPage, UserActionMenu, geoPinsClient); the Panfilo
--     report (SECURITY DEFINER) inserts 'pending' and is counted by the same limit. The limiter skips
--     callers without a JWT.
alter policy reports_insert_own on public.reports
  with check (reporter_id = (select auth.uid()) and status = 'pending');

drop trigger if exists rate_limit_report_insert on public.reports;
create trigger rate_limit_report_insert
  before insert on public.reports
  for each row execute function public.enforce_write_rate_limit('report_insert', '20', '3600');

-- ------------------------------------------------------------------------------------------------
-- 9. Security codes are checked under the advisory lock (CW-2)
-- ------------------------------------------------------------------------------------------------
-- platform_check_security_code(key, code) (20261106120000) returns 'locked' | 'no_code' |
-- 'invalid_code' | null and records the attempt under pg_advisory_xact_lock('security_code:'||key).
-- It is executable by postgres only; every function below is SECURITY DEFINER owned by postgres.
-- Each keeps its authorization check, its validation order, its success shape and its other reasons.

create or replace function public.admin_set_security_code(p_key text, p_new_code text, p_current_code text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_existing text;
  v_failures integer;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  -- Serialises with platform_check_security_code() on the same key: N parallel guesses of the
  -- current code cannot all read "no failures yet".
  perform pg_advisory_xact_lock(hashtextextended('security_code:' || coalesce(p_key, ''), 0));

  if p_new_code is null or char_length(btrim(p_new_code)) < 8 then
    return jsonb_build_object('ok', false, 'reason', 'too_short');
  end if;

  select count(*) into v_failures
  from public.platform_security_attempts
  where key = p_key and not succeeded and created_at > now() - interval '15 minutes';

  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_existing from public.platform_security_codes where key = p_key;

  if v_existing is not null then
    if p_current_code is null or v_existing <> extensions.crypt(p_current_code, v_existing) then
      insert into public.platform_security_attempts (key, user_id, succeeded)
      values (p_key, (select auth.uid()), false);
      return jsonb_build_object('ok', false, 'reason', 'invalid_current_code', 'failures', v_failures + 1);
    end if;
  end if;

  insert into public.platform_security_codes (key, code_hash, updated_at)
  values (p_key, extensions.crypt(btrim(p_new_code), extensions.gen_salt('bf', 10)), now())
  on conflict (key) do update
    set code_hash = excluded.code_hash, updated_at = now();

  insert into public.platform_security_attempts (key, user_id, succeeded)
  values (p_key, (select auth.uid()), true);

  return jsonb_build_object('ok', true, 'rotated', v_existing is not null);
end;
$$;
revoke all on function public.admin_set_security_code(text, text, text) from public, anon;
grant execute on function public.admin_set_security_code(text, text, text) to authenticated;

create or replace function public.admin_set_post_moderation(p_enabled boolean, p_code text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_uid uuid := (select auth.uid());
  v_refusal text;
begin
  -- Authorization still raises: there is nothing to rate-limit about a
  -- non-admin, and we must not let them write audit rows at all.
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  v_refusal := public.platform_check_security_code('post_moderation_enabled', p_code);
  if v_refusal is not null then
    return jsonb_build_object('ok', false, 'reason', v_refusal);
  end if;

  insert into public.platform_settings (key, bool_value, updated_at, updated_by)
  values ('post_moderation_enabled', p_enabled, now(), v_uid)
  on conflict (key) do update
    set bool_value = excluded.bool_value, updated_at = now(), updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'post_moderation_enabled', p_enabled);
end;
$$;
revoke all on function public.admin_set_post_moderation(boolean, text) from public, anon;
grant execute on function public.admin_set_post_moderation(boolean, text) to authenticated;

create or replace function public.admin_set_mentoring_video(p_enabled boolean, p_code text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $$
declare
  v_uid uuid := (select auth.uid());
  v_refusal text;
begin
  if (select public.is_admin()) is distinct from true then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'p_enabled is required' using errcode = '22023';
  end if;

  if p_enabled then
    v_refusal := public.platform_check_security_code('mentoring_video_bookings', p_code);
    if v_refusal is not null then
      return jsonb_build_object('ok', false, 'reason', v_refusal);
    end if;
  end if;

  insert into public.platform_settings (key, bool_value, updated_at, updated_by)
  values ('mentoring_video_bookings', p_enabled, now(), v_uid)
  on conflict (key) do update
    set bool_value = excluded.bool_value, updated_at = now(), updated_by = excluded.updated_by;

  return jsonb_build_object('ok', true, 'enabled', p_enabled);
end;
$$;
revoke all on function public.admin_set_mentoring_video(boolean, text) from public, anon;
grant execute on function public.admin_set_mentoring_video(boolean, text) to authenticated;

create or replace function public.fin_set_pricing_plan(p_category_code text, p_name text, p_amount numeric, p_currency text, p_billing_interval text, p_grace_days integer, p_security_code text, p_effective_from timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $$
declare
  v_uid uuid := auth.uid();
  v_category_id uuid;
  v_refusal text;
  v_previous public.financial_pricing_plans%rowtype;
  v_new_id uuid;
  v_version integer;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  if p_amount is null or p_amount < 0 then
    raise exception 'Amount must be zero or greater' using errcode = '22023';
  end if;
  if p_billing_interval not in ('one_time', 'monthly', 'quarterly', 'semiannual', 'annual') then
    raise exception 'Invalid billing interval' using errcode = '22023';
  end if;

  v_refusal := public.platform_check_security_code('financial_pricing', p_security_code);
  if v_refusal is not null then
    return jsonb_build_object('ok', false, 'reason', v_refusal);
  end if;

  select id into v_category_id from public.financial_categories where code = p_category_code and is_active;
  if v_category_id is null then
    raise exception 'Unknown or inactive category %', p_category_code using errcode = 'P0002';
  end if;
  if p_currency not in (select code from public.financial_currencies) then
    raise exception 'Unknown currency %', p_currency using errcode = '22023';
  end if;
  perform public.fin_usd_rate(p_currency);

  select * into v_previous
  from public.financial_pricing_plans
  where category_id = v_category_id and billing_interval = p_billing_interval and is_active
  for update;

  v_version := coalesce(v_previous.version, 0) + 1;

  if v_previous.id is not null then
    update public.financial_pricing_plans
    set is_active = false, deactivated_at = now(), deactivated_by = v_uid, updated_at = now(), updated_by = v_uid
    where id = v_previous.id;
  end if;

  insert into public.financial_pricing_plans (
    category_id, name, amount, currency, billing_interval, grace_days,
    effective_from, is_active, version, supersedes_id, created_by, updated_by
  ) values (
    v_category_id, p_name, p_amount, p_currency, p_billing_interval, coalesce(p_grace_days, 0),
    coalesce(p_effective_from, now()), true, v_version, v_previous.id, v_uid, v_uid
  ) returning id into v_new_id;

  perform public.fin_audit('price_set', 'financial_pricing_plan', v_new_id, jsonb_build_object(
    'category', p_category_code, 'amount', p_amount, 'currency', p_currency,
    'billing_interval', p_billing_interval, 'previous_plan_id', v_previous.id, 'version', v_version
  ));

  return jsonb_build_object('ok', true, 'plan_id', v_new_id, 'version', v_version);
end;
$$;
revoke all on function public.fin_set_pricing_plan(text, text, numeric, text, text, integer, text, timestamptz) from public, anon;
grant execute on function public.fin_set_pricing_plan(text, text, numeric, text, text, integer, text, timestamptz) to authenticated;

create or replace function public.fin_deactivate_pricing_plan(p_plan_id uuid, p_security_code text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $$
declare
  v_uid uuid := auth.uid();
  v_refusal text;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  v_refusal := public.platform_check_security_code('financial_pricing', p_security_code);
  if v_refusal is not null then
    return jsonb_build_object('ok', false, 'reason', v_refusal);
  end if;

  update public.financial_pricing_plans
  set is_active = false, deactivated_at = now(), deactivated_by = v_uid, updated_at = now(), updated_by = v_uid
  where id = p_plan_id and is_active;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found_or_inactive');
  end if;

  perform public.fin_audit('price_deactivated', 'financial_pricing_plan', p_plan_id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.fin_deactivate_pricing_plan(uuid, text) from public, anon;
grant execute on function public.fin_deactivate_pricing_plan(uuid, text) to authenticated;

create or replace function public.fin_reset_period(p_security_code text, p_new_period_name text default null, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $$
declare
  v_uid uuid := auth.uid();
  v_refusal text;
  v_old public.financial_reporting_periods%rowtype;
  v_new_id uuid;
begin
  if not (select public.fin_is_ceo()) then
    raise exception 'CEO authority only' using errcode = '42501';
  end if;

  v_refusal := public.platform_check_security_code('financial_reset', p_security_code);
  if v_refusal is not null then
    return jsonb_build_object('ok', false, 'reason', v_refusal);
  end if;

  select * into v_old from public.financial_reporting_periods where status = 'open' for update;
  if v_old.id is null then
    return jsonb_build_object('ok', false, 'reason', 'no_open_period');
  end if;

  update public.financial_reporting_periods
  set status = 'closed', ends_at = now(), closed_at = now(), closed_by = v_uid,
      reason = coalesce(p_reason, reason)
  where id = v_old.id;

  insert into public.financial_reporting_periods (name, period_type, starts_at, status, opened_by)
  values (coalesce(nullif(btrim(p_new_period_name), ''), 'Período ' || to_char(now(), 'YYYY-MM-DD HH24:MI')),
          'custom', now(), 'open', v_uid)
  returning id into v_new_id;

  perform public.fin_audit('reporting_period_reset', 'financial_reporting_period', v_new_id, jsonb_build_object(
    'previous_period_id', v_old.id, 'previous_period_name', v_old.name,
    'new_period_id', v_new_id, 'reason', p_reason
  ));

  return jsonb_build_object('ok', true, 'previous_period_id', v_old.id, 'new_period_id', v_new_id);
end;
$$;
revoke all on function public.fin_reset_period(text, text, text) from public, anon;
grant execute on function public.fin_reset_period(text, text, text) to authenticated;

create or replace function public.fin_upsert_bank_account(p_id uuid, p_bank_name text, p_account_number text, p_account_holder text, p_currency text, p_country text, p_instructions text, p_security_code text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $$
declare
  v_uid uuid := auth.uid();
  v_refusal text;
  v_id uuid;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;
  if p_bank_name is null or btrim(p_bank_name) = '' then
    raise exception 'Bank name is required' using errcode = '22023';
  end if;
  if p_account_number is null or btrim(p_account_number) = '' then
    raise exception 'Account number/IBAN is required' using errcode = '22023';
  end if;
  if p_currency not in (select code from public.financial_currencies) then
    raise exception 'Unknown currency %', p_currency using errcode = '22023';
  end if;

  v_refusal := public.platform_check_security_code('financial_bank_accounts', p_security_code);
  if v_refusal is not null then
    return jsonb_build_object('ok', false, 'reason', v_refusal);
  end if;

  if p_id is null then
    insert into public.bank_accounts (bank_name, account_number, account_holder, currency, country, instructions, created_by, updated_by)
    values (btrim(p_bank_name), btrim(p_account_number), btrim(p_account_holder), p_currency, p_country, p_instructions, v_uid, v_uid)
    returning id into v_id;
    perform public.fin_audit('bank_account_added', 'bank_account', v_id, jsonb_build_object('bank_name', p_bank_name));
  else
    update public.bank_accounts
    set bank_name = btrim(p_bank_name), account_number = btrim(p_account_number), account_holder = btrim(p_account_holder),
        currency = p_currency, country = p_country, instructions = p_instructions,
        updated_at = now(), updated_by = v_uid
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Bank account not found' using errcode = 'P0002';
    end if;
    perform public.fin_audit('bank_account_edited', 'bank_account', v_id, jsonb_build_object('bank_name', p_bank_name));
  end if;

  return jsonb_build_object('ok', true, 'bank_account_id', v_id);
end;
$$;
revoke all on function public.fin_upsert_bank_account(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.fin_upsert_bank_account(uuid, text, text, text, text, text, text, text) to authenticated;

create or replace function public.fin_set_bank_account_active(p_id uuid, p_active boolean, p_security_code text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $$
declare
  v_uid uuid := auth.uid();
  v_refusal text;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  v_refusal := public.platform_check_security_code('financial_bank_accounts', p_security_code);
  if v_refusal is not null then
    return jsonb_build_object('ok', false, 'reason', v_refusal);
  end if;

  update public.bank_accounts
  set is_active = p_active,
      deactivated_at = case when p_active then null else now() end,
      deactivated_by = case when p_active then null else v_uid end,
      updated_at = now(), updated_by = v_uid
  where id = p_id;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  perform public.fin_audit(
    case when p_active then 'bank_account_activated' else 'bank_account_deactivated' end,
    'bank_account', p_id, '{}'::jsonb
  );
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.fin_set_bank_account_active(uuid, boolean, text) from public, anon;
grant execute on function public.fin_set_bank_account_active(uuid, boolean, text) to authenticated;

create or replace function public.fin_set_real_payment_notices(p_enabled boolean, p_code text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $$
declare
  v_uid uuid := auth.uid();
  v_refusal text;
begin
  if not (select public.fin_can_manage()) and not (select public.is_admin()) then
    raise exception 'Admin or financial manager only' using errcode = '42501';
  end if;

  v_refusal := public.platform_check_security_code('real_payment_notices_enabled', p_code);
  if v_refusal is not null then
    return jsonb_build_object('ok', false, 'reason', v_refusal);
  end if;

  insert into public.platform_settings (key, bool_value, updated_at, updated_by)
  values ('real_payment_notices_enabled', p_enabled, now(), v_uid)
  on conflict (key) do update set bool_value = excluded.bool_value, updated_at = now(), updated_by = excluded.updated_by;

  perform public.fin_audit(
    case when p_enabled then 'real_payment_notices_enabled' else 'real_payment_notices_disabled' end,
    'platform_setting', null, '{}'::jsonb
  );

  return jsonb_build_object('ok', true, 'real_payment_notices_enabled', p_enabled);
end;
$$;
revoke all on function public.fin_set_real_payment_notices(boolean, text) from public, anon;
grant execute on function public.fin_set_real_payment_notices(boolean, text) to authenticated;

-- ------------------------------------------------------------------------------------------------
-- Self-check: the migration aborts unless every gap is closed.
-- ------------------------------------------------------------------------------------------------
do $check$
declare
  t text;
  v_src text;
  v_fn text;
  v_rls boolean;
  v_gated text[] := array[
    'posts', 'comments', 'post_reactions', 'comment_likes', 'reposts', 'post_community_groups',
    'stories', 'turismo_posts', 'turismo_journeys', 'turismo_journey_steps', 'turismo_journey_sub_steps',
    'turismo_journey_comments', 'turismo_journey_comment_likes', 'turismo_journey_reposts',
    'turismo_journey_stamps', 'stamps',
    'direct_messages', 'messages', 'group_members', 'group_topics',
    'market_items', 'market_purchases', 'bookings', 'reviews',
    'accommodations', 'accommodation_photos', 'services', 'blog_posts',
    'menu_requests', 'menu_packages', 'menu_services', 'interactive_menus',
    'saved_items', 'saved_collections', 'saved_collection_items',
    'geo_pins', 'geo_pin_reactions', 'events', 'event_participants',
    'dating_profiles', 'dating_likes', 'short_likes', 'short_reposts', 'video_posts',
    'polls', 'poll_options', 'poll_votes', 'immigration_assessments',
    'journey_ai_outputs', 'journey_arrival_checklist', 'journey_budget_items',
    'journey_chat_starred_messages', 'journey_courses', 'journey_discovery_messages',
    'journey_documents', 'journey_emergency_contacts', 'journey_expenses', 'journey_milestones',
    'journey_notes', 'journey_packing_list', 'journey_profiles', 'journey_task_dependencies',
    'journey_tasks'
  ];
begin
  -- 0. Helpers: the caller-only one is for clients, the others for nobody.
  if has_function_privilege('authenticated', 'public.account_in_good_standing(uuid)', 'execute')
     or has_function_privilege('anon', 'public.account_in_good_standing(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.staff_account(uuid)', 'execute')
     or has_function_privilege('anon', 'public.staff_account(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.session_in_good_standing()', 'execute')
     or has_function_privilege('anon', 'public.session_in_good_standing()', 'execute') then
    raise exception 'staff: helper grants are not as intended';
  end if;
  if (select p.proargnames from pg_proc p where p.oid = 'public.staff_account(uuid)'::regprocedure) is distinct from array['p_user'] then
    raise exception 'staff: staff_account() must keep the parameter name 20261107194000 restates it with';
  end if;

  -- 1. Standing: every predicate asks for it; the ban is carried out; the gates exist.
  foreach v_fn in array array['worker_has_permission(text)', 'worker_is_active()', 'is_active_worker()',
                              'is_platform_leader()', 'fin_my_rank()'] loop
    select p.prosrc into v_src from pg_proc p where p.oid = ('public.' || v_fn)::regprocedure;
    if v_src !~ 'account_in_good_standing' then
      raise exception 'staff: % does not require good standing', v_fn;
    end if;
  end loop;
  if not exists (select 1 from pg_trigger where tgname = 'profiles_account_status_to_auth'
                  and tgrelid = 'public.profiles'::regclass and not tgisinternal) then
    raise exception 'staff: the ban is not carried out';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.profiles_account_status_to_auth()'::regprocedure;
  if v_src !~ 'banned_until' or v_src !~ 'auth\.sessions' or v_src !~ 'update public\.workers' or v_src !~ 'financial_role = null' then
    raise exception 'staff: a ban does not reach auth, the worker row and the finance rank';
  end if;
  foreach t in array v_gated loop
    if to_regclass('public.' || t) is null then continue; end if;
    select relrowsecurity into v_rls from pg_class where oid = to_regclass('public.' || t);
    if not v_rls then continue; end if;
    if (select count(*) from pg_policies where schemaname = 'public' and tablename = t
         and policyname in ('standing_gate_insert_' || t, 'standing_gate_update_' || t, 'standing_gate_delete_' || t)
         and permissive = 'RESTRICTIVE' and roles = '{authenticated}'
         and coalesce(qual, with_check) ~ 'session_in_good_standing') <> 3 then
      raise exception 'staff: standing gate missing on %', t;
    end if;
  end loop;
  foreach t in array array['direct_messages', 'messages'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    select relrowsecurity into v_rls from pg_class where oid = to_regclass('public.' || t);
    if v_rls and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t
                              and policyname = 'standing_gate_select_' || t and permissive = 'RESTRICTIVE') then
      raise exception 'staff: standing read gate missing on %', t;
    end if;
  end loop;
  if exists (select 1 from public.workers w where w.is_active and not public.account_in_good_standing(w.id))
     or exists (select 1 from public.user_roles ur
                 where ur.financial_role in ('employee', 'finance_admin')
                   and (exists (select 1 from public.workers w where w.id = ur.user_id and not w.is_active)
                        or not public.account_in_good_standing(ur.user_id))) then
    raise exception 'staff: a revoked, banned or deactivated account still holds staff access';
  end if;

  -- 2-5. RBAC bodies and user_roles.
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.worker_manage_user(uuid,text,text,integer)'::regprocedure;
  if v_src !~ 'staff_account\(p_user_id\)' or v_src !~ 'self_target' or v_src !~ 'staff_target' then
    raise exception 'staff: worker_manage_user still acts on staff';
  end if;
  foreach v_fn in array array['appoint_national_leader(uuid,uuid)', 'add_coordinator(uuid,uuid,text)', 'replace_national_leader(uuid,uuid)'] loop
    select p.prosrc into v_src from pg_proc p where p.oid = ('public.' || v_fn)::regprocedure;
    if v_src !~ 'leadership role to yourself' then
      raise exception 'staff: % still assigns leadership to its caller', v_fn;
    end if;
  end loop;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.enforce_admin_status_changes()'::regprocedure;
  if v_src !~ 'own leadership role' then
    raise exception 'staff: the profiles guard still lets a worker change their own leadership';
  end if;
  if exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['insert', 'update', 'delete', 'truncate']) p
              where has_table_privilege(r, 'public.user_roles', p)) then
    raise exception 'staff: user_roles is still writable by clients';
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.user_roles'::regclass and conname = 'user_roles_role_check') then
    raise exception 'staff: user_roles.role has no CHECK';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.worker_create(uuid,jsonb)'::regprocedure;
  if v_src !~ 'permissions = coalesce\(p_permissions' then
    raise exception 'staff: worker_create still keeps old permissions on conflict';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.worker_set_active(uuid,boolean)'::regprocedure;
  if v_src !~ 'financial_role = null' then
    raise exception 'staff: worker_set_active still leaves a financial rank behind';
  end if;

  -- 6. Finance.
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.fin_verify_payment_claim(uuid,text,numeric,text,text)'::regprocedure;
  if v_src !~ 'fin_can_manage' or v_src ~ 'fin_can_view' or v_src !~ 'own payment' or v_src !~ 'Currency must match the claim' then
    raise exception 'staff: fin_verify_payment_claim is not bound to the claim';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.fin_reject_payment_claim(uuid,text)'::regprocedure;
  if v_src !~ 'fin_can_manage' or v_src ~ 'fin_can_view' then
    raise exception 'staff: fin_reject_payment_claim is still open to the view tier';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.fin_refund_payment_claim(uuid,text)'::regprocedure;
  if v_src !~ 't\.amount_original' or v_src ~ 'p_amount => v_claim\.amount_claimed' then
    raise exception 'staff: fin_refund_payment_claim still refunds the claimed amount';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.fin_set_employee_role(uuid,text)'::regprocedure;
  if v_src !~ 'own financial role' or v_src !~ 'Only an existing CEO' or v_src !~ 'Only a CEO can change' then
    raise exception 'staff: fin_set_employee_role lacks its guards';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.admin_grant_credits(uuid,integer,text)'::regprocedure;
  if v_src !~ 'própria conta' or v_src !~ '> 2000' or v_src !~ 'pg_advisory_xact_lock' or v_src !~ 'Motivo reservado' then
    raise exception 'staff: admin_grant_credits is unbounded';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.ai_admin_fulfill_credit_purchase(uuid,uuid,uuid,text)'::regprocedure;
  if v_src !~ 'própria conta' or v_src !~ 'Indique o pedido'
     or v_src !~ 'WHERE id = p_request_id AND user_id = p_user_id AND status = ''pending''' then
    raise exception 'staff: ai_admin_fulfill_credit_purchase lacks its guards';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.ai_admin_activate_subscription(uuid,uuid,integer,uuid,uuid,text)'::regprocedure;
  if v_src !~ 'própria conta' or v_src !~ 'Indique o pedido' or v_src !~ 'Pagamento não verificado'
     or v_src !~ 'r\.user_id = p_user_id AND r\.plan_id = p_plan_id' or v_src !~ 'financial_audit_logs' then
    raise exception 'staff: ai_admin_activate_subscription lacks its guards';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public'
              and tablename in ('ai_credit_costs', 'ai_credit_packages')
              and cmd <> 'SELECT'
              and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'worker_has_permission') then
    raise exception 'staff: the credit catalogue is still writable by workers';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ai_credit_packages'
                  and policyname = 'ai_credit_packages_select_worker' and cmd = 'SELECT') then
    raise exception 'staff: workers lost their read of the credit packages';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'financial_transactions_one_approval_charge'
                  and tgrelid = 'public.financial_transactions'::regclass) then
    raise exception 'staff: repeated approval charges are not refused';
  end if;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.fin_process_recurring_billing()'::regprocedure;
  if v_src !~ 'p_billing_interval => v_row\.billing_interval' or v_src !~ 'p_subject_user_id' then
    raise exception 'staff: recurring billing still bills the one-time price';
  end if;

  -- 7. profiles_private: no longer opened by "any active worker"; the private columns are masked.
  v_src := pg_get_viewdef('public.profiles_private'::regclass);
  if v_src ~ 'is_active_worker' or v_src !~ 'worker_has_permission' then
    raise exception 'staff: profiles_private still opens to every worker';
  end if;
  foreach t in array array['email', 'status', 'is_banned', 'gender', 'birth_date', 'deactivated_until', 'deactivation_reason', 'accessibility'] loop
    if v_src !~ ('CASE\s+WHEN\s+g\.[a-z_]+\s+THEN\s+p\.' || t || '\s') then
      raise exception 'staff: profiles_private does not mask %', t;
    end if;
  end loop;
  if (select count(*) from pg_attribute a where a.attrelid = 'public.profiles_private'::regclass and a.attnum > 0 and not a.attisdropped) <> 41 then
    raise exception 'staff: profiles_private changed its column list';
  end if;
  if exists (select 1 from pg_class c where c.oid = 'public.profiles_private'::regclass
              and ('security_invoker=true' = any (coalesce(c.reloptions, '{}')) or not ('security_barrier=true' = any (coalesce(c.reloptions, '{}'))))) then
    raise exception 'staff: profiles_private lost its owner''s rights or its barrier';
  end if;
  if has_table_privilege('anon', 'public.profiles_private', 'select')
     or not has_table_privilege('authenticated', 'public.profiles_private', 'select')
     or has_table_privilege('authenticated', 'public.profiles_private', 'insert')
     or has_table_privilege('authenticated', 'public.profiles_private', 'update') then
    raise exception 'staff: profiles_private grants are not as intended';
  end if;

  -- 8. Moderation privacy.
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'geo_pins'
              and policyname = 'geo_pins_select_worker_reports' and coalesce(qual, '') !~ 'reports r') then
    raise exception 'staff: reports still read every pin';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'messages'
              and policyname = 'messages_select_authenticated' and coalesce(qual, '') !~ 'reports r') then
    raise exception 'staff: reports still read every message';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public'
              and policyname in ('bookings_select_member', 'posts_select_staff', 'services_select_staff', 'business_profiles_select_staff')
              and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'geral') then
    raise exception 'staff: ''geral'' still reads rows';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reports' and column_name = 'subject_snapshot')
     or not exists (select 1 from pg_trigger where tgname = 'reports_capture_subject' and tgrelid = 'public.reports'::regclass) then
    raise exception 'staff: reports keep no snapshot of what was reported';
  end if;
  if (select p.prosecdef from pg_proc p where p.oid = 'public.reports_capture_subject()'::regprocedure) then
    raise exception 'staff: the report snapshot reads past the reporter''s row security';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'blog_posts_sign_byline' and tgrelid = 'public.blog_posts'::regclass)
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'blog_posts'
                 and column_name = 'author_name' and coalesce(column_default, '') ~ 'Equipe') then
    raise exception 'staff: a leader can still publish under the team''s byline';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reports' and policyname = 'reports_insert_own'
              and coalesce(with_check, '') !~ 'pending')
     or not exists (select 1 from pg_trigger where tgname = 'rate_limit_report_insert' and tgrelid = 'public.reports'::regclass) then
    raise exception 'staff: reports can still be inserted pre-resolved or without limit';
  end if;

  -- 9. Security codes.
  foreach v_fn in array array['admin_set_post_moderation(boolean,text)', 'admin_set_mentoring_video(boolean,text)',
                              'fin_set_pricing_plan(text,text,numeric,text,text,integer,text,timestamptz)',
                              'fin_deactivate_pricing_plan(uuid,text)', 'fin_reset_period(text,text,text)',
                              'fin_upsert_bank_account(uuid,text,text,text,text,text,text,text)',
                              'fin_set_bank_account_active(uuid,boolean,text)', 'fin_set_real_payment_notices(boolean,text)'] loop
    select p.prosrc into v_src from pg_proc p where p.oid = ('public.' || v_fn)::regprocedure;
    if v_src !~ 'platform_check_security_code' or v_src ~ 'extensions\.crypt' then
      raise exception 'staff: % still checks the security code inline', v_fn;
    end if;
  end loop;
  select p.prosrc into v_src from pg_proc p where p.oid = 'public.admin_set_security_code(text,text,text)'::regprocedure;
  if v_src !~ 'pg_advisory_xact_lock' then
    raise exception 'staff: admin_set_security_code does not take the lock';
  end if;
  if has_function_privilege('authenticated', 'public.platform_check_security_code(text,text)', 'execute') then
    raise exception 'staff: platform_check_security_code became executable by clients';
  end if;
end
$check$;
