-- The database requires the staff's second factor (the runbook's Phase 2, docs/runbooks/staff-console.md).
--
-- WHAT WAS WRONG (2026-11-07 production audit, STAFF-MFA-1 to STAFF-MFA-4 and the token half of STAFF-MFA-5):
--
-- 1. Every staff predicate was role-only. is_admin() asked user_roles; worker_has_permission(),
--    worker_is_active() and is_active_worker() asked workers; fin_my_rank(), fin_can_manage() and
--    fin_is_ceo() asked user_roles.financial_role; the HIMMIH Ads and HIMMIH Business staff predicates
--    composed is_admin() with ads_role / business_role. None read the token's assurance level. Only four
--    staff RPCs checked `aal = 'aal2'` themselves (admin_dashboard_overview, staff_resolve_report,
--    staff_review_activation, staff_set_business_status); the other staff RPCs, the row policies built on
--    the predicates, profiles_private and the profiles guard triggers accepted a password-only token. The
--    second factor the console asks for was never consulted by the database: a stolen or phished staff
--    password reached worker_manage_user, admin_grant_credits, fin_refund_payment_claim, ads_admin_money,
--    business_admin_grant_plan and worker_create straight through PostgREST.
-- 2. Two policy sets read user_roles inline instead of calling is_admin() — admins_can_manage_all_profiles
--    on profiles and journey_ai_instructions_admin_* — so a rule placed in the predicate would not have
--    reached them. No migration in the repository defined them (production drift); they are the only
--    policies in the database that read user_roles or workers inline.
-- 3. HIMMIH Business and HIMMIH Ads mint their own sessions by magic link (worker/sso/core.ts), which are
--    aal1 by construction, and their staff checks compose is_admin(). Requiring aal2 inside the predicates
--    alone would have switched the administrator's Business and Ads staff screens off; leaving those
--    predicates role-only would have left ads_admin_* / business_admin_* open to a HIMMIH password-only
--    token called through PostgREST. The handoff itself (ads_sso_issue, platform_sso_issue) required aal2
--    only from accounts that already had a factor, so an Ads or Business role holder who never enrolled
--    reached those powers with a password alone.
-- 4. Nothing let an administrator reset a colleague's second factor; the e-mailed self-service reset was
--    the only way back, and it made no difference between a member and a staff account.
--
-- THE RULE, IN ONE PLACE: public.staff_second_factor_ok(). It is true when
--   (a) the account has a verified factor, the token says aal2 and the session the token names still
--       exists at aal2 in auth.sessions and has not passed its not_after (a signed-out, reset or timed-out
--       session stops counting at once, not at the token's expiry); or
--   (b) the account has no verified factor and the enrolment deadline has not passed; or
--   (c) the account has a verified factor and the session is a HIMMIH Business / HIMMIH Ads session the
--       Worker minted from a handoff that an aal2 HIMMIH session issued (below).
-- Every staff predicate — is_admin(), worker_has_permission(), worker_is_active(), is_active_worker(),
-- fin_my_rank(), fin_can_manage(), fin_is_ceo(), ads_is_staff(), ads_is_admin(), business_is_staff(),
-- business_is_admin() — now answers false unless its role holds AND staff_second_factor_ok(). The role is
-- tested first, so a member never reaches the second-factor test. The composed predicates (fin_can_view,
-- fin_can_moderate, ai_can_manage, shorts_can_moderate, specialist_verification_is_staff, community_role,
-- transfer_evidence_staff_may*, business_require_staff, ads_admin_require) follow without a change, and so
-- do every staff RPC, policy, view and trigger built on them. The production catalog was searched for any
-- SECURITY DEFINER function or policy that authorises the caller by reading user_roles / workers itself:
-- apart from the predicates there is worker_log_session() (it records that a worker signed in, grants
-- nothing, and must run before the second factor to record the sign-in, so it is left as is) and the two
-- inline policy sets above (rewritten here). The self-check at the end keeps it that way.
-- A member-facing read that calls is_admin() only to widen what it returns (blog_posts_select,
-- business_profiles_select_public, community_role 'global_admin', booking_menu, the payment catalogues,
-- the rollout flags) does not break for an administrator at aal1: it answers the member view.
--
-- THE ENROLMENT DEADLINE. Production on 2026-11-07: four staff accounts — the administrator, who also
-- holds the finance and Ads roles and has a verified factor, and three active workers without one.
-- Refusing every account without a factor at once would lock the workers out, so:
--   * an account WITH a verified factor must present aal2 from this migration on. The administrator
--     already does: the console renders only at aal2, immitrip.com challenges at every sign-in, and the
--     Business/Ads handoff requires aal2 of a factor holder;
--   * an account WITHOUT a factor is refused only after the deadline kept in public.platform_settings,
--     key 'staff_second_factor', jsonb_value {"enrol_by": <timestamptz or null>}. The row is created here
--     with {"enrol_by": null} = not yet. A value that does not read as a moment counts as a deadline that
--     has passed (it never widens access). The row is hidden from clients (platform_settings_select);
--     writing it takes postgres or the administrator's audited RPC below.
-- HOW THE ADMINISTRATOR TURNS IT ON:
--   1. Tell the workers to enrol: the console's first screen does it (ConsoleGate 'mfa-enrol' →
--      TwoFactorSettings), or immitrip.com Settings › Segurança. Check who is left, from an aal2 session:
--        select public.staff_second_factor_status() ->> 'staff_without_factor';
--      or, in the SQL editor:
--        select count(*) from (select ur.user_id from public.user_roles ur
--                               where ur.role = 'admin' or ur.financial_role is not null
--                                  or ur.ads_role is not null or ur.business_role is not null
--                              union select w.id from public.workers w where w.is_active) s
--         where not exists (select 1 from auth.mfa_factors f where f.user_id = s.user_id and f.status = 'verified');
--   2. Set the deadline, in the SQL editor as postgres (recorded in the finance audit like the RPC does):
--        update public.platform_settings
--           set jsonb_value = jsonb_build_object('enrol_by', '2026-12-01T00:00:00Z'), updated_at = now()
--         where key = 'staff_second_factor';
--        insert into public.financial_audit_logs (actor_role, action, entity_type, metadata)
--        values ('postgres', 'staff_second_factor_deadline_set', 'platform_setting',
--                jsonb_build_object('enrol_by', '2026-12-01T00:00:00Z'));
--      or, once the console offers the control, through
--        rpc('admin_set_staff_second_factor_deadline', { p_enrol_by: '2026-12-01T00:00:00Z' })
--      from an aal2 administrator session: audited ('staff_second_factor_deadline_set'), it returns how many
--      staff accounts still lack a factor, and refuses a past date while the caller has no factor of their
--      own (so an administrator cannot lock themself out). A date in the past closes the window at once;
--      null reopens it (the rollback of the switch).
--   A worker refused after the deadline is not locked out for good: GoTrue lets an account without a
--   verified factor enrol at aal1, so the console's enrolment screen still works and the next sign-in is
--   aal2. Anyone can ask about themself: select public.staff_second_factor_status();
--
-- HIMMIH BUSINESS AND HIMMIH ADS SESSIONS. The Worker mints the product session right after it redeems the
-- handoff grant (worker/sso/core.ts: redeem → generate_link → verify; 0.16 s between the grant's used_at
-- and the session's created_at in production, amr 'otp', aal1). The grant now records the assurance of the
-- HIMMIH session that issued it (new column aal on platform_sso_grants and ads_sso_grants), and
-- staff_handoff_assurance() recognises the minted session from facts the database holds itself: the
-- token's session_id names an aal1 row of auth.sessions of the same user, whose only authentication
-- methods (auth.mfa_amr_claims) are the e-mail OTP / magic link the Worker verifies server-side, created
-- within 30 seconds after one of that user's grants was redeemed (the Worker's own time limit for the
-- three auth calls of a mint). Such a session carries the grant's assurance; an e-mailed sign-in of the
-- same account would have to land inside the same 30 seconds as a genuine aal2 handoff to borrow it.
-- The product sessions live 12 hours (worker/ads/session.ts, worker/business/session.ts) and
-- ads_lifecycle_tick() keeps a grant for a day after it expires, so the evidence outlives the session; a
-- future purge of the grants must keep redeemed ones at least that long. A HIMMIH password-only token can
-- no longer reach ads_admin_* / business_admin_* through PostgREST, and the administrator's Business and Ads
-- staff screens keep working from a handoff made at aal2. Sessions minted before this migration come from
-- grants without a recorded assurance and count as aal1: the administrator opens Business and Ads again
-- from immitrip.com once after applying it. The handoff (ads_sso_issue, platform_sso_issue) also refuses an
-- administrator or a holder of that product's role who fails staff_second_factor_ok(), with the message the
-- Worker already maps ("complete two-factor verification on HIMMIH first"); a member's handoff is unchanged.
--
-- THE STAFF SECOND FACTOR IS RESET BY AN ADMINISTRATOR, NEVER BY E-MAIL. request_mfa_reset() and
-- redeem_mfa_reset() refuse staff accounts in 20261107191000 (the member side of the reset lives there and
-- is not touched here). This file adds what that one does not: a BEFORE INSERT trigger on
-- public.mfa_reset_tokens refuses a reset token for a staff account (SQLSTATE 42501, hint
-- 'staff_contact_admin'), whatever the body of a future request_mfa_reset(); unused tokens of staff
-- accounts are spent (production holds none); and admin_reset_staff_mfa(p_user_id, p_code) lets the
-- administrator (aal2, with the security code of key 'staff_mfa') remove a colleague's factors and end
-- their sessions, audited (financial_audit_logs 'staff_mfa_reset') and notified. The code is created the
-- first time it is asked for, as the console's other keys are (SecurityCodeGate securityKey="staff_mfa"
-- calls admin_set_security_code('staff_mfa', '<code>', null) from the aal2 administrator session).
-- The administrator's own factor is reset only by SQL (break glass), as postgres in the SQL editor:
--   delete from auth.mfa_factors where user_id = '<id>'; delete from auth.sessions where user_id = '<id>';
--
-- SPLIT WITH THE OTHER FILES OF THE SAME AUDIT.
--   * 20261107193000_staff_powers.sql must be applied first (checked below): this file restates
--     worker_is_active(), is_active_worker(), worker_has_permission() and fin_my_rank() from the bodies
--     written there and keeps their account_in_good_standing() conjunct. It also narrows profiles_private
--     by permission tier (SMP-04, SF-07, the privacy half of STAFF-MFA-5) and revokes client writes on
--     user_roles (the user_roles half of STAFF-MFA-3); profiles_private reads only the predicates gated
--     here, so its token half is closed by this file without restating the view. staff_account(p_user),
--     "a staff account", has one definition shared by both files (restated here unchanged).
--     20261107193000 must not be re-applied after this file (it would put the role-only predicates back);
--     the query under VERIFY below shows it.
--   * 20261107191000 owns request_mfa_reset() / redeem_mfa_reset() (it reads the staff roles from the
--     tables, so its answer does not depend on is_admin()'s assurance level).
--   * 20261107195000 and anything later that restates ads_sso_issue(), platform_sso_issue(), is_admin()
--     or a staff predicate starts from the body written here and keeps staff_second_factor_ok().
--
-- WHAT KEEPS WORKING, UNCHANGED: the console (it renders only at aal2; session_bootstrap reads the
-- worker's own row through `id = auth.uid()` before that); the administrator on immitrip.com (aal2 after
-- the challenge; at aal1 the member view, nothing errors); members (never reach the test); the service
-- role, cron and the Worker's service calls (auth.uid() is null, so every predicate was already false);
-- HIMMIH Business and Ads for the administrator (handoff at aal2); the three workers (no factor, deadline
-- not set); worker_log_session at sign-in.
--
-- VERIFY after applying (each must return no row):
--   select p.oid::regprocedure from pg_proc p
--    where p.oid in ('public.is_admin()'::regprocedure, 'public.worker_has_permission(text)'::regprocedure,
--                    'public.worker_is_active()'::regprocedure, 'public.is_active_worker()'::regprocedure,
--                    'public.fin_my_rank()'::regprocedure, 'public.fin_can_manage()'::regprocedure,
--                    'public.fin_is_ceo()'::regprocedure, 'public.ads_is_staff()'::regprocedure,
--                    'public.ads_is_admin()'::regprocedure, 'public.business_is_staff()'::regprocedure,
--                    'public.business_is_admin()'::regprocedure)
--      and pg_get_functiondef(p.oid) !~ 'staff_second_factor_ok';
-- and, signed in to the console as the administrator: select public.staff_second_factor_status() ->> 'ok'; -- true
--
-- ROLLBACK. One statement restores every predicate's role-only answer without touching them, plus the
-- reset guard (leave it in only for as long as the cause is being fixed):
--   create or replace function public.staff_second_factor_ok() returns boolean
--     language sql stable security definer set search_path = pg_catalog, public as $$ select auth.uid() is not null $$;
--   drop trigger if exists mfa_reset_tokens_refuse_staff on public.mfa_reset_tokens;
-- To lift only the deadline, set enrol_by back to null (above). The policy rewrites keep their meaning and
-- need no rollback.

set local lock_timeout = '5s';

-- 0. Preconditions: the staff powers file is applied, and nothing changed since this file was written ---

do $pre$
declare
  v_fn record;
  v_def text;
begin
  if to_regprocedure('public.account_in_good_standing(uuid)') is null then
    raise exception 'staff second factor: apply 20261107193000_staff_powers.sql first (account_in_good_standing)';
  end if;

  -- Restated from 20261107193000: its body (good standing) or the one this file writes.
  for v_fn in
    select f.signature
      from (values ('public.worker_is_active()'), ('public.is_active_worker()'),
                   ('public.worker_has_permission(text)'), ('public.fin_my_rank()')) as f(signature)
  loop
    v_def := pg_get_functiondef(to_regprocedure(v_fn.signature));
    if v_def is null or v_def !~ 'account_in_good_standing' then
      raise exception '% is not the definition of 20261107193000 (no account_in_good_standing), refusing to replace it',
        v_fn.signature;
    end if;
  end loop;

  -- Restated from production: the definition this file was written against (md5 of pg_get_functiondef,
  -- 2026-11-07), or the one this file writes (so the file can be applied twice).
  for v_fn in
    select f.signature, f.accepted, md5(pg_get_functiondef(to_regprocedure(f.signature))) as found,
           pg_get_functiondef(to_regprocedure(f.signature)) as def
      from (values
        ('public.is_admin()',                           '26d34a3bbdd70ae0d9ab38aa17e5b9bf'),
        ('public.fin_can_manage()',                     '262b80b47251a77020bfc17e4cbe2989'),
        ('public.fin_is_ceo()',                         '27f83d87133729ee15dd843f8bd96ab7'),
        ('public.ads_is_staff()',                       'c66a77d426ca17f4d620d1aac62d2f1f'),
        ('public.ads_is_admin()',                       'c4bb31a65baad4710a6780a4d95b0481'),
        ('public.business_is_staff()',                  'c21f2bb5317ddbf0744a60d32ab6a424'),
        ('public.business_is_admin()',                  '72b1d103e146009a8fad27ac7887e890'),
        ('public.ads_sso_issue(text,text)',             '17e8b2904ffe5d0c6fa810164a3a7020'),
        ('public.platform_sso_issue(text,text,text)',   '71d658b371c608140fa0bd5d25a84187')
      ) as f(signature, accepted)
  loop
    if v_fn.found is null
       or not (v_fn.found = v_fn.accepted or v_fn.def ~ 'staff_second_factor_ok\(\)') then
      raise exception '% is not the definition 20261107194000 was written against (md5 %), refusing to replace it',
        v_fn.signature, v_fn.found;
    end if;
  end loop;
end
$pre$;

-- 1. The deadline row ---------------------------------------------------------------------------------

insert into public.platform_settings (key, bool_value, jsonb_value)
values ('staff_second_factor', false, jsonb_build_object('enrol_by', null))
on conflict (key) do nothing;

-- Clients read platform_settings for feature switches; the deadline is not one of them
-- (staff_second_factor_status() answers it to the account that asks).
do $settings$
declare
  v_qual text;
begin
  select qual into v_qual from pg_policies
   where schemaname = 'public' and tablename = 'platform_settings' and policyname = 'platform_settings_select';
  if v_qual = '(key <> ALL (ARRAY[''mentoring_provider_health''::text, ''panfilo_negotiation''::text]))' then
    alter policy platform_settings_select on public.platform_settings
      using (key <> all (array['mentoring_provider_health', 'panfilo_negotiation', 'staff_second_factor']));
  elsif v_qual is null or v_qual !~ 'staff_second_factor' then
    raise warning 'staff second factor: platform_settings_select changed since 2026-11-07 (%); add ''staff_second_factor'' to the keys it hides', v_qual;
  end if;
end
$settings$;

-- 2. The helpers --------------------------------------------------------------------------------------

-- Who counts as staff: an administrator, a holder of a financial, Ads or Business role, or an active
-- worker. The same name, parameter and body as in 20261107193000, so there is one definition (and this
-- restatement changes nothing once that file is applied). Never granted to clients.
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

-- The administrator role alone, as is_admin() used to answer. For the predicates and the handoff gate.
create or replace function public.is_admin_role()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.user_roles ur
     where ur.user_id = auth.uid() and ur.role = 'admin'
  );
$$;

-- The enrolment deadline: null = not set (no account without a factor is refused yet). A value that does
-- not read as a moment counts as a deadline that has passed.
create or replace function public.staff_second_factor_deadline()
returns timestamptz
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_raw text;
begin
  select ps.jsonb_value ->> 'enrol_by' into v_raw
    from public.platform_settings ps
   where ps.key = 'staff_second_factor';
  if v_raw is null then
    return null;
  end if;
  return v_raw::timestamptz;
exception when others then
  return '-infinity'::timestamptz;
end;
$$;

-- The session the token names, or null when the claim is absent or not a uuid (never an error).
create or replace function public.staff_token_session()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case when (auth.jwt() ->> 'session_id') ~ '^[0-9a-fA-F]{8}-([0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}$'
              then (auth.jwt() ->> 'session_id')::uuid end;
$$;

-- Grants carry the assurance of the HIMMIH session that issued them (filled by the issue functions).
alter table public.platform_sso_grants add column if not exists aal text;
alter table public.ads_sso_grants add column if not exists aal text;

-- The assurance a HIMMIH Business / HIMMIH Ads session inherited from its handoff, or null when this
-- session is not such a session. The minted session is recognised by three facts the database holds:
-- the token's session is an aal1 row of auth.sessions of the same user; its only authentication methods
-- (auth.mfa_amr_claims) are the e-mail OTP / magic link the Worker verifies server-side; and it was
-- created within 30 seconds after one of this user's grants was redeemed (used_at, set by
-- ads_sso_redeem / platform_sso_redeem; the Worker mints right after, each auth call bounded at 10 s).
create or replace function public.staff_handoff_assurance()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(g.aal, 'aal1')
    from auth.sessions s
    join lateral (
      select x.aal, x.used_at
        from (
          select pg.aal, pg.used_at from public.platform_sso_grants pg
           where pg.user_id = s.user_id and pg.used_at is not null
          union all
          select ag.aal, ag.used_at from public.ads_sso_grants ag
           where ag.user_id = s.user_id and ag.used_at is not null
        ) x
       where s.created_at between x.used_at - interval '2 seconds' and x.used_at + interval '30 seconds'
       order by x.used_at desc
       limit 1
    ) g on true
   where s.id = public.staff_token_session()
     and s.user_id = auth.uid()
     and s.aal::text = 'aal1'
     and (s.not_after is null or s.not_after > now())
     and exists (select 1 from auth.mfa_amr_claims a
                  where a.session_id = s.id and a.authentication_method in ('otp', 'magiclink'))
     and not exists (select 1 from auth.mfa_amr_claims a
                      where a.session_id = s.id and a.authentication_method not in ('otp', 'magiclink'));
$$;

-- The one rule (see the header). The account's factors first, then the token and its session, and only
-- then the handoff lookup (reached by factor holders on aal1: the administrator's Business and Ads
-- sessions).
create or replace function public.staff_second_factor_ok()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_deadline timestamptz;
begin
  if v_uid is null then
    return false;
  end if;
  if not exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified') then
    v_deadline := public.staff_second_factor_deadline();
    return v_deadline is null or v_deadline > now();
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then
    return exists (select 1 from auth.sessions s
                    where s.id = public.staff_token_session()
                      and s.user_id = v_uid
                      and s.aal::text = 'aal2'
                      and (s.not_after is null or s.not_after > now()));
  end if;
  return coalesce(public.staff_handoff_assurance() = 'aal2', false);
end;
$$;

-- For a new RPC that decides something for the staff without one of the predicates below.
create or replace function public.staff_assert_second_factor()
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.staff_second_factor_ok() then
    raise exception 'staff: second factor required' using errcode = '42501', hint = 'aal2';
  end if;
end;
$$;

-- What a signed-in account can ask about itself (a gate deciding to offer a step-up, the administrator
-- checking the rollout). The count of staff accounts without a factor is answered to an administrator only.
create or replace function public.staff_second_factor_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return jsonb_build_object('staff', false, 'ok', false);
  end if;
  return jsonb_build_object(
    'staff', public.staff_account(v_uid),
    'ok', public.staff_second_factor_ok(),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'has_factor', exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified'),
    'handoff', public.staff_handoff_assurance(),
    'enrol_by', public.staff_second_factor_deadline(),
    'staff_without_factor', case when public.is_admin() then (
      select count(*)
        from (select ur.user_id from public.user_roles ur
               where ur.role = 'admin' or ur.financial_role is not null
                  or ur.ads_role is not null or ur.business_role is not null
              union
              select w.id from public.workers w where w.is_active) s
       where not exists (select 1 from auth.mfa_factors f where f.user_id = s.user_id and f.status = 'verified')
    ) end
  );
end;
$$;

-- The internals are called by the predicates (SECURITY DEFINER, as their owner): no client needs them.
revoke all on function public.staff_account(uuid), public.is_admin_role(), public.staff_second_factor_deadline(),
  public.staff_token_session(), public.staff_handoff_assurance() from public, anon, authenticated;
grant execute on function public.is_admin_role() to service_role;
revoke all on function public.staff_second_factor_ok(), public.staff_assert_second_factor(),
  public.staff_second_factor_status() from public, anon;
grant execute on function public.staff_second_factor_ok(), public.staff_assert_second_factor() to authenticated, service_role;
grant execute on function public.staff_second_factor_status() to authenticated;

-- 3. The predicates: the role first, then the second factor --------------------------------------------
-- Each keeps the role test of its current body (production, or 20261107193000 where that file restated
-- it, with its good-standing conjunct), as a CASE so that a member never pays for the second-factor test,
-- and its grants (authenticated, service_role).

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case when public.is_admin_role() then public.staff_second_factor_ok() else false end;
$$;

create or replace function public.worker_has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when exists (
      select 1 from public.workers
      where id = auth.uid() and is_active
        and permissions @> to_jsonb(array[p_permission])
    ) and public.account_in_good_standing(auth.uid())
    then public.staff_second_factor_ok()
    else false end;
$$;

create or replace function public.worker_is_active()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when exists (select 1 from public.workers where id = auth.uid() and is_active)
     and public.account_in_good_standing(auth.uid())
    then public.staff_second_factor_ok()
    else false end;
$$;

create or replace function public.is_active_worker()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when exists (select 1 from public.workers w where w.id = auth.uid() and w.is_active)
     and public.account_in_good_standing(auth.uid())
    then public.staff_second_factor_ok()
    else false end;
$$;

create or replace function public.fin_my_rank()
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when r.rank = 0 then 0
    when public.staff_second_factor_ok() then r.rank
    else 0 end
  from (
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
      case when public.is_admin_role() then 1 else 0 end
    ) as rank
  ) r;
$$;

create or replace function public.fin_can_manage()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when coalesce((select public.fin_role_rank(ur.financial_role) >= 2
                   from public.user_roles ur where ur.user_id = auth.uid()), false)
    then public.staff_second_factor_ok()
    else false end;
$$;

create or replace function public.fin_is_ceo()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when coalesce((select ur.financial_role = 'ceo'
                   from public.user_roles ur where ur.user_id = auth.uid()), false)
    then public.staff_second_factor_ok()
    else false end;
$$;

create or replace function public.ads_is_staff()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when public.is_admin_role()
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.ads_role in ('reviewer', 'admin'))
    then public.staff_second_factor_ok()
    else false end;
$$;

create or replace function public.ads_is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when public.is_admin_role()
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.ads_role = 'admin')
    then public.staff_second_factor_ok()
    else false end;
$$;

create or replace function public.business_is_staff()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when public.is_admin_role()
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.business_role in ('reviewer', 'admin'))
    then public.staff_second_factor_ok()
    else false end;
$$;

create or replace function public.business_is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when public.is_admin_role()
      or exists (select 1 from public.user_roles ur
                 where ur.user_id = auth.uid() and ur.business_role = 'admin')
    then public.staff_second_factor_ok()
    else false end;
$$;

revoke all on function public.is_admin(), public.worker_has_permission(text), public.worker_is_active(),
  public.is_active_worker(), public.fin_my_rank(), public.fin_can_manage(), public.fin_is_ceo(),
  public.ads_is_staff(), public.ads_is_admin(), public.business_is_staff(), public.business_is_admin()
  from public, anon;
grant execute on function public.is_admin(), public.worker_has_permission(text), public.worker_is_active(),
  public.is_active_worker(), public.fin_my_rank(), public.fin_can_manage(), public.fin_is_ceo(),
  public.ads_is_staff(), public.ads_is_admin(), public.business_is_staff(), public.business_is_admin()
  to authenticated, service_role;

-- 4. The handoff to HIMMIH Ads and HIMMIH Business ------------------------------------------------------
-- Production bodies, with two changes each: the grant records this session's assurance, and an
-- administrator or a holder of this product's staff role is refused while they fail
-- staff_second_factor_ok() (a factor holder on aal1 was refused already; an account without a factor is
-- refused only after the deadline). A member's handoff, and a worker's who holds no role here, is unchanged.

create or replace function public.ads_sso_issue(p_code_hash text, p_challenge text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
begin
  if v_uid is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  if p_code_hash !~ '^[0-9a-f]{64}$' or p_challenge !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'ads: invalid handoff request' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p where p.id = v_uid and (coalesce(p.is_banned, false) or p.status in ('deactivated', 'banned'))) then
    raise exception 'ads: this account cannot use HIMMIH Ads' using errcode = '42501';
  end if;
  if exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified')
     and v_aal <> 'aal2' then
    raise exception 'ads: complete two-factor verification on HIMMIH first' using errcode = '42501';
  end if;
  -- The product session this grant opens carries this session's assurance: Ads staff must hold it here.
  if (public.is_admin_role()
      or exists (select 1 from public.user_roles ur where ur.user_id = v_uid and ur.ads_role is not null))
     and not public.staff_second_factor_ok() then
    raise exception 'ads: complete two-factor verification on HIMMIH first' using errcode = '42501', hint = 'aal2';
  end if;
  -- Backstop to the Worker's rate limit: a handful of handoffs per ten minutes is plenty.
  if (select count(*) from public.ads_sso_grants g
      where g.user_id = v_uid and g.created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'ads: too many sign-in attempts, try again shortly' using errcode = '54000';
  end if;

  insert into public.ads_sso_grants (code_hash, user_id, challenge, aal) values (p_code_hash, v_uid, p_challenge, v_aal);
  return jsonb_build_object('ok', true, 'expires_in', 60);
end;
$$;

create or replace function public.platform_sso_issue(p_audience text, p_code_hash text, p_challenge text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
begin
  if v_uid is null then
    raise exception 'business: authentication required' using errcode = '42501';
  end if;
  if p_audience is distinct from 'business' or p_code_hash !~ '^[0-9a-f]{64}$' or p_challenge !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'business: invalid handoff request' using errcode = '22023';
  end if;
  if public.business_account_blocked(v_uid) then
    raise exception 'business: this account cannot use HIMMIH Business' using errcode = '42501';
  end if;
  if not public.business_is_open() then
    raise exception 'business: HIMMIH Business is not open yet' using errcode = '42501';
  end if;
  if exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified')
     and v_aal <> 'aal2' then
    raise exception 'business: complete two-factor verification on HIMMIH first' using errcode = '42501';
  end if;
  -- The product session this grant opens carries this session's assurance: Business staff must hold it here.
  if (public.is_admin_role()
      or exists (select 1 from public.user_roles ur where ur.user_id = v_uid and ur.business_role is not null))
     and not public.staff_second_factor_ok() then
    raise exception 'business: complete two-factor verification on HIMMIH first' using errcode = '42501', hint = 'aal2';
  end if;
  if (select count(*) from public.platform_sso_grants g
      where g.user_id = v_uid and g.audience = p_audience and g.created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'business: too many sign-in attempts, try again shortly' using errcode = '54000';
  end if;

  insert into public.platform_sso_grants (code_hash, audience, user_id, challenge, aal)
  values (p_code_hash, p_audience, v_uid, p_challenge, v_aal);
  return jsonb_build_object('ok', true, 'expires_in', 60);
end;
$$;

revoke all on function public.ads_sso_issue(text, text), public.platform_sso_issue(text, text, text) from public, anon;
grant execute on function public.ads_sso_issue(text, text), public.platform_sso_issue(text, text, text) to authenticated, service_role;

-- 5. The staff second factor is reset by an administrator, never by e-mail ------------------------------

create or replace function public.mfa_reset_tokens_refuse_staff()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if public.staff_account(new.user_id) then
    raise exception 'Staff accounts have their second factor reset by an administrator'
      using errcode = '42501', hint = 'staff_contact_admin';
  end if;
  return new;
end;
$$;
revoke all on function public.mfa_reset_tokens_refuse_staff() from public, anon, authenticated, service_role;

drop trigger if exists mfa_reset_tokens_refuse_staff on public.mfa_reset_tokens;
create trigger mfa_reset_tokens_refuse_staff
  before insert on public.mfa_reset_tokens
  for each row execute function public.mfa_reset_tokens_refuse_staff();

-- A token a staff account already holds (production holds none) can no longer be redeemed.
update public.mfa_reset_tokens
   set used_at = now()
 where used_at is null and public.staff_account(user_id);

-- The administrator resets a colleague: aal2 (is_admin() implies it now), the security code of key
-- 'staff_mfa', never their own account, only a staff account. Factors and sessions go (refresh tokens and
-- amr claims follow by cascade), so no token of the colleague's keeps its assurance; the colleague enrols
-- again at the next sign-in and is told so.
create or replace function public.admin_reset_staff_mfa(p_user_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_refusal text;
  v_factors integer;
begin
  if not public.is_admin() then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_user_id is null or p_user_id = v_uid then
    return jsonb_build_object('ok', false, 'reason', 'self');
  end if;
  if not public.staff_account(p_user_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_staff');
  end if;
  v_refusal := public.platform_check_security_code('staff_mfa', p_code);
  if v_refusal is not null then
    return jsonb_build_object('ok', false, 'reason', v_refusal);
  end if;

  delete from auth.mfa_factors where user_id = p_user_id;
  get diagnostics v_factors = row_count;
  delete from auth.sessions where user_id = p_user_id;

  perform public.fin_audit('staff_mfa_reset', 'user', p_user_id, jsonb_build_object('factors_removed', v_factors));
  insert into public.notifications (user_id, type, title, content, status, dedupe_key)
  values (
    p_user_id, 'security_alert',
    'A sua verificação em dois passos foi reposta',
    'Um administrador repôs a verificação em dois passos da sua conta. Na próxima entrada volte a ativá-la com a sua app de autenticação.',
    'sent',
    'staff_mfa_reset:' || p_user_id::text || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
  )
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('ok', true, 'factors_removed', v_factors);
end;
$$;
revoke all on function public.admin_reset_staff_mfa(uuid, text) from public, anon;
grant execute on function public.admin_reset_staff_mfa(uuid, text) to authenticated;

-- The administrator sets, moves or lifts the enrolment deadline. A past date is refused while the caller
-- has no factor of their own (it would lock them out at once).
create or replace function public.admin_set_staff_second_factor_deadline(p_enrol_by timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_without integer;
begin
  if not public.is_admin() then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_enrol_by is not null and p_enrol_by <= now()
     and not exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified') then
    raise exception 'Enrol your own second factor before closing the enrolment window' using errcode = '55000';
  end if;

  insert into public.platform_settings (key, bool_value, jsonb_value, updated_at, updated_by)
  values ('staff_second_factor', false, jsonb_build_object('enrol_by', p_enrol_by), now(), v_uid)
  on conflict (key) do update
    set jsonb_value = excluded.jsonb_value, updated_at = now(), updated_by = excluded.updated_by;

  perform public.fin_audit('staff_second_factor_deadline_set', 'platform_setting', null,
                           jsonb_build_object('enrol_by', p_enrol_by));

  select count(*) into v_without
    from (select ur.user_id from public.user_roles ur
           where ur.role = 'admin' or ur.financial_role is not null
              or ur.ads_role is not null or ur.business_role is not null
          union
          select w.id from public.workers w where w.is_active) s
   where not exists (select 1 from auth.mfa_factors f where f.user_id = s.user_id and f.status = 'verified');

  return jsonb_build_object('ok', true, 'enrol_by', p_enrol_by, 'staff_without_factor', v_without);
end;
$$;
revoke all on function public.admin_set_staff_second_factor_deadline(timestamptz) from public, anon;
grant execute on function public.admin_set_staff_second_factor_deadline(timestamptz) to authenticated;

-- 6. The policies that read user_roles inline now read is_admin() ---------------------------------------
-- (Production drift: no migration defined these. Same commands, roles and meaning.)

do $policies$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles'
              and policyname = 'admins_can_manage_all_profiles') then
    alter policy admins_can_manage_all_profiles on public.profiles
      using (((select public.is_admin()) or (select auth.uid()) = id))
      with check (((select public.is_admin()) or (select auth.uid()) = id));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'journey_ai_instructions'
              and policyname = 'journey_ai_instructions_admin_select') then
    alter policy journey_ai_instructions_admin_select on public.journey_ai_instructions
      using ((select public.is_admin()));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'journey_ai_instructions'
              and policyname = 'journey_ai_instructions_admin_insert') then
    alter policy journey_ai_instructions_admin_insert on public.journey_ai_instructions
      with check ((select public.is_admin()));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'journey_ai_instructions'
              and policyname = 'journey_ai_instructions_admin_update') then
    alter policy journey_ai_instructions_admin_update on public.journey_ai_instructions
      using ((select public.is_admin())) with check ((select public.is_admin()));
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'journey_ai_instructions'
              and policyname = 'journey_ai_instructions_admin_delete') then
    alter policy journey_ai_instructions_admin_delete on public.journey_ai_instructions
      using ((select public.is_admin()));
  end if;
end
$policies$;

-- 7. Self-check: the migration aborts unless every gap is closed --------------------------------------

do $check$
declare
  v_fn text;
  v_list text;
begin
  -- The rule and its helpers exist, are STABLE SECURITY DEFINER with a pinned search_path.
  if to_regprocedure('public.staff_second_factor_ok()') is null
     or to_regprocedure('public.staff_handoff_assurance()') is null
     or to_regprocedure('public.staff_second_factor_deadline()') is null
     or to_regprocedure('public.staff_token_session()') is null
     or to_regprocedure('public.staff_account(uuid)') is null
     or to_regprocedure('public.is_admin_role()') is null
     or to_regprocedure('public.admin_reset_staff_mfa(uuid,text)') is null
     or to_regprocedure('public.admin_set_staff_second_factor_deadline(timestamptz)') is null then
    raise exception 'staff second factor: a helper is missing';
  end if;
  if exists (select 1 from pg_proc p
              where p.oid in ('public.staff_second_factor_ok()'::regprocedure, 'public.staff_handoff_assurance()'::regprocedure,
                              'public.staff_second_factor_deadline()'::regprocedure, 'public.staff_token_session()'::regprocedure,
                              'public.staff_account(uuid)'::regprocedure, 'public.is_admin_role()'::regprocedure)
                and (p.provolatile <> 's' or not p.prosecdef
                     or not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%'))) then
    raise exception 'staff second factor: a helper is not STABLE SECURITY DEFINER with a pinned search_path';
  end if;
  if not exists (select 1 from public.platform_settings where key = 'staff_second_factor') then
    raise exception 'staff second factor: the deadline row is missing';
  end if;

  -- Every staff predicate and the handoff read the rule; the good-standing conjunct of 20261107193000 stays.
  foreach v_fn in array array['public.is_admin()', 'public.worker_has_permission(text)', 'public.worker_is_active()',
                              'public.is_active_worker()', 'public.fin_my_rank()', 'public.fin_can_manage()',
                              'public.fin_is_ceo()', 'public.ads_is_staff()', 'public.ads_is_admin()',
                              'public.business_is_staff()', 'public.business_is_admin()',
                              'public.ads_sso_issue(text,text)', 'public.platform_sso_issue(text,text,text)'] loop
    if pg_get_functiondef(v_fn::regprocedure) !~ 'staff_second_factor_ok\(\)' then
      raise exception 'staff second factor: % does not read staff_second_factor_ok()', v_fn;
    end if;
  end loop;
  foreach v_fn in array array['public.worker_has_permission(text)', 'public.worker_is_active()',
                              'public.is_active_worker()', 'public.fin_my_rank()'] loop
    if pg_get_functiondef(v_fn::regprocedure) !~ 'account_in_good_standing\(' then
      raise exception 'staff second factor: % lost the good-standing conjunct of 20261107193000', v_fn;
    end if;
  end loop;
  if pg_get_functiondef('public.is_admin()'::regprocedure) !~ 'is_admin_role\(\)' then
    raise exception 'staff second factor: is_admin() does not test the role first';
  end if;

  -- No SECURITY DEFINER function a client can execute authorises the caller from user_roles / workers
  -- without the rule. worker_log_session() records a sign-in and grants nothing; request_mfa_reset()
  -- reads the caller's roles only to refuse a staff account.
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) into v_list
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef
     and has_function_privilege('authenticated', p.oid, 'execute')
     and pg_get_functiondef(p.oid) ~* '(from|join)\s+(public\.)?(user_roles|workers)\M[^;]*?\m(user_id|id)\s*=\s*\(?\s*(select\s+)?(auth\.uid\(\)|v_uid\M)'
     and pg_get_functiondef(p.oid) !~ 'staff_second_factor_ok\(\)'
     and p.proname not in ('worker_log_session', 'request_mfa_reset');
  if v_list is not null then
    raise exception 'staff second factor: these functions authorise the caller without the second factor: %', v_list;
  end if;

  -- No policy reads user_roles or workers inline any more.
  select string_agg(schemaname || '.' || tablename || '.' || policyname, ', ') into v_list
    from pg_policies
   where (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~* '\m(user_roles|workers)\M';
  if v_list is not null then
    raise exception 'staff second factor: these policies read user_roles or workers inline instead of a predicate: %', v_list;
  end if;

  -- Grants: the rule, the status and the predicates for clients; the internals for nobody.
  if has_function_privilege('authenticated', 'public.is_admin_role()', 'execute')
     or has_function_privilege('authenticated', 'public.staff_account(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.staff_handoff_assurance()', 'execute')
     or has_function_privilege('authenticated', 'public.staff_second_factor_deadline()', 'execute')
     or has_function_privilege('authenticated', 'public.staff_token_session()', 'execute')
     or has_function_privilege('authenticated', 'public.mfa_reset_tokens_refuse_staff()', 'execute')
     or has_function_privilege('anon', 'public.staff_second_factor_ok()', 'execute')
     or has_function_privilege('anon', 'public.staff_second_factor_status()', 'execute')
     or has_function_privilege('anon', 'public.admin_reset_staff_mfa(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.admin_set_staff_second_factor_deadline(timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.is_admin()', 'execute') then
    raise exception 'staff second factor: an internal helper or a staff function is executable by the wrong role';
  end if;
  if not has_function_privilege('authenticated', 'public.staff_second_factor_ok()', 'execute')
     or not has_function_privilege('authenticated', 'public.staff_second_factor_status()', 'execute')
     or not has_function_privilege('authenticated', 'public.is_admin()', 'execute')
     or not has_function_privilege('authenticated', 'public.worker_has_permission(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.fin_my_rank()', 'execute')
     or not has_function_privilege('authenticated', 'public.business_is_staff()', 'execute')
     or not has_function_privilege('authenticated', 'public.ads_is_staff()', 'execute')
     or not has_function_privilege('service_role', 'public.is_admin()', 'execute')
     or not has_function_privilege('authenticated', 'public.admin_reset_staff_mfa(uuid,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.ads_sso_issue(text,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.platform_sso_issue(text,text,text)', 'execute') then
    raise exception 'staff second factor: a client-facing function lost its grant';
  end if;

  -- The handoff records the assurance; the reset guard is in place; the deadline is not readable by clients.
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'platform_sso_grants' and column_name = 'aal')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ads_sso_grants' and column_name = 'aal') then
    raise exception 'staff second factor: the grants do not record the assurance';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.mfa_reset_tokens'::regclass
                  and t.tgname = 'mfa_reset_tokens_refuse_staff' and not t.tgisinternal and t.tgenabled <> 'D') then
    raise exception 'staff second factor: the reset guard is missing';
  end if;
  if exists (select 1 from public.mfa_reset_tokens where used_at is null and public.staff_account(user_id)) then
    raise exception 'staff second factor: a staff account still holds a live reset token';
  end if;

  -- profiles_private (20261107193000) is gated only by predicates that read the rule.
  if to_regclass('public.profiles_private') is not null
     and pg_get_viewdef('public.profiles_private'::regclass) ~* '\m(user_roles|workers)\M' then
    raise exception 'staff second factor: profiles_private reads user_roles or workers without a predicate';
  end if;

  -- Without a token the rule and the predicates answer false (the service role, cron, the SQL editor).
  if public.staff_second_factor_ok() or public.is_admin() or public.worker_has_permission('users')
     or public.worker_is_active() or public.fin_my_rank() <> 0 or public.fin_can_manage()
     or public.ads_is_staff() or public.business_is_staff() then
    raise exception 'staff second factor: a predicate answers true without a token';
  end if;
end
$check$;
