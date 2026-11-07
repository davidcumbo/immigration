-- The staff console's "HIMMIH Business" section — the rules of 20261107210000_console_business_requests.sql as
-- executable checks. Runs in BEGIN ... ROLLBACK on the DISPOSABLE database run_business_db_tests.sh built, after the
-- migration was applied twice (supabase/tests/console_business_local_shim.sql adds the console's workers).
--
--   CLOSED     the two helpers are closed to clients; the section functions keep their grants
--   OUTSIDE    a member, a worker of another section, an inactive or blocked worker and a worker without the second
--              factor are refused every read and decision of the section
--   SECTION    a 'himmih_business' worker reads every queue and decides every kind of request: plan payments, Panfilo.ai
--              credits, organization verifications, partners, offers, Ads deposits (confirm and refuse), campaigns,
--              advertiser verifications and reports; each decision is recorded by the product and in worker_action_log
--   EXCEPTION  a campaign that needs a senior reviewer and an ENTERPRISE verification stay with an Ads administrator
--   OWN        the worker never decides on an organization or ad account they belong to, nor on their own request
--   NOTHING    the permission opens no other Business or Ads power, and does not widen the products' staff checks
--   EVIDENCE   the worker sees and may delete the selfie of HB-/HC-/HA- requests only

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', pg_temp.id(p_user)::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated', 'aal', 'aal2')::text, true);
end $$;
create function pg_temp.expect_error(p_sql text, p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING % for: %', p_state, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlstate <> p_state then raise exception 'WRONG ERROR for: %  got % "%" wanted %', p_sql, sqlstate, sqlerrm, p_state; end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- AD: the administrator. W: a worker holding 'himmih_business'. W2: a worker holding only 'reports'. M: a member.
-- O: the owner of the organizations and ad accounts, who made the requests. Every id is fresh.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['AD', 'W', 'W2', 'M', 'O', 'P', 'OA', 'OW', 'OB', 'AA', 'AW', 'AB',
                           'R1', 'R2', 'R3', 'C1', 'V1', 'OF1', 'D1', 'D2', 'D3', 'D4', 'K1', 'K2', 'KC1', 'KC2',
                           'AV1', 'AV2', 'S1', 'CR', 'U1', 'CRV', 'EV2'] loop
    perform set_config('test.' || n, gen_random_uuid()::text, false);
  end loop;
  foreach n in array array['AD', 'W', 'W2', 'M', 'O'] loop
    v := pg_temp.id(n);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@section-test.invalid');
    insert into public.profiles (id, full_name, role) values (v, 'User ' || n, case when n = 'AD' then 'admin' else 'user' end);
  end loop;
end $$;
insert into public.workers (id, permissions) values (pg_temp.id('W'), '["himmih_business"]'), (pg_temp.id('W2'), '["reports"]');
insert into public.business_profiles (id, owner_id, name, status) values (pg_temp.id('P'), pg_temp.id('O'), 'Page O', 'active');

-- Business: three organizations of O; W belongs to OW and asked for OB's plan.
insert into public.organizations (id, name, legal_name, org_type, country_code, created_by) values
  (pg_temp.id('OA'), 'Section Org A', 'Section Org A Lda', 'COMPANY', 'PT', pg_temp.id('O')),
  (pg_temp.id('OW'), 'Section Org W', 'Section Org W Lda', 'COMPANY', 'PT', pg_temp.id('O')),
  (pg_temp.id('OB'), 'Section Org B', 'Section Org B Lda', 'COMPANY', 'PT', pg_temp.id('O'));
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('O'), 'OWNER'), (pg_temp.id('OW'), pg_temp.id('O'), 'OWNER'), (pg_temp.id('OW'), pg_temp.id('W'), 'MEMBER');
insert into public.business_plan_requests (id, organization_id, plan_code, plan_name, duration_months, amount_cents, reference, requested_by) values
  (pg_temp.id('R1'), pg_temp.id('OA'), 'visa', 'VISA', 12, 24900, 'HB-SECT0001', pg_temp.id('O')),
  (pg_temp.id('R2'), pg_temp.id('OW'), 'visa', 'VISA', 12, 24900, 'HB-SECT0002', pg_temp.id('O')),
  (pg_temp.id('R3'), pg_temp.id('OB'), 'trip', 'Trip', 6, 14900, 'HB-SECT0003', pg_temp.id('W'));
insert into public.business_credit_requests (id, organization_id, pack_name, credits, amount_cents, reference, requested_by) values
  (pg_temp.id('C1'), pg_temp.id('OA'), 'Growth', 10000, 1800, 'HC-SECT0001', pg_temp.id('O'));
insert into public.organization_verifications (id, organization_id, legal_name, country_code, submitted_by) values
  (pg_temp.id('V1'), pg_temp.id('OA'), 'Section Org A Lda', 'PT', pg_temp.id('O'));
insert into public.partner_profiles (organization_id, partner_type, offering_name, category, country_codes, commercial_model, submitted_by) values
  (pg_temp.id('OA'), 'provider', 'Section stays', 'hotel', array['PT'], 'member_offer', pg_temp.id('O'));
insert into public.partner_offers (id, organization_id, name, category, description, status, created_by) values
  (pg_temp.id('OF1'), pg_temp.id('OA'), 'Section offer', 'hotel', 'Ten percent off a first stay.', 'PENDING_REVIEW', pg_temp.id('O'));

-- Ads: three accounts of O; W belongs to AW.
insert into public.ad_accounts (id, name, advertiser_type, business_page_id, created_by) values
  (pg_temp.id('AA'), 'Section Ads A', 'OTHER_BUSINESS', pg_temp.id('P'), pg_temp.id('O')),
  (pg_temp.id('AW'), 'Section Ads W', 'OTHER_BUSINESS', pg_temp.id('P'), pg_temp.id('O')),
  (pg_temp.id('AB'), 'Section Ads B', 'OTHER_BUSINESS', pg_temp.id('P'), pg_temp.id('O'));
insert into public.ad_account_members (ad_account_id, user_id, role) values
  (pg_temp.id('AA'), pg_temp.id('O'), 'OWNER'), (pg_temp.id('AW'), pg_temp.id('O'), 'OWNER'), (pg_temp.id('AW'), pg_temp.id('W'), 'ANALYST')
on conflict do nothing;
insert into public.ad_manual_deposits (id, ad_account_id, reference, amount_cents, currency, requested_by) values
  (pg_temp.id('D1'), pg_temp.id('AA'), 'HA-SECT0001', 5000, (select currency from public.ad_accounts where id = pg_temp.id('AA')), pg_temp.id('O')),
  (pg_temp.id('D2'), pg_temp.id('AW'), 'HA-SECT0002', 5000, (select currency from public.ad_accounts where id = pg_temp.id('AW')), pg_temp.id('O')),
  (pg_temp.id('D3'), pg_temp.id('AA'), 'HA-SECT0003', 5000, (select currency from public.ad_accounts where id = pg_temp.id('AA')), pg_temp.id('O')),
  (pg_temp.id('D4'), pg_temp.id('AA'), 'HA-SECT0004', 5000, (select currency from public.ad_accounts where id = pg_temp.id('AA')), pg_temp.id('W'));
insert into public.ad_campaigns (id, ad_account_id, name, status, created_by) values
  (pg_temp.id('K1'), pg_temp.id('AA'), 'Section campaign', 'PENDING_REVIEW', pg_temp.id('O')),
  (pg_temp.id('K2'), pg_temp.id('AA'), 'Section senior campaign', 'PENDING_REVIEW', pg_temp.id('O'));
insert into public.ad_moderation_cases (id, kind, ad_account_id, campaign_id, status, requires_senior) values
  (pg_temp.id('KC1'), 'CAMPAIGN_REVIEW', pg_temp.id('AA'), pg_temp.id('K1'), 'OPEN', false),
  (pg_temp.id('KC2'), 'CAMPAIGN_REVIEW', pg_temp.id('AA'), pg_temp.id('K2'), 'OPEN', true);
insert into public.ad_advertiser_verifications (id, ad_account_id, requested_level, legal_name, country_code, submitted_by) values
  (pg_temp.id('AV1'), pg_temp.id('AA'), 'BUSINESS_VERIFIED', 'Section Ads A Lda', 'PT', pg_temp.id('O')),
  (pg_temp.id('AV2'), pg_temp.id('AB'), 'ENTERPRISE_VERIFIED', 'Section Ads A Lda', 'PT', pg_temp.id('O'));
-- A reported ad of AA.
insert into public.ad_campaigns (id, ad_account_id, name, status, created_by) values (pg_temp.id('CR'), pg_temp.id('AA'), 'Section running', 'ACTIVE', pg_temp.id('O'));
insert into public.ad_sets (id, campaign_id, ad_account_id, name) values (pg_temp.id('S1'), pg_temp.id('CR'), pg_temp.id('AA'), 'Section set');
insert into public.ad_creatives (id, ad_account_id, name, headline, cta, destination_url, destination_host, created_by)
values (pg_temp.id('CRV'), pg_temp.id('AA'), 'Section creative', 'Section headline', 'LEARN_MORE', 'https://example.org/', 'example.org', pg_temp.id('O'));
insert into public.ad_units (id, ad_set_id, ad_account_id, creative_id) values (pg_temp.id('U1'), pg_temp.id('S1'), pg_temp.id('AA'), pg_temp.id('CRV'));
insert into public.ad_unit_reports (ad_unit_id, campaign_id, ad_account_id, reporter_id, reason) values
  (pg_temp.id('U1'), pg_temp.id('CR'), pg_temp.id('AA'), pg_temp.id('M'), 'MISLEADING');
-- The transfer evidence of D1 (its HA- reference, as the registry trigger wrote it).
select set_config('test.CUR', (select currency from public.ad_accounts where id = pg_temp.id('AA')), false);
select set_config('test.HA1', (select reference from public.ad_manual_deposits where id = pg_temp.id('D1')), false);
insert into public.transfer_evidence (id, user_id, purpose, reference, source, used_at, photo_key)
select pg_temp.id('EV2'), pg_temp.id('O'), 'HA', (select reference from public.ad_manual_deposits where id = pg_temp.id('D1')), 'ad_manual_deposits', now(), 'private/transfer-evidence/' || pg_temp.id('O') || '/' || gen_random_uuid() || '.jpg';

-- ── CLOSED ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check(not has_function_privilege('authenticated', 'public.himmih_business_section_allowed()', 'execute')
                     and not has_function_privilege('anon', 'public.himmih_business_section_allowed()', 'execute')
                     and not has_function_privilege('authenticated', 'public.himmih_business_section_refuse_own(uuid,uuid,uuid)', 'execute'),
                     'the helpers are closed to clients');
select pg_temp.check((select count(*) from public.business_rollback_20261107210000) = 21, 'the 21 replaced definitions are kept for rollback');
set local role authenticated;
select pg_temp.expect_error($q$select * from public.business_rollback_20261107210000$q$, '42501');
reset role;

-- ── OUTSIDE ────────────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  n text;
begin
  foreach n in array array['M', 'W2'] loop
    perform pg_temp.act(n);
    set local role authenticated;
    perform pg_temp.expect_error('select public.business_admin_plans()', 'P0002');
    perform pg_temp.expect_error('select public.business_admin_queue()', 'P0002');
    perform pg_temp.expect_error('select public.business_admin_partner_queue()', 'P0002');
    perform pg_temp.expect_error('select public.ads_admin_queue()', '42501');
    perform pg_temp.expect_error($q$select public.ads_admin_list_manual_deposits('PENDING', 50)$q$, '42501');
    perform pg_temp.expect_error(format($q$select public.business_admin_review_plan_request(%L, false, 'Not found at the bank')$q$, pg_temp.id('R1')), 'P0002');
    perform pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'Not found at the bank')$q$, pg_temp.id('D1')), '42501');
    perform pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'APPROVED', null)$q$, pg_temp.id('K1')), '42501');
    reset role;
  end loop;
end $$;
-- The worker's own standing and second factor are part of the permission.
select set_config('test.second_factor', 'off', true);
select pg_temp.act('W'); set local role authenticated;
select pg_temp.expect_error('select public.business_admin_plans()', 'P0002');
select pg_temp.expect_error('select public.ads_admin_queue()', '42501');
reset role;
select set_config('test.second_factor', 'on', true);
update public.workers set is_active = false where id = pg_temp.id('W');
select pg_temp.act('W'); set local role authenticated;
select pg_temp.expect_error('select public.business_admin_plans()', 'P0002');
reset role;
update public.workers set is_active = true where id = pg_temp.id('W');
update public.profiles set is_banned = true where id = pg_temp.id('W');
select pg_temp.act('W'); set local role authenticated;
select pg_temp.expect_error('select public.ads_admin_queue()', '42501');
reset role;
update public.profiles set is_banned = false where id = pg_temp.id('W');
select pg_temp.check((select status from public.business_plan_requests where id = pg_temp.id('R1')) = 'pending'
                     and (select status from public.ad_manual_deposits where id = pg_temp.id('D1')) = 'PENDING', 'nothing was decided');

-- ── SECTION: the queues ────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('W'); set local role authenticated;
select pg_temp.check(public.business_admin_plans() -> 'requests' @> jsonb_build_array(jsonb_build_object('id', pg_temp.id('R1'))), 'plan requests listed');
select pg_temp.check((public.business_admin_plans() ->> 'can_change') = 'false', 'the worker cannot edit plans');
select pg_temp.check(public.business_admin_panfilo() -> 'requests' @> jsonb_build_array(jsonb_build_object('id', pg_temp.id('C1'))), 'credit requests listed');
select pg_temp.check(public.business_admin_queue() -> 'verifications' @> jsonb_build_array(jsonb_build_object('id', pg_temp.id('V1'))), 'verifications listed');
select pg_temp.check((public.business_admin_verification_detail(pg_temp.id('V1')) #>> '{verification,id}')::uuid = pg_temp.id('V1'), 'a verification in full');
select pg_temp.check(jsonb_array_length(public.business_admin_partner_queue() -> 'partners') >= 1
                     and jsonb_array_length(public.business_admin_partner_queue() -> 'offers') >= 1, 'partners and offers listed');
select pg_temp.check(jsonb_array_length(public.ads_admin_queue() -> 'campaigns') = 2, 'both campaigns listed, the senior one too');
select pg_temp.check(jsonb_array_length(public.ads_admin_queue() -> 'verifications') = 2, 'both verifications listed, ENTERPRISE too');
select pg_temp.check(jsonb_array_length(public.ads_admin_queue() -> 'ad_reports') = 1, 'the report listed');
select pg_temp.check(public.ads_admin_list_manual_deposits('PENDING', 100) -> 'items' @> jsonb_build_array(jsonb_build_object('id', pg_temp.id('D1'))), 'deposits listed');
select pg_temp.check(jsonb_array_length(public.ads_admin_transfer_evidence(array[current_setting('test.HA1')])) = 1, 'the evidence of an HA- deposit');
reset role;

-- ── SECTION: the decisions ─────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('W'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_admin_review_plan_request(%L, false, null)$q$, pg_temp.id('R1')), '22023');
select public.business_admin_review_plan_request(pg_temp.id('R1'), false, 'The transfer did not arrive');
select pg_temp.expect_error(format($q$select public.business_admin_review_plan_request(%L, true, null)$q$, pg_temp.id('R1')), 'P0002');
select public.business_admin_review_credit_request(pg_temp.id('C1'), false, 'The transfer did not arrive');
select public.business_admin_review_verification(pg_temp.id('V1'), true, null);
select public.business_admin_review_partner(pg_temp.id('OA'), 'APPROVED', null);
select public.business_admin_review_offer(pg_temp.id('OF1'), 'REJECTED', 'The offer needs a clear price');
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'curt')$q$, pg_temp.id('D1')), '22023');
select public.ads_admin_reject_manual_deposit(pg_temp.id('D1'), 'The transfer did not arrive');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'section-key-0000000001', 9000, %L, 'Payer Lda', null, null)$q$,
  pg_temp.id('D3'), current_setting('test.CUR')), '22023');
select public.ads_admin_confirm_manual_deposit(pg_temp.id('D3'), 'section-key-0000000001', 5000, current_setting('test.CUR'), 'Payer Lda', null, null);
select public.ads_admin_review_campaign(pg_temp.id('K1'), 'REJECTED', 'The landing page does not match the ad');
select public.ads_admin_review_verification(pg_temp.id('AV1'), true, null);
select public.ads_admin_resolve_report(pg_temp.id('U1'), 'DISMISS', null);
-- EXCEPTION: the senior campaign and the ENTERPRISE verification stay with an Ads administrator.
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'APPROVED', null)$q$, pg_temp.id('K2')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_review_verification(%L, true, null)$q$, pg_temp.id('AV2')), '42501');
reset role;

select pg_temp.check((select status = 'rejected' and reviewed_by = pg_temp.id('W') from public.business_plan_requests where id = pg_temp.id('R1')), 'plan refused by W');
select pg_temp.check((select status = 'rejected' from public.business_credit_requests where id = pg_temp.id('C1')), 'credits refused');
select pg_temp.check((select status = 'APPROVED' from public.organization_verifications where id = pg_temp.id('V1'))
                     and (select verification_status = 'VERIFIED' from public.organizations where id = pg_temp.id('OA')), 'organization verified');
select pg_temp.check((select status = 'APPROVED' from public.partner_profiles where organization_id = pg_temp.id('OA')), 'partner approved');
select pg_temp.check((select status = 'REJECTED' from public.partner_offers where id = pg_temp.id('OF1')), 'offer refused');
select pg_temp.check((select status = 'REJECTED' and handled_by = pg_temp.id('W') from public.ad_manual_deposits where id = pg_temp.id('D1')), 'deposit refused by W');
select pg_temp.check((select status = 'CONFIRMED' and received_cents = 5000 from public.ad_manual_deposits where id = pg_temp.id('D3')), 'deposit confirmed for what arrived');
select pg_temp.check((select status = 'REJECTED' from public.ad_campaigns where id = pg_temp.id('K1')), 'campaign refused');
select pg_temp.check((select status = 'PENDING_REVIEW' from public.ad_campaigns where id = pg_temp.id('K2')), 'the senior campaign waits');
select pg_temp.check((select status = 'APPROVED' from public.ad_advertiser_verifications where id = pg_temp.id('AV1')), 'advertiser verified');
select pg_temp.check((select status = 'PENDING' from public.ad_advertiser_verifications where id = pg_temp.id('AV2')), 'ENTERPRISE waits');
select pg_temp.check((select status = 'DISMISSED' from public.ad_unit_reports where ad_unit_id = pg_temp.id('U1')), 'report dismissed');
-- Recorded by the product, as before, and in the worker's log.
select pg_temp.check((select count(*) from public.organization_audit_logs where actor_id = pg_temp.id('W')
                       and action in ('plan.transfer_rejected', 'panfilo.credits_request_rejected', 'verification.approved', 'partners.reviewed', 'partners.offer_reviewed')) = 5,
                     'the five Business decisions are in the organization''s audit');
select pg_temp.check((select string_agg(action, ',' order by action) from public.worker_action_log
                       where worker_id = pg_temp.id('W') and permission = 'himmih_business')
                     = 'ad_report_dismissed,advertiser_verification_approved,campaign_rejected,credit_request_rejected,manual_deposit_confirmed,'
                       || 'manual_deposit_rejected,offer_rejected,organization_verification_approved,partner_approved,plan_request_rejected',
                     'the ten decisions are in the worker''s log');

-- ── OWN ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('W'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_admin_review_plan_request(%L, false, 'Not found at the bank')$q$, pg_temp.id('R2')), '42501');
select pg_temp.expect_error(format($q$select public.business_admin_review_plan_request(%L, false, 'Not found at the bank')$q$, pg_temp.id('R3')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'Not found at the bank')$q$, pg_temp.id('D2')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'Not found at the bank')$q$, pg_temp.id('D4')), '42501');
reset role;
select pg_temp.check((select count(*) from public.business_plan_requests where id in (pg_temp.id('R2'), pg_temp.id('R3')) and status = 'pending') = 2
                     and (select count(*) from public.ad_manual_deposits where id in (pg_temp.id('D2'), pg_temp.id('D4')) and status = 'PENDING') = 2,
                     'own requests untouched');
-- Every other decision function refuses the same way, and "belong to" reaches the creator, the business page's owner and
-- the organization that holds an ad account; nor does W decide a campaign W created or a report W filed.
do $$
declare
  n text;
begin
  foreach n in array array['V2', 'OF2', 'K3', 'K4', 'K5', 'AV3', 'AO', 'OC', 'R4', 'D5', 'U2', 'PG', 'AP', 'K6', 'CRV2'] loop
    perform set_config('test.' || n, gen_random_uuid()::text, false);
  end loop;
end $$;
insert into public.business_profiles (id, owner_id, name, status) values (pg_temp.id('PG'), pg_temp.id('W'), 'Page W', 'active');
insert into public.organizations (id, name, legal_name, org_type, country_code, created_by) values
  (pg_temp.id('OC'), 'Section Org C', 'Section Org C Lda', 'COMPANY', 'PT', pg_temp.id('W'));
insert into public.organization_members (organization_id, user_id, role) values (pg_temp.id('OC'), pg_temp.id('O'), 'OWNER');
insert into public.business_plan_requests (id, organization_id, plan_code, plan_name, duration_months, amount_cents, reference, requested_by) values
  (pg_temp.id('R4'), pg_temp.id('OC'), 'visa', 'VISA', 12, 24900, 'HB-SECT0004', pg_temp.id('O'));
insert into public.organization_verifications (id, organization_id, legal_name, country_code, submitted_by) values
  (pg_temp.id('V2'), pg_temp.id('OW'), 'Section Org W Lda', 'PT', pg_temp.id('O'));
insert into public.partner_profiles (organization_id, partner_type, offering_name, category, country_codes, commercial_model, submitted_by) values
  (pg_temp.id('OW'), 'provider', 'Section W stays', 'hotel', array['PT'], 'member_offer', pg_temp.id('O'));
insert into public.partner_offers (id, organization_id, name, category, description, status, created_by) values
  (pg_temp.id('OF2'), pg_temp.id('OW'), 'Section W offer', 'hotel', 'Ten percent off a first stay.', 'PENDING_REVIEW', pg_temp.id('O'));
-- AO is held by organization OW (W is a member of OW, not of AO); AP's business page is W's.
insert into public.ad_accounts (id, name, advertiser_type, business_page_id, created_by, organization_id) values
  (pg_temp.id('AO'), 'Section Ads O', 'OTHER_BUSINESS', pg_temp.id('P'), pg_temp.id('O'), pg_temp.id('OW')),
  (pg_temp.id('AP'), 'Section Ads P', 'OTHER_BUSINESS', pg_temp.id('PG'), pg_temp.id('O'), null);
insert into public.ad_account_members (ad_account_id, user_id, role) values
  (pg_temp.id('AO'), pg_temp.id('O'), 'OWNER'), (pg_temp.id('AP'), pg_temp.id('O'), 'OWNER') on conflict do nothing;
delete from public.ad_account_members where ad_account_id in (pg_temp.id('AO'), pg_temp.id('AP')) and user_id = pg_temp.id('W');
insert into public.ad_campaigns (id, ad_account_id, name, status, created_by) values
  (pg_temp.id('K3'), pg_temp.id('AW'), 'Section W campaign', 'PENDING_REVIEW', pg_temp.id('O')),
  (pg_temp.id('K4'), pg_temp.id('AB'), 'Section campaign by W', 'PENDING_REVIEW', pg_temp.id('W')),
  (pg_temp.id('K5'), pg_temp.id('AO'), 'Section campaign of OW', 'PENDING_REVIEW', pg_temp.id('O')),
  (pg_temp.id('K6'), pg_temp.id('AP'), 'Section campaign of W''s page', 'PENDING_REVIEW', pg_temp.id('O'));
insert into public.ad_moderation_cases (kind, ad_account_id, campaign_id, status, requires_senior) values
  ('CAMPAIGN_REVIEW', pg_temp.id('AW'), pg_temp.id('K3'), 'OPEN', false), ('CAMPAIGN_REVIEW', pg_temp.id('AB'), pg_temp.id('K4'), 'OPEN', false),
  ('CAMPAIGN_REVIEW', pg_temp.id('AO'), pg_temp.id('K5'), 'OPEN', false), ('CAMPAIGN_REVIEW', pg_temp.id('AP'), pg_temp.id('K6'), 'OPEN', false);
insert into public.ad_advertiser_verifications (id, ad_account_id, requested_level, legal_name, country_code, submitted_by) values
  (pg_temp.id('AV3'), pg_temp.id('AW'), 'BUSINESS_VERIFIED', 'Section Ads W Lda', 'PT', pg_temp.id('O'));
insert into public.ad_manual_deposits (id, ad_account_id, reference, amount_cents, currency, requested_by) values
  (pg_temp.id('D5'), pg_temp.id('AO'), 'HA-SECT0005', 5000, (select currency from public.ad_accounts where id = pg_temp.id('AO')), pg_temp.id('O'));
-- W reports an ad of AA (an account W does not belong to), then would judge the report.
insert into public.ad_creatives (id, ad_account_id, name, headline, cta, destination_url, destination_host, created_by)
values (pg_temp.id('CRV2'), pg_temp.id('AA'), 'Section creative 2', 'Section headline 2', 'LEARN_MORE', 'https://example.org/', 'example.org', pg_temp.id('O'));
insert into public.ad_units (id, ad_set_id, ad_account_id, creative_id) values (pg_temp.id('U2'), pg_temp.id('S1'), pg_temp.id('AA'), pg_temp.id('CRV2'));
insert into public.ad_unit_reports (ad_unit_id, campaign_id, ad_account_id, reporter_id, reason) values
  (pg_temp.id('U2'), pg_temp.id('CR'), pg_temp.id('AA'), pg_temp.id('W'), 'MISLEADING');
select pg_temp.act('W'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_admin_review_plan_request(%L, true, null)$q$, pg_temp.id('R4')), '42501');
select pg_temp.expect_error(format($q$select public.business_admin_review_verification(%L, true, null)$q$, pg_temp.id('V2')), '42501');
select pg_temp.expect_error(format($q$select public.business_admin_review_partner(%L, 'APPROVED', null)$q$, pg_temp.id('OW')), '42501');
select pg_temp.expect_error(format($q$select public.business_admin_review_offer(%L, 'APPROVED', null)$q$, pg_temp.id('OF2')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'APPROVED', null)$q$, pg_temp.id('K3')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'APPROVED', null)$q$, pg_temp.id('K4')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'REJECTED', 'The landing page does not match')$q$, pg_temp.id('K5')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'APPROVED', null)$q$, pg_temp.id('K6')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_review_verification(%L, true, null)$q$, pg_temp.id('AV3')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'Not found at the bank')$q$, pg_temp.id('D5')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'section-key-0000000005', 5000, %L, 'Payer Lda', null, null)$q$,
  pg_temp.id('D5'), current_setting('test.CUR')), '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_resolve_report(%L, 'DISMISS', null)$q$, pg_temp.id('U2')), '42501');
reset role;
select pg_temp.check((select status from public.business_plan_requests where id = pg_temp.id('R4')) = 'pending'
                     and (select status from public.organization_verifications where id = pg_temp.id('V2')) = 'PENDING'
                     and (select status from public.partner_offers where id = pg_temp.id('OF2')) = 'PENDING_REVIEW'
                     and (select count(*) from public.ad_campaigns where id in (pg_temp.id('K3'), pg_temp.id('K4'), pg_temp.id('K5'), pg_temp.id('K6')) and status = 'PENDING_REVIEW') = 4
                     and (select status from public.ad_advertiser_verifications where id = pg_temp.id('AV3')) = 'PENDING'
                     and (select status from public.ad_manual_deposits where id = pg_temp.id('D5')) = 'PENDING'
                     and (select status from public.ad_unit_reports where ad_unit_id = pg_temp.id('U2')) = 'OPEN',
                     'nothing of W''s own was decided');
-- The administrator, not bound by the section's rule, still decides them.
select pg_temp.act('AD'); set local role authenticated;
select public.ads_admin_review_campaign(pg_temp.id('K5'), 'REJECTED', 'Decided by the administrator');
reset role;

-- ── NOTHING ELSE ───────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('W'); set local role authenticated;
select pg_temp.check(not public.business_is_staff() and not public.business_is_admin() and not public.ads_is_staff() and not public.ads_is_admin(),
                     'the products'' staff checks do not count the worker');
select pg_temp.expect_error($q$select public.business_admin_update_setting('business.plans.enabled', 'true'::jsonb)$q$, 'P0002');
select pg_temp.expect_error(format($q$select public.business_admin_grant_plan(%L, 'visa', 1, 'Section test')$q$, pg_temp.id('OA')), 'P0002');
select pg_temp.expect_error(format($q$select public.business_admin_set_status(%L, 'suspended', 'Section test')$q$, pg_temp.id('OA')), 'P0002');
select pg_temp.expect_error($q$select public.ads_admin_settings()$q$, '42501');
select pg_temp.expect_error(format($q$select public.ads_admin_set_tier(%L, 'enterprise')$q$, pg_temp.id('AA')), '42501');
reset role;

-- ── EVIDENCE ───────────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('W');
select pg_temp.check(public.transfer_evidence_staff_may('ad_manual_deposits') and public.transfer_evidence_staff_may('business_plan_requests')
                     and public.transfer_evidence_staff_may('business_credit_requests'), 'the worker sees HA-/HB-/HC- evidence');
select pg_temp.check(public.transfer_evidence_staff_may_manage('ad_manual_deposits') and public.transfer_evidence_staff_may_manage('business_credit_requests'),
                     'the worker may delete those selfies');
select pg_temp.check(not public.transfer_evidence_staff_may('ai_subscription_requests') and not public.transfer_evidence_staff_may_manage('ai_credit_purchase_requests'),
                     'HIMMIH TRIP''s own evidence stays closed to the section');
select pg_temp.act('W2');
select pg_temp.check(not public.transfer_evidence_staff_may('ad_manual_deposits') and not public.transfer_evidence_staff_may_manage('business_plan_requests'),
                     'another worker sees none of it');

-- ── The administrator keeps everything ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.check((public.business_admin_plans() ->> 'can_change') = 'true', 'the administrator still edits plans');
select public.ads_admin_review_campaign(pg_temp.id('K2'), 'REJECTED', 'Senior decision by the administrator');
reset role;
select pg_temp.check(not exists (select 1 from public.worker_action_log where worker_id = pg_temp.id('AD')), 'the administrator is not a worker');

do $$ begin raise notice 'ALL CONSOLE BUSINESS REQUESTS TESTS PASSED'; end $$;
rollback;
