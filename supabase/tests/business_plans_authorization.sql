-- HIMMIH Business plans (20261106160000_himmih_business_plans.sql): the switch, the free month,
-- member places, open jobs, Talents, bank transfer, card (Stripe service functions), reversals,
-- staff administration and the daily task.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_business_db_tests.sh).

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern; end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
/** A DRAFT job of the organization, written as its owner would. */
create function pg_temp.draft_job(p_org uuid, p_title text) returns uuid language sql as $$
  select (public.business_talent_save_job(p_org, null, p_title, repeat('Build things that matter. ', 4), 'FULL_TIME', 'HYBRID', 'PT') ->> 'id')::uuid;
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- A: owner of OA (verified).  H: its HIRING_MANAGER.  B: its BILLING_MANAGER.  M: a plain member.
-- U: owner of OU (never verified).  Y: owner of OY (verified, another tenant).
-- S: HIMMIH Business reviewer.  X: HIMMIH Business administrator.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'H', 'B', 'M', 'U', 'Y', 'S', 'X', 'P1', 'P2', 'P3'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@plans-test.invalid');
    perform set_config('test.' || n || '_email', lower(n) || '-' || left(v::text, 8) || '@plans-test.invalid', false);
    insert into public.profiles (id, full_name, username) values (v, 'User ' || n, 'plans_' || lower(n) || left(v::text, 6));
  end loop;
  insert into public.user_roles (user_id, business_role) values (pg_temp.id('S'), 'reviewer'), (pg_temp.id('X'), 'admin')
  on conflict (user_id) do update set business_role = excluded.business_role;
  update public.business_settings set value = 'true' where key in ('business.enabled', 'business.talent.enabled');
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Travel', 'A Travel Lda', 'TRAVEL_AGENCY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('U'); set local role authenticated;
select set_config('test.OU', (public.business_create_organization('U Imigra', 'U Imigra Lda', 'IMMIGRATION_AGENCY', 'PT', '501964843') ->> 'id'), false);
reset role;
select pg_temp.act('Y'); set local role authenticated;
select set_config('test.OY', (public.business_create_organization('Y School', 'Y School Lda', 'SCHOOL', 'BR', '11222333000181') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('H'), 'HIRING_MANAGER'), (pg_temp.id('OA'), pg_temp.id('B'), 'BILLING_MANAGER'),
  (pg_temp.id('OA'), pg_temp.id('M'), 'MEMBER');
update public.organizations set verification_status = 'VERIFIED' where id in (pg_temp.id('OA'), pg_temp.id('OY'));

-- ── 1. Off: the switches, the permission, nothing gated ────────────────────────────────
select pg_temp.check((select value = 'false'::jsonb from public.business_settings where key = 'business.plans.enabled'), 'plans start OFF');
select pg_temp.check((select value = 'false'::jsonb from public.business_settings where key = 'business.plans.cardPayments.enabled'), 'card payments start OFF');
select pg_temp.check((select string_agg(code || ':' || price_cents || ':' || duration_months, ',' order by sort_order) from public.business_plans)
                     = 'passaport:2900:1,trip:14900:6,visa:24900:12', 'Passaport $29/1 month, Trip $149/6 months, VISA $249/12 months');
select pg_temp.check((select bool_and(currency = 'USD') from public.business_plans), 'every plan in US dollars');
select pg_temp.check(public.business_role_allows('OWNER', 'billing.manage') and public.business_role_allows('ADMIN', 'billing.manage')
                     and public.business_role_allows('BILLING_MANAGER', 'billing.manage'), 'owners, administrators and billing managers pay');
select pg_temp.check(not public.business_role_allows('HIRING_MANAGER', 'billing.manage') and not public.business_role_allows('MEMBER', 'billing.manage')
                     and not public.business_role_allows('ANALYST', 'billing.manage'), 'nobody else pays');
select pg_temp.check(public.business_role_allows('HIRING_MANAGER', 'relocation.manage') and public.business_role_allows('SALES_MANAGER', 'market.manage')
                     and not public.business_role_allows('ADMIN', 'taxid.manage'), 'the older permissions are untouched');
select pg_temp.check(not exists (select 1 from public.organization_plans), 'verifying while plans are off starts no free month');

select pg_temp.act('U'); set local role authenticated;
select pg_temp.check(public.business_plan_status(pg_temp.id('OU')) ->> 'enabled' = 'false', 'status says plans are off');
select pg_temp.check((public.business_invite_member(pg_temp.id('OU'), 'nobody@plans-test.invalid', 'MEMBER') ->> 'ok')::boolean, 'off: an organization without a plan still invites');
reset role;
select pg_temp.act('A'); set local role authenticated;
select set_config('test.J1', pg_temp.draft_job(pg_temp.id('OA'), 'Tour guide')::text, false);
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J1'), 'OPEN');
select pg_temp.check(jsonb_typeof(public.business_talent_search(pg_temp.id('OA'))) = 'array', 'off: Talents work without a plan');
select pg_temp.expect_error(format($q$select public.business_plan_request_transfer(%L, 'visa')$q$, pg_temp.id('OA')), 'plans are not open yet');
reset role;

-- The browser gateway's functions only: nothing internal is reachable by a member.
set local role authenticated;
select pg_temp.expect_error($q$select public.business_plan_grant_trial(gen_random_uuid())$q$, 'permission denied');
select pg_temp.expect_error($q$select public.business_plans_daily()$q$, 'permission denied');
select pg_temp.expect_error($q$select public.business_plan_complete_checkout(gen_random_uuid(), 'cs_test_aaaaaaaa', 2900, 'usd', null)$q$, 'permission denied');
select pg_temp.expect_error($q$select public.business_plan_record_reversal('pi_aaaaaaaaaa', 2900, 'refund', 'ch_1')$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.organization_plans$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.business_plan_payments$q$, 'permission denied');
reset role;

-- ── 2. On: the free month for every verified organization, once ───────────────────────
update public.business_settings set value = 'true' where key = 'business.plans.enabled';
select pg_temp.check((select launched_at is not null from public.business_plan_settings), 'launch time recorded');
select pg_temp.check((select count(*) from public.organization_plans) = 2, 'OA and OY (verified) got the month; OU (unverified) did not');
select pg_temp.check((select trial_ends_at between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour'
                        from public.organization_plans where organization_id = pg_temp.id('OA')), 'thirty days');
select pg_temp.check((select count(*) from public.notifications where type = 'business_plan' and dedupe_key like 'business_plan_trial:' || pg_temp.id('OA') || '%') = 2,
                     'owner and billing manager of OA told (not the hiring manager or the plain member)');
select pg_temp.check(exists (select 1 from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action = 'plan.trial_started'), 'audited');
update public.business_settings set value = 'false' where key = 'business.plans.enabled';
update public.business_settings set value = 'true' where key = 'business.plans.enabled';
select pg_temp.check((select count(*) from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action = 'plan.trial_started') = 1, 'switching again gives no second month');

select pg_temp.act('H'); set local role authenticated;
select pg_temp.check(public.business_plan_status(pg_temp.id('OA')) ->> 'status' = 'trial', 'every member sees the free month');
select pg_temp.check((public.business_plan_status(pg_temp.id('OA')) -> 'limits' ->> 'members')::integer = 10, 'with the Passaport places');
select pg_temp.check(public.business_plan_overview(pg_temp.id('OA')) -> 'pending_request' = 'null'::jsonb
                     and jsonb_array_length(public.business_plan_overview(pg_temp.id('OA')) -> 'payments') = 0
                     and (public.business_plan_overview(pg_temp.id('OA')) ->> 'can_buy')::boolean = false, 'no billing details for the hiring manager');
reset role;
select pg_temp.act('Y'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_plan_status(%L)$q$, pg_temp.id('OA')), 'not found');
select pg_temp.expect_error(format($q$select public.business_plan_overview(%L)$q$, pg_temp.id('OA')), 'not found');
reset role;

-- An organization verified while plans are on gets its month then; a second verification does not.
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OU');
select pg_temp.check((select trial_started_at is not null from public.organization_plans where organization_id = pg_temp.id('OU')), 'verified → free month');
update public.organization_plans set trial_ends_at = now() - interval '1 minute' where organization_id = pg_temp.id('OU');
update public.organizations set verification_status = 'PENDING' where id = pg_temp.id('OU');
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OU');
select pg_temp.check((select trial_ends_at < now() from public.organization_plans where organization_id = pg_temp.id('OU')), 'verified again → still one month only');

-- ── 3. Member places ───────────────────────────────────────────────────────────────────
update public.business_plans set max_members = 5 where code = 'passaport';
select pg_temp.act('A'); set local role authenticated;
-- 4 members + 1 pending invitation = 5 places.
select public.business_invite_member(pg_temp.id('OA'), current_setting('test.P1_email'), 'MEMBER');
select pg_temp.expect_error(format($q$select public.business_invite_member(%L, %L, 'MEMBER')$q$, pg_temp.id('OA'),
  current_setting('test.P2_email')), 'no free member places');
-- The same answer for an address nobody has: the check runs before the account is looked up.
select pg_temp.expect_error(format($q$select public.business_invite_member(%L, 'nobody-at-all@plans-test.invalid', 'MEMBER')$q$, pg_temp.id('OA')), 'no free member places');
select pg_temp.check((public.business_plan_overview(pg_temp.id('OA')) -> 'usage' ->> 'members')::integer = 4
                     and (public.business_plan_overview(pg_temp.id('OA')) -> 'usage' ->> 'pending_invitations')::integer = 1, 'places in use');
reset role;
-- Revoking the pending invitation frees its place.
update public.organization_invitations set status = 'revoked' where organization_id = pg_temp.id('OA') and status = 'pending';
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.business_invite_member(pg_temp.id('OA'), current_setting('test.P2_email'), 'MEMBER') ->> 'ok')::boolean, 'a freed place can be used');
reset role;
-- An organization whose month ended invites nobody — whatever the address.
select pg_temp.act('U'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_invite_member(%L, 'someone@plans-test.invalid', 'MEMBER')$q$, pg_temp.id('OU')), 'needs an active HIMMIH Business plan');
reset role;

-- ── 4. Open jobs and Talents ───────────────────────────────────────────────────────────
update public.business_plans set max_open_jobs = 2 where code = 'passaport';
select pg_temp.act('A'); set local role authenticated;
select set_config('test.J2', pg_temp.draft_job(pg_temp.id('OA'), 'Visa consultant')::text, false);
select set_config('test.J3', pg_temp.draft_job(pg_temp.id('OA'), 'Driver')::text, false);
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J2'), 'OPEN');
select pg_temp.expect_error(format($q$select public.business_talent_set_job_status(%L, %L, 'OPEN')$q$, pg_temp.id('OA'), pg_temp.id('J3')), 'no free places for open jobs');
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J2'), 'PAUSED');
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J3'), 'OPEN');
select pg_temp.check((select count(*) from public.talent_jobs where organization_id = pg_temp.id('OA') and status = 'OPEN') = 2, 'two open: J1 and J3');
select pg_temp.check(jsonb_typeof(public.business_talent_search(pg_temp.id('OA'))) = 'array', 'Talents in the free month');
reset role;
-- A job cannot be written straight in as OPEN either.
select pg_temp.expect_error(format($q$insert into public.talent_jobs (organization_id, title, description, employment_type, workplace, country_code, status)
  values (%L, 'Chef', repeat('Cook good food daily. ', 3), 'FULL_TIME', 'ONSITE', 'PT', 'OPEN')$q$, pg_temp.id('OU')), 'needs an active HIMMIH Business plan');
update public.business_plans set includes_talents = false where code = 'passaport';
select pg_temp.act('H'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_talent_search(%L)$q$, pg_temp.id('OA')), 'your plan does not include this');
reset role;
update public.business_plans set includes_talents = true where code = 'passaport';

-- ── 5. The month ends: nothing is deleted; publishing, inviting and Talents stop; jobs pause ──
update public.organization_plans set trial_ends_at = now() - interval '1 minute' where organization_id = pg_temp.id('OA');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(public.business_plan_status(pg_temp.id('OA')) ->> 'status' = 'none', 'no plan running');
select pg_temp.expect_error(format($q$select public.business_talent_search(%L)$q$, pg_temp.id('OA')), 'needs an active HIMMIH Business plan');
select pg_temp.expect_error(format($q$select public.business_talent_set_job_status(%L, %L, 'OPEN')$q$, pg_temp.id('OA'), pg_temp.id('J2')), 'needs an active HIMMIH Business plan');
select pg_temp.check(jsonb_typeof(public.business_talent_list_jobs(pg_temp.id('OA'))) is not null, 'jobs and their applications stay readable');
reset role;
select public.business_plans_daily();
select pg_temp.check((select count(*) from public.talent_jobs where organization_id = pg_temp.id('OA') and status = 'OPEN') = 0
                     and (select count(*) from public.talent_jobs where organization_id = pg_temp.id('OA') and status = 'PAUSED') = 3, 'open jobs paused, none closed');
select pg_temp.check(exists (select 1 from public.notifications where user_id = pg_temp.id('A') and title = 'Empregos pausados: o plano terminou'), 'owner told');
select pg_temp.check(exists (select 1 from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action = 'plan.jobs_paused'), 'audited');
select public.business_plans_daily();
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('A') and title = 'Empregos pausados: o plano terminou') = 1, 'told once');
select pg_temp.check((select count(*) from public.organization_members where organization_id = pg_temp.id('OA')) = 4, 'members stay');

-- ── 6. Bank transfer ───────────────────────────────────────────────────────────────────
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_plan_request_transfer(%L, 'visa')$q$, pg_temp.id('OA')), 'does not allow');
reset role;
update public.organizations set verification_status = 'PENDING' where id = pg_temp.id('OY');
select pg_temp.act('Y'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_plan_request_transfer(%L, 'visa')$q$, pg_temp.id('OY')), 'verify your organization before choosing a plan');
reset role;
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OY');
-- What HIMMIH TRIP recorded on B's device just before the request (20261106170400; the Worker records it as service_role).
set local role service_role;
select set_config('test.EVB', (public.transfer_evidence_record(pg_temp.id('B'), 'HB', 'private/transfer-evidence/' || pg_temp.id('B') || '/' || gen_random_uuid() || '.jpg',
  now(), 38.72226, -9.13934, 8, now(), 'PT', 'Mozilla/5.0') ->> 'id'), false);
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_plan_request_transfer(%L, 'gold')$q$, pg_temp.id('OA')), 'this plan is not available');
select set_config('test.R1', public.business_plan_request_transfer(pg_temp.id('OA'), 'visa') ->> 'id', false);
select pg_temp.expect_error(format($q$select public.business_plan_request_transfer(%L, 'trip')$q$, pg_temp.id('OA')), 'already waiting');
select pg_temp.check(public.business_plan_overview(pg_temp.id('OA')) -> 'pending_request' ->> 'reference' like 'HB-%', 'the billing manager sees the reference');
reset role;
select pg_temp.check((select reference = 'HB-' || substr(reference, 4, 6) || '-USER-B-' || to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MISS') || 'N387223W0091393'
                        and amount_cents = 24900 and currency = 'USD' and status = 'pending'
                        from public.business_plan_requests where id = pg_temp.id('R1')),
  'reference (with the requester''s name, 20261106170000, and the moment and the place, 20261106170400), price and currency fixed at the request');
-- The reference was claimed in the platform-wide registry (20261106160400), so no other product hands it out.
select pg_temp.check((select r.source = 'business_plan_requests' from public.payment_references r
                        join public.business_plan_requests q on q.reference = r.reference where q.id = pg_temp.id('R1')),
  'the plan reference is in the platform-wide registry');
-- The evidence it stamped: Business staff see it and the selfie (recorded in the platform's staff audit log, never the
-- organization's); the organization's own people never do.
select set_config('test.HB1', (select reference from public.business_plan_requests where id = pg_temp.id('R1')), false);
select pg_temp.check((select used_at is not null and reference = current_setting('test.HB1') and source = 'business_plan_requests'
  from public.transfer_evidence where id = pg_temp.id('EVB')), 'the evidence is used by that reference');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_admin_transfer_evidence(array[%L])$q$, current_setting('test.HB1')), 'not found');
select pg_temp.expect_error(format($q$select public.transfer_evidence_photo_key(%L)$q$, pg_temp.id('EVB')), 'Não autorizado');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((select (x ->> 'latitude')::numeric = 38.7223 and (x ->> 'longitude')::numeric = -9.1393 and (x ->> 'has_photo')::boolean
  from jsonb_array_elements(public.business_admin_transfer_evidence(array[current_setting('test.HB1')])) x), 'the reviewer sees where, and that there is a selfie');
select pg_temp.check(public.transfer_evidence_photo_key(pg_temp.id('EVB')) like 'private/transfer-evidence/%', 'and may open it');
select pg_temp.check((select not (x ->> 'can_delete')::boolean
  from jsonb_array_elements(public.business_admin_transfer_evidence(array[current_setting('test.HB1')])) x), 'a reviewer is not offered the deletion');
select pg_temp.expect_error(format($q$select public.transfer_evidence_delete_photo(%L)$q$, pg_temp.id('EVB')), 'Não autorizado');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((select (x ->> 'can_delete')::boolean
  from jsonb_array_elements(public.business_admin_transfer_evidence(array[current_setting('test.HB1')])) x), 'a Business admin is');
reset role;
select pg_temp.check(not exists (select 1 from public.organization_audit_logs where target_type = 'transfer_evidence'),
  'nothing of it in the organization''s own audit log, which its owners and admins read (the staff audit log is fin_audit''s)');
-- A price change afterwards does not change what this request costs.
update public.business_plans set price_cents = 29900 where code = 'visa';
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_admin_plans() -> 'requests') = 1, 'the reviewer sees the queue');
select pg_temp.expect_error(format($q$select public.business_admin_review_plan_request(%L, true)$q$, pg_temp.id('R1')), 'not found');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_admin_plans()$q$, 'not found');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_admin_review_plan_request(%L, false)$q$, pg_temp.id('R1')), 'say why');
select public.business_admin_review_plan_request(pg_temp.id('R1'), true, 'Transfer received');
select pg_temp.expect_error(format($q$select public.business_admin_review_plan_request(%L, true)$q$, pg_temp.id('R1')), 'not found');
reset role;
select pg_temp.check((select status = 'approved' from public.business_plan_requests where id = pg_temp.id('R1')), 'approved');
-- Retention: the selfie goes 90 days after the request was resolved, not before.
set local role service_role;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.transfer_evidence_purge_due(50)) x where (x ->> 'id')::uuid = pg_temp.id('EVB')),
  'the selfie of a request resolved today stays');
reset role;
update public.transfer_evidence set used_at = now() - interval '100 days' where id = pg_temp.id('EVB');
update public.business_plan_requests set reviewed_at = now() - interval '89 days' where id = pg_temp.id('R1');
set local role service_role;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.transfer_evidence_purge_due(50)) x where (x ->> 'id')::uuid = pg_temp.id('EVB')),
  '89 days after, it still stays');
reset role;
update public.business_plan_requests set reviewed_at = now() - interval '91 days' where id = pg_temp.id('R1');
set local role service_role;
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.transfer_evidence_purge_due(50)) x where (x ->> 'id')::uuid = pg_temp.id('EVB')),
  '90 days after the request was resolved, the selfie is handed to the retention job');
reset role;
select pg_temp.check((select photo_delete_reason = 'retention' and photo_deleted_by is null and photo_deleted_at is not null and latitude = 38.7223
  from public.transfer_evidence where id = pg_temp.id('EVB')), 'marked deleted by retention; the location stays');
update public.business_plan_requests set reviewed_at = now() where id = pg_temp.id('R1');
select pg_temp.check((select amount_cents = 24900 and source = 'transfer' and plan_code = 'visa' and duration_months = 12
                        and period_start between now() - interval '1 minute' and now() + interval '1 minute'
                        from public.business_plan_payments where request_id = pg_temp.id('R1')), 'a year of VISA at the requested price, from today');
select pg_temp.check((select paid_until between now() + interval '12 months' - interval '1 minute' and now() + interval '12 months' + interval '1 minute'
                        from public.organization_plans where organization_id = pg_temp.id('OA')), 'paid until a year from now');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(public.business_plan_status(pg_temp.id('OA')) ->> 'status' = 'active' and public.business_plan_status(pg_temp.id('OA')) ->> 'plan_name' = 'VISA', 'VISA running');
select public.business_talent_set_job_status(pg_temp.id('OA'), pg_temp.id('J2'), 'OPEN');
select pg_temp.check(jsonb_typeof(public.business_talent_search(pg_temp.id('OA'))) = 'array', 'Talents again');
reset role;
-- Paying again while a plan runs adds the time after it.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.R2', public.business_plan_request_transfer(pg_temp.id('OA'), 'trip') ->> 'id', false);
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.business_admin_review_plan_request(pg_temp.id('R2'), true);
reset role;
select pg_temp.check((select p2.period_start = p1.period_end from public.business_plan_payments p1, public.business_plan_payments p2
                      where p1.request_id = pg_temp.id('R1') and p2.request_id = pg_temp.id('R2')), 'Trip starts when VISA ends');
select pg_temp.check((select plan_code = 'trip' and paid_until > now() + interval '17 months' from public.organization_plans where organization_id = pg_temp.id('OA')), '18 months in all');
-- Refused, with the reason told to the organization; cancelled by the organization.
select pg_temp.act('Y'); set local role authenticated;
select set_config('test.R3', public.business_plan_request_transfer(pg_temp.id('OY'), 'passaport') ->> 'id', false);
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.business_admin_review_plan_request(pg_temp.id('R3'), false, 'No transfer arrived with this reference');
reset role;
select pg_temp.check(exists (select 1 from public.notifications where user_id = pg_temp.id('Y') and content like '%No transfer arrived%'), 'reason told');
select pg_temp.act('Y'); set local role authenticated;
select pg_temp.check(public.business_plan_overview(pg_temp.id('OY')) -> 'last_request' ->> 'status' = 'rejected', 'the refusal shows on the plan page');
select set_config('test.R4', public.business_plan_request_transfer(pg_temp.id('OY'), 'passaport') ->> 'id', false);
select public.business_plan_cancel_request(pg_temp.id('OY'), pg_temp.id('R4'));
select pg_temp.expect_error(format($q$select public.business_plan_cancel_request(%L, %L)$q$, pg_temp.id('OY'), pg_temp.id('R4')), 'not found');
reset role;

-- ── 7. Card: the switch, the amount the database fixed, idempotency, reversals ─────────
select pg_temp.act('Y'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_plan_begin_checkout(%L, 'trip')$q$, pg_temp.id('OY')), 'card payments are not open yet');
reset role;
update public.business_settings set value = 'true' where key = 'business.plans.cardPayments.enabled';
select pg_temp.act('Y'); set local role authenticated;
select set_config('test.C1', public.business_plan_begin_checkout(pg_temp.id('OY'), 'trip') ->> 'checkout_id', false);
select set_config('test.C2', public.business_plan_begin_checkout(pg_temp.id('OY'), 'trip') ->> 'checkout_id', false);
reset role;
select pg_temp.check((select amount_cents = 14900 and status = 'pending' from public.business_plan_checkouts where id = pg_temp.id('C1')), 'Trip at $149');
set local role service_role;
select pg_temp.check((public.business_plan_attach_checkout(pg_temp.id('C1'), 'cs_test_c1aaaaaaaa') ->> 'ok')::boolean, 'session attached');
select pg_temp.check(not (public.business_plan_attach_checkout(pg_temp.id('C1'), 'cs_test_otherxxxxx') ->> 'ok')::boolean, 'never re-attached');
select pg_temp.check(public.business_plan_complete_checkout(pg_temp.id('C1'), 'cs_test_wrongsession', 14900, 'usd', 'pi_c1aaaaaaaaaa') ->> 'reason' = 'session_mismatch', 'another session is refused');
select pg_temp.check(public.business_plan_complete_checkout(pg_temp.id('C1'), 'cs_test_c1aaaaaaaa', 100, 'usd', 'pi_c1aaaaaaaaaa') ->> 'reason' = 'amount_mismatch', 'another amount is refused');
select public.business_plan_attach_checkout(pg_temp.id('C2'), 'cs_test_c2aaaaaaaa');
select pg_temp.check((public.business_plan_complete_checkout(pg_temp.id('C2'), 'cs_test_c2aaaaaaaa', 14900, 'usd', 'pi_c2aaaaaaaaaa') ->> 'ok')::boolean, 'paid');
select pg_temp.check(public.business_plan_complete_checkout(pg_temp.id('C2'), 'cs_test_c2aaaaaaaa', 14900, 'usd', 'pi_c2aaaaaaaaaa') ->> 'already' = 'true', 'a redelivery adds nothing');
reset role;
select pg_temp.check((select status from public.business_plan_checkouts where id = pg_temp.id('C1')) = 'mismatch', 'the wrong amount left for review');
select pg_temp.check((select count(*) from public.business_plan_payments where organization_id = pg_temp.id('OY') and source = 'card') = 1, 'one card payment');
select pg_temp.check((select plan_code = 'trip' and paid_until > now() + interval '5 months' from public.organization_plans where organization_id = pg_temp.id('OY')), 'Trip running');
set local role service_role;
select pg_temp.check(public.business_plan_record_reversal('pi_unknownaaaaaa', 14900, 'refund', 'ch_1') ->> 'reason' = 'unknown_payment', 'not ours');
select pg_temp.check(public.business_plan_record_reversal('pi_c2aaaaaaaaaa', 2000, 'refund', 'ch_2') ->> 'partial' = 'true', 'a partial refund is only recorded');
reset role;
select pg_temp.check((select paid_until > now() + interval '5 months' from public.organization_plans where organization_id = pg_temp.id('OY')), 'time kept after a partial refund');
set local role service_role;
select pg_temp.check((public.business_plan_record_reversal('pi_c2aaaaaaaaaa', 14900, 'refund', 'ch_2') ->> 'ok')::boolean, 'full refund');
select pg_temp.check(public.business_plan_record_reversal('pi_c2aaaaaaaaaa', 14900, 'refund', 'ch_2') ->> 'already' = 'true', 'once');
reset role;
select pg_temp.check((select paid_until is null and plan_code is null from public.organization_plans where organization_id = pg_temp.id('OY')), 'the refunded time is gone');
select pg_temp.check((select status = 'reversed' and reversal_kind = 'refund' from public.business_plan_payments where stripe_payment_intent = 'pi_c2aaaaaaaaaa'), 'payment marked');
set local role service_role;
select pg_temp.check((public.business_plan_expire_checkout('cs_test_c1aaaaaaaa') ->> 'updated')::boolean = false, 'a mismatch is not expired');
reset role;

-- ── 8. Staff: plans, the free month, grants, ending a plan, finding an organization ────
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_admin_save_plan('visa', 'VISA', 12, 24900, 10, 10, true, true, false, true, 30)$q$, 'not found');
select pg_temp.check(jsonb_array_length(public.business_admin_find_organizations('travel')) = 1, 'found by name');
select pg_temp.check(jsonb_array_length(public.business_admin_find_organizations('%')) = 0, 'LIKE wildcards are literal');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_admin_save_plan('Bad Code', 'X', 1, 2900, 10, 10, true, true, false, true, 1)$q$, 'plan code');
select pg_temp.expect_error($q$select public.business_admin_save_plan('cheap', 'Cheap', 1, 50, 10, 10, true, true, false, true, 1)$q$, 'price must be');
select pg_temp.expect_error($q$select public.business_admin_save_plan('passaport', 'Passaport', 1, 2900, 10, 10, true, true, false, false, 10)$q$, 'free month before hiding');
select public.business_admin_save_plan('visa', 'VISA', 12, 23900, 15, 20, true, true, true, true, 30);
select public.business_admin_save_plan('team', 'Team', 3, 7900, 25, 25, true, true, false, true, 25);
select pg_temp.expect_error($q$select public.business_admin_set_plan_settings(120, 'passaport')$q$, '0 to 90 days');
select public.business_admin_set_plan_settings(14, 'team');
select public.business_admin_grant_plan(pg_temp.id('OY'), 'team', 2, 'Launch partner');
select pg_temp.expect_error(format($q$select public.business_admin_grant_plan(%L, 'team', 2, 'x')$q$, pg_temp.id('OY')), 'reason of 3 to 500');
reset role;
select pg_temp.check((select price_cents = 23900 and max_members = 15 and featured from public.business_plans where code = 'visa'), 'plan changed');
select pg_temp.check((select trial_days = 14 and trial_plan_code = 'team' from public.business_plan_settings), 'free period changed');
select pg_temp.check((select amount_cents = 0 and source = 'staff' and note = 'Launch partner' from public.business_plan_payments
                       where organization_id = pg_temp.id('OY') and source = 'staff'), 'grant recorded at no cost');
select pg_temp.check(exists (select 1 from public.organization_audit_logs where action = 'plan.updated' and actor_kind = 'staff'), 'plan change audited');
select pg_temp.act('X'); set local role authenticated;
select public.business_admin_end_plan(pg_temp.id('OY'), 'Abuse of the trial');
select pg_temp.expect_error(format($q$select public.business_admin_end_plan(%L, 'Again')$q$, pg_temp.id('OY')), 'no plan running');
select pg_temp.check(jsonb_array_length(public.business_admin_plans() -> 'payments') >= 4, 'payments listed');
reset role;
select pg_temp.check((select active_until <= now() from public.organization_plans where organization_id = pg_temp.id('OY')), 'ended now');

-- ── 9. Reminders: 7 days and 1 day before, once each ───────────────────────────────────
update public.organization_plans set paid_until = now() + interval '6 days 12 hours' where organization_id = pg_temp.id('OA');
select public.business_plans_daily();
select public.business_plans_daily();
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('A') and dedupe_key like 'business_plan_ending:%:7:%') = 1, 'seven-day reminder, once');
update public.organization_plans set paid_until = now() + interval '20 hours' where organization_id = pg_temp.id('OA');
select public.business_plans_daily();
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('B') and dedupe_key like 'business_plan_ending:%:1:%') = 1, 'one-day reminder to billing too');
select pg_temp.check(not exists (select 1 from public.notifications where user_id = pg_temp.id('M') and type = 'business_plan'), 'never to a plain member');

-- ── 10. Off again: everything as before ─────────────────────────────────────────────────
update public.business_settings set value = 'false' where key = 'business.plans.enabled';
select pg_temp.act('U'); set local role authenticated;
select pg_temp.check((public.business_invite_member(pg_temp.id('OU'), 'someone-else@plans-test.invalid', 'MEMBER') ->> 'ok')::boolean, 'off: inviting works again');
reset role;
select pg_temp.check((public.business_plans_daily() ->> 'plans')::boolean = false, 'off: the daily task pauses nothing');

do $$ begin raise notice 'ALL BUSINESS PLANS TESTS PASSED'; end $$;
rollback;
