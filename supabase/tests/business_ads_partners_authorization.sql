-- HIMMIH Business — Ads integration and Partners V1: authorization, isolation and review tests.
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
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- A: owner of verified organization OA, and OWNER of Ads account AD1 (+ AD3).
-- P: OA admin, no Ads role.  R: OA recruiter and CAMPAIGN_MANAGER on AD1.  N: OA analyst.
-- X: owner of another organization OX and OWNER of Ads account AD2.  S: Business reviewer.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'P', 'R', 'N', 'X', 'S'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@bizads-test.invalid');
    insert into public.profiles (id, full_name, profession) values (v, 'User ' || n, 'Engineer');
  end loop;
  insert into public.user_roles (user_id, business_role) values (pg_temp.id('S'), 'reviewer') on conflict (user_id) do update set business_role = 'reviewer';
  update public.business_settings set value = 'true' where key in ('business.enabled', 'business.talent.enabled');
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Tech', 'A Tech Lda', 'COMPANY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('X'); set local role authenticated;
select set_config('test.OX', (public.business_create_organization('X Co', 'X Co Lda', 'COMPANY', 'PT', '501964843') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('P'), 'ADMIN'), (pg_temp.id('OA'), pg_temp.id('R'), 'RECRUITER'), (pg_temp.id('OA'), pg_temp.id('N'), 'ANALYST');
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OA');

do $$
declare
  page uuid;
  acc uuid;
  n text;
begin
  foreach n in array array['AD1', 'AD2', 'AD3'] loop
    insert into public.business_profiles (owner_id, name) values (case when n = 'AD2' then pg_temp.id('X') else pg_temp.id('A') end, n) returning id into page;
    insert into public.ad_accounts (name, advertiser_type, business_page_id, created_by, currency)
    values (n || ' Ads', 'OTHER_BUSINESS', page, case when n = 'AD2' then pg_temp.id('X') else pg_temp.id('A') end, 'EUR') returning id into acc;
    perform set_config('test.' || n, acc::text, false);
    insert into public.ad_account_members (ad_account_id, user_id, role)
    values (acc, case when n = 'AD2' then pg_temp.id('X') else pg_temp.id('A') end, 'OWNER');
  end loop;
  insert into public.ad_account_members (ad_account_id, user_id, role) values (pg_temp.id('AD1'), pg_temp.id('R'), 'CAMPAIGN_MANAGER');
  -- AD3 exists for the "Business membership grants nothing in Ads" check: P is never added.
end $$;

-- ── 1. Ads integration: flag, roles ────────────────────────────────────────────────────
select pg_temp.check(to_regclass('public.partner_profiles') is not null and to_regclass('public.partner_offers') is not null, 'partner tables exist');
select pg_temp.check((select count(*) from public.ad_accounts where organization_id is not null) = 0, 'existing accounts untouched: no organization');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_ads_overview(%L)$q$, pg_temp.id('OA')), 'not connected to Business yet');
reset role;
update public.business_settings set value = 'true' where key = 'business.adsIntegration.enabled';

select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_ads_overview(%L)$q$, pg_temp.id('OA')), 'does not allow');
reset role;

select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_ads_overview(pg_temp.id('OA')) -> 'accounts') = 0, 'no linked accounts yet');
select pg_temp.check(jsonb_array_length(public.business_ads_overview(pg_temp.id('OA')) -> 'linkable') = 2, 'owner sees the two accounts they own as linkable');
select pg_temp.check(not (public.business_ads_overview(pg_temp.id('OA')) -> 'linkable')::text like '%' || pg_temp.id('AD2') || '%', 'never another owner''s account');
-- Linking someone else's account looks like an unknown account.
select pg_temp.expect_error(format($q$select public.business_ads_link_account(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('AD2')), 'not found');
select public.business_ads_link_account(pg_temp.id('OA'), pg_temp.id('AD1'));
select public.business_ads_link_account(pg_temp.id('OA'), pg_temp.id('AD1'));
select public.business_ads_link_account(pg_temp.id('OA'), pg_temp.id('AD3'));
reset role;
select pg_temp.check((select organization_id from public.ad_accounts where id = pg_temp.id('AD1')) = pg_temp.id('OA'), 'AD1 linked (idempotent)');
select pg_temp.check((select count(*) from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action = 'ads.account_linked') = 2, 'each link audited once');
select pg_temp.check((select count(*) from public.ad_audit_logs where ad_account_id = pg_temp.id('AD1') and action = 'account.organization_linked') = 1, 'Ads side audited too');

-- An admin of the organization who has no Ads role sees aggregates, gains no Ads access.
select pg_temp.act('P'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_ads_overview(pg_temp.id('OA')) -> 'accounts') = 2, 'org admin sees linked accounts');
select pg_temp.check((select bool_and(a ->> 'my_role' is null) from jsonb_array_elements(public.business_ads_overview(pg_temp.id('OA')) -> 'accounts') a), 'my_role empty: no Ads role');
select pg_temp.check(public.ads_member_role(pg_temp.id('AD1')) is null, 'Business membership grants no Ads role');
select pg_temp.check(not public.ads_can(pg_temp.id('AD3'), 'campaigns.read'), 'linked account still unreadable in Ads');
-- Only the org OWNER or the account's Ads OWNER may unlink.
select pg_temp.expect_error(format($q$select public.business_ads_unlink_account(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('AD3')), 'only the organization owner');
reset role;

-- An account already owned by an organization cannot be taken by another.
select pg_temp.act('X'); set local role authenticated;
select public.business_ads_link_account(pg_temp.id('OX'), pg_temp.id('AD2'));
select pg_temp.expect_error(format($q$select public.business_ads_link_account(%L, %L)$q$, pg_temp.id('OX'), pg_temp.id('AD1')), 'not found');
reset role;
update public.ad_account_members set role = 'OWNER' where ad_account_id = pg_temp.id('AD1') and user_id = pg_temp.id('A');
insert into public.ad_account_members (ad_account_id, user_id, role) values (pg_temp.id('AD2'), pg_temp.id('A'), 'OWNER');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_ads_link_account(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('AD2')), 'already belongs to another organization');
reset role;

-- Spend this month and active campaigns are aggregated; nothing else leaves Ads.
insert into public.ad_campaigns (id, ad_account_id, name, status, created_by) values (gen_random_uuid(), pg_temp.id('AD1'), 'Live', 'ACTIVE', pg_temp.id('A'));
insert into public.ad_daily_metrics (campaign_id, day, placement, ad_account_id, spend_cents)
select c.id, current_date, 'FEED', pg_temp.id('AD1'), 1234 from public.ad_campaigns c where c.ad_account_id = pg_temp.id('AD1');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((select (a ->> 'spend_month_cents')::int = 1234 and (a ->> 'active_campaigns')::int = 1 and a ->> 'my_role' = 'OWNER'
                      from jsonb_array_elements(public.business_ads_overview(pg_temp.id('OA')) -> 'accounts') a where a ->> 'id' = pg_temp.id('AD1')::text), 'aggregates per account');
select pg_temp.check(not (public.business_ads_overview(pg_temp.id('OA'))::text ~* 'creative|targeting|budget_cents|ledger'), 'no campaign detail in Business');
reset role;

-- ── 2. Promote a Talent job with HIMMIH Ads ────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.JOB', (public.business_talent_save_job(pg_temp.id('OA'), null, 'Nurse', repeat('Care for patients. ', 3), 'FULL_TIME', 'ONSITE', 'PT') ->> 'id'), false);
reset role;
select pg_temp.act('R'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_ads_promote_targets(pg_temp.id('OA'))) = 1, 'recruiter sees only the account they can write campaigns on');
-- A draft job cannot be promoted.
select pg_temp.expect_error(format($q$select public.ads_talent_job_reference(%L, %L)$q$, pg_temp.id('AD1'), pg_temp.id('JOB')), 'not found');
reset role;
update public.talent_jobs set status = 'OPEN', published_at = now() where id = pg_temp.id('JOB');
select pg_temp.act('R'); set local role authenticated;
select pg_temp.check(public.ads_talent_job_reference(pg_temp.id('AD1'), pg_temp.id('JOB')) ->> 'title' = 'Nurse', 'job reference for a linked account');
select pg_temp.check(public.ads_talent_job_reference(pg_temp.id('AD1'), pg_temp.id('JOB')) ->> 'path' = '/jobs/' || pg_temp.id('JOB'), 'job path');
select pg_temp.check(not (public.ads_talent_job_reference(pg_temp.id('AD1'), pg_temp.id('JOB'))::text ~* 'applicant|candidate|cover|cv'), 'no candidate data');
reset role;
-- Another organization's account cannot reference the job; nor can a non-writer.
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_talent_job_reference(%L, %L)$q$, pg_temp.id('AD2'), pg_temp.id('JOB')), 'not found');
reset role;
select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_talent_job_reference(%L, %L)$q$, pg_temp.id('AD1'), pg_temp.id('JOB')), 'not found');
reset role;
-- Leaving the organization removes the right to reference its jobs.
delete from public.organization_members where organization_id = pg_temp.id('OA') and user_id = pg_temp.id('R');
select pg_temp.act('R'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_talent_job_reference(%L, %L)$q$, pg_temp.id('AD1'), pg_temp.id('JOB')), 'not found');
reset role;

-- ── 2b. Panfilo.ai: draft an Ads campaign on a linked account ──────────────────────────
update public.business_settings set value = 'true' where key = 'business.panfilo.enabled';
select pg_temp.act('A'); set local role authenticated;
select set_config('test.CAMP', (public.business_ads_save_campaign_draft(
  pg_temp.id('OA'), pg_temp.id('AD1'),
  '{"name":"Students PT","objective":"TRAFFIC","budget_type":"DAILY","budget_cents":2500,"ad_set":{"placement_mode":"AUTO","placements":[],"billing_event":"CPM","frequency_cap_per_day":3,"targeting":{"destination_countries":["PT"]}},"creative_ids":[]}'::jsonb
) ->> 'id'), false);
reset role;
select pg_temp.check((select status from public.ad_campaigns where id = pg_temp.id('CAMP')) = 'DRAFT', 'campaign stays DRAFT');
select pg_temp.check((select ad_account_id from public.ad_campaigns where id = pg_temp.id('CAMP')) = pg_temp.id('AD1'), 'on the linked account');
select pg_temp.check((select count(*) from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action = 'ads.campaign_draft_from_panfilo') = 1, 'panfilo draft audited');
-- Another org's account: looks like not found.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_ads_save_campaign_draft(%L, %L, '{"name":"X"}'::jsonb)$q$, pg_temp.id('OA'), pg_temp.id('AD2')), 'not found');
reset role;
-- Analyst has panfilo.use but no Ads campaigns.write on AD1.
select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_ads_save_campaign_draft(%L, %L, '{"name":"X"}'::jsonb)$q$, pg_temp.id('OA'), pg_temp.id('AD1')), 'not found');
reset role;
-- Recruiter with CAMPAIGN_MANAGER may draft.
select pg_temp.act('R'); set local role authenticated;
select pg_temp.check((public.business_ads_save_campaign_draft(
  pg_temp.id('OA'), pg_temp.id('AD1'),
  '{"name":"Recruiters PT","objective":"TRAFFIC","budget_type":"DAILY","budget_cents":1000,"ad_set":{"placement_mode":"AUTO","placements":[],"billing_event":"CPM","frequency_cap_per_day":3,"targeting":{}},"creative_ids":[]}'::jsonb
) ->> 'status') = 'DRAFT', 'recruiter campaign manager drafts');
reset role;

-- Panfilo creative upload gate + list/get on the linked account.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(public.business_ads_can_upload_creative(pg_temp.id('OA'), pg_temp.id('AD1')) is true, 'owner may upload creative media');
select pg_temp.check(jsonb_typeof(public.business_ads_list_creatives(pg_temp.id('OA'), pg_temp.id('AD1'))) = 'array', 'list creatives');
select pg_temp.check((public.business_ads_get_campaign(pg_temp.id('OA'), pg_temp.id('AD1'), pg_temp.id('CAMP')) -> 'campaign' ->> 'status') = 'DRAFT', 'get draft campaign');
reset role;
select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_ads_can_upload_creative(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('AD1')), 'not found');
reset role;

-- Unlink by the organization owner; Ads access stays as it was.
select pg_temp.act('A'); set local role authenticated;
select public.business_ads_unlink_account(pg_temp.id('OA'), pg_temp.id('AD3'));
reset role;
select pg_temp.check((select organization_id from public.ad_accounts where id = pg_temp.id('AD3')) is null, 'unlinked');
select pg_temp.check((select role from public.ad_account_members where ad_account_id = pg_temp.id('AD3') and user_id = pg_temp.id('A')) = 'OWNER', 'Ads ownership untouched');

-- ── 3. Partners: flag, roles, verification ─────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_partner_overview(%L)$q$, pg_temp.id('OA')), 'Partners is not open yet');
reset role;
update public.business_settings set value = 'true' where key = 'business.partners.enabled';

select pg_temp.act('N'); set local role authenticated;
select pg_temp.check(public.business_partner_overview(pg_temp.id('OA')) -> 'profile' = 'null'::jsonb, 'analyst reads: no application yet');
select pg_temp.expect_error(format($q$select public.business_partner_apply(%L, '{}'::jsonb)$q$, pg_temp.id('OA')), 'does not allow');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_partner_apply(%L, '{"partner_type":"provider","category":"esim","commercial_model":"member_offer","offering_name":"X eSIM","country_codes":["PT"]}'::jsonb)$q$, pg_temp.id('OX')), 'verify your organization');
select pg_temp.expect_error(format($q$select public.business_partner_overview(%L)$q$, pg_temp.id('OA')), 'not found');
reset role;

select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_partner_apply(%L, '{"partner_type":"spy","category":"esim","commercial_model":"member_offer","offering_name":"A eSIM","country_codes":["PT"]}'::jsonb)$q$, pg_temp.id('OA')), 'partner type');
select pg_temp.expect_error(format($q$select public.business_partner_apply(%L, '{"partner_type":"provider","category":"esim","commercial_model":"member_offer","offering_name":"A eSIM","country_codes":["pt"]}'::jsonb)$q$, pg_temp.id('OA')), 'countries');
select pg_temp.expect_error(format($q$select public.business_partner_apply(%L, '{"partner_type":"provider","category":"esim","commercial_model":"member_offer","offering_name":"A eSIM","country_codes":["PT"],"website_url":"javascript:alert(1)"}'::jsonb)$q$, pg_temp.id('OA')), 'https');
select pg_temp.check(public.business_partner_apply(pg_temp.id('OA'), '{"partner_type":"provider","category":"esim","commercial_model":"member_offer","offering_name":"A eSIM","country_codes":["PT","AO","PT"],"website_url":"https://a.example.org"}'::jsonb) ->> 'status' = 'PENDING_REVIEW', 'applied');
select pg_temp.check((public.business_partner_overview(pg_temp.id('OA')) -> 'profile' -> 'country_codes') = '["AO","PT"]'::jsonb, 'countries deduplicated');
-- No offers before approval.
select pg_temp.expect_error(format($q$select public.business_partner_save_offer(%L, null, '{"name":"Plan","category":"esim","description":"Ten gigabytes for travel."}'::jsonb)$q$, pg_temp.id('OA')), 'once HIMMIH approves');
select pg_temp.expect_error(format($q$select public.business_partner_can_upload(%L)$q$, pg_temp.id('OA')), 'once HIMMIH approves');
-- Members cannot review themselves.
select pg_temp.expect_error(format($q$select public.business_admin_review_partner(%L, 'APPROVED')$q$, pg_temp.id('OA')), 'not found');
select pg_temp.expect_error($q$select public.business_admin_partner_queue()$q$, 'not found');
reset role;
-- No direct table access for clients.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$select * from public.partner_profiles$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.partner_offers$q$, 'permission denied');
reset role;

-- ── 4. Staff review ────────────────────────────────────────────────────────────────────
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_admin_partner_queue() -> 'partners') = 1, 'application in the queue');
select pg_temp.expect_error(format($q$select public.business_admin_review_partner(%L, 'REJECTED')$q$, pg_temp.id('OA')), 'reason');
select public.business_admin_review_partner(pg_temp.id('OA'), 'APPROVED');
reset role;

select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_partner_apply(%L, '{"partner_type":"provider","category":"esim","commercial_model":"member_offer","offering_name":"Changed","country_codes":["PT"]}'::jsonb)$q$, pg_temp.id('OA')), 'already reviewed');
select pg_temp.check(public.business_partner_can_upload(pg_temp.id('OA')), 'approved partner may upload images');
select pg_temp.expect_error(format($q$select public.business_partner_save_offer(%L, null, '{"name":"Plan","category":"esim","description":"Ten gigabytes for travel.","destination_url":"http://insecure.example.org"}'::jsonb)$q$, pg_temp.id('OA')), 'https');
select pg_temp.expect_error(format($q$select public.business_partner_save_offer(%L, null, '{"name":"Plan","category":"esim","description":"Ten gigabytes for travel.","image_url":"/media/partner-offers/%s/%s.jpg"}'::jsonb)$q$, pg_temp.id('OA'), pg_temp.id('OX'), gen_random_uuid()), 'upload the image again');
select pg_temp.expect_error(format($q$select public.business_partner_save_offer(%L, null, '{"name":"Plan","category":"esim","description":"Ten gigabytes for travel.","price_cents":1500}'::jsonb)$q$, pg_temp.id('OA')), 'price and currency');
select pg_temp.expect_error(format($q$select public.business_partner_save_offer(%L, null, '{"name":"Plan","category":"esim","description":"Ten gigabytes for travel.","expires_at":"2020-01-01T00:00:00Z"}'::jsonb)$q$, pg_temp.id('OA')), 'expiry date');
select set_config('test.OF', (public.business_partner_save_offer(pg_temp.id('OA'), null, format(
  '{"name":"Travel eSIM","category":"esim","description":"Ten gigabytes for your first month.","price_cents":1500,"currency":"eur","discount_text":"10%% for HIMMIH members","country_codes":["PT"],"destination_url":"https://a.example.org/esim","image_url":"/media/partner-offers/%s/%s.webp"}',
  pg_temp.id('OA'), gen_random_uuid())::jsonb, true) ->> 'id'), false);
select pg_temp.check((select o ->> 'status' = 'PENDING_REVIEW' and o ->> 'currency' = 'EUR' from jsonb_array_elements(public.business_partner_list_offers(pg_temp.id('OA'))) o), 'offer submitted, currency normalised');
-- Resume is only for reviewed, paused offers.
select pg_temp.expect_error(format($q$select public.business_partner_offer_action(%L, %L, 'resume')$q$, pg_temp.id('OA'), pg_temp.id('OF')), 'cannot change');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_partner_offer_action(%L, %L, 'delete')$q$, pg_temp.id('OA'), pg_temp.id('OF')), 'not found');
reset role;

select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_admin_partner_queue() -> 'offers') = 1, 'offer in the queue');
select public.business_admin_review_offer(pg_temp.id('OF'), 'APPROVED');
select pg_temp.expect_error(format($q$select public.business_admin_review_offer(%L, 'APPROVED')$q$, pg_temp.id('OF')), 'not found');
reset role;

select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.business_partner_overview(pg_temp.id('OA')) -> 'offers' ->> 'live')::int = 1, 'offer live');
select public.business_partner_offer_action(pg_temp.id('OA'), pg_temp.id('OF'), 'pause');
select public.business_partner_offer_action(pg_temp.id('OA'), pg_temp.id('OF'), 'resume');
select pg_temp.check((public.business_partner_overview(pg_temp.id('OA')) -> 'offers' ->> 'live')::int = 1, 'paused and resumed');
-- Editing takes the offer out of publication until it is reviewed again.
select public.business_partner_save_offer(pg_temp.id('OA'), pg_temp.id('OF'), '{"name":"Travel eSIM 2","category":"esim","description":"Twenty gigabytes for your first month."}'::jsonb);
select pg_temp.check((public.business_partner_overview(pg_temp.id('OA')) -> 'offers' ->> 'live')::int = 0, 'edited offer unpublished');
select pg_temp.expect_error(format($q$select public.business_partner_offer_action(%L, %L, 'resume')$q$, pg_temp.id('OA'), pg_temp.id('OF')), 'cannot change');
reset role;

-- Suspending the partner pauses its approved offers.
select pg_temp.act('A'); set local role authenticated;
select public.business_partner_save_offer(pg_temp.id('OA'), pg_temp.id('OF'), '{"name":"Travel eSIM 2","category":"esim","description":"Twenty gigabytes for your first month."}'::jsonb, true);
reset role;
select pg_temp.act('S'); set local role authenticated;
select public.business_admin_review_offer(pg_temp.id('OF'), 'APPROVED');
select public.business_admin_review_partner(pg_temp.id('OA'), 'SUSPENDED', 'Complaints under review.');
reset role;
select pg_temp.check((select status from public.partner_offers where id = pg_temp.id('OF')) = 'PAUSED', 'suspension pauses offers');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_partner_offer_action(%L, %L, 'resume')$q$, pg_temp.id('OA'), pg_temp.id('OF')), 'cannot change');
select public.business_partner_offer_action(pg_temp.id('OA'), pg_temp.id('OF'), 'delete');
reset role;
select pg_temp.check((select count(*) from public.partner_offers where organization_id = pg_temp.id('OA')) = 0, 'offer deleted');
select pg_temp.check((select count(*) from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action like 'partners.%') >= 8, 'partner actions audited');

do $$ begin raise notice 'ALL ADS AND PARTNERS TESTS PASSED'; end $$;
rollback;
