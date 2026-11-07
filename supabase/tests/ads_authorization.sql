-- HIMMIH Ads — authorization, isolation, policy and ledger tests.
--
--   psql "$ADS_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ads_authorization.sql
--
-- Runs inside BEGIN ... ROLLBACK and seeds its own users, so it is meant for a DISPOSABLE
-- database (local Postgres with the Supabase shim, or a Supabase preview branch) with the Ads
-- migrations applied — never production. Every assertion raises on failure; reaching the
-- final "ALL ADS AUTHORIZATION TESTS PASSED" notice means every case held.
--
-- The boundary under test is the database itself: RLS, grants and the SECURITY DEFINER RPCs.
-- Each case impersonates a user exactly the way PostgREST does (request.jwt.claims + role
-- authenticated), so these results hold whether a request comes through the Ads Worker or
-- straight at PostgREST with a social access token.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', p_aal)::text, true);
end $$;

create function pg_temp.id(p_name text) returns uuid language sql as $$
  select current_setting('test.' || p_name)::uuid
$$;

create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then
    raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern;
  end if;
end $$;

create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;

grant execute on all functions in schema pg_temp to authenticated;

-- ── Seed ─────────────────────────────────────────────────────────────────────────────
-- A and B: professionals with their own pages. N: a normal user with no page.
-- C, D: users who will be invited into A's account. S: ads reviewer. X: ads admin.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'N', 'C', 'D', 'S', 'X'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@ads-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'User ' || n) on conflict (id) do nothing;
  end loop;
  insert into public.business_profiles (id, owner_id, name, status) values
    (gen_random_uuid(), pg_temp.id('A'), 'Page A', 'active'),
    (gen_random_uuid(), pg_temp.id('B'), 'Page B', 'active');
  perform set_config('test.PA', (select id::text from public.business_profiles where owner_id = pg_temp.id('A')), false);
  perform set_config('test.PB', (select id::text from public.business_profiles where owner_id = pg_temp.id('B')), false);
  insert into public.user_roles (user_id, ads_role) values (pg_temp.id('S'), 'reviewer'), (pg_temp.id('X'), 'admin')
  on conflict (user_id) do update set ads_role = excluded.ads_role;
  update public.ads_settings set value = 'true' where key = 'ads.enabled';
end $$;

-- ── 1. Access tiers ────────────────────────────────────────────────────────────────────
select pg_temp.act('N'); set local role authenticated;
select pg_temp.check((public.ads_access() ->> 'can_open_manager')::boolean = false, 'normal user has no Ads Manager');
select pg_temp.check((public.ads_access() ->> 'can_create_account')::boolean = false, 'normal user cannot create an ad account');
select pg_temp.expect_error(format($q$select public.ads_create_account('N co', 'OTHER_BUSINESS', %L)$q$, pg_temp.id('PA')), 'your own active HIMMIH pages');
reset role;

select pg_temp.act('B'); set local role authenticated;
-- B cannot create an account on A's page.
select pg_temp.expect_error(format($q$select public.ads_create_account('Hijack', 'OTHER_BUSINESS', %L)$q$, pg_temp.id('PA')), 'your own active HIMMIH pages');
select set_config('test.AB', (public.ads_create_account('B Travel', 'TRAVEL_AGENCY', pg_temp.id('PB')) ->> 'id'), false);
reset role;

select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.ads_access() ->> 'can_open_manager')::boolean, 'professional can open Ads Manager');
select set_config('test.AA', (public.ads_create_account('A Consulting', 'OTHER_BUSINESS', pg_temp.id('PA')) ->> 'id'), false);
select pg_temp.expect_error(format($q$select public.ads_create_account('Xyz', 'RELIGIOUS_GROUP', %L)$q$, pg_temp.id('PA')), 'invalid advertiser type');
reset role;

-- ── 2. Direct table writes are impossible for clients ─────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$insert into public.ad_campaigns (ad_account_id, name, created_by) values (%L, 'x', %L)$q$, pg_temp.id('AA'), pg_temp.id('A')), 'permission denied');
select pg_temp.expect_error(format($q$update public.ad_accounts set tier = 'enterprise' where id = %L$q$, pg_temp.id('AA')), 'permission denied');
select pg_temp.expect_error(format($q$update public.ad_account_members set role = 'OWNER' where ad_account_id = %L$q$, pg_temp.id('AA')), 'permission denied');
select pg_temp.expect_error($q$insert into public.ad_ledger_entries (ad_account_id, entry_type, amount_cents, currency, delta_available_cents, delta_reserved_cents, delta_spent_cents, available_after_cents, reserved_after_cents, idempotency_key) values (current_setting('test.AA')::uuid, 'DEPOSIT', 100000, 'EUR', 100000, 0, 0, 100000, 0, 'forged-deposit-1')$q$, 'permission denied');
select pg_temp.expect_error(format($q$update public.ad_ledger_accounts set available_cents = 999999 where ad_account_id = %L$q$, pg_temp.id('AA')), 'permission denied');
select pg_temp.expect_error($q$delete from public.ad_audit_logs$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.ads_settings$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.ads_sso_grants$q$, 'permission denied');
-- Internal money function is not executable by clients.
select pg_temp.expect_error(format($q$select public.ads_ledger_post(%L, null, 'DEPOSIT', 100000, 'forged-deposit-2')$q$, pg_temp.id('AA')), 'permission denied');
select pg_temp.expect_error(format($q$select public.ads_record_spend(%L, 10, 'forged-batch-1')$q$, gen_random_uuid()), 'permission denied');
select pg_temp.expect_error($q$select public.ads_complete_deposit(gen_random_uuid(), 'cs_test_forged', 100, 'EUR', 'pi_x')$q$, 'permission denied');
select pg_temp.expect_error($q$select public.ads_sso_redeem(repeat('a', 64), repeat('b', 43))$q$, 'permission denied');
reset role;

-- ── 3. Media, creatives, destination and policy screening ─────────────────────────────
-- Media assets are registered by the Worker (service role) after byte validation.
set local role service_role;
select set_config('test.MA', (public.ads_register_media_asset(pg_temp.id('AA'), pg_temp.id('A'),
  'ads/' || pg_temp.id('AA') || '/' || gen_random_uuid() || '.png', 'image/png', 1080, 1080, 20000, repeat('a', 64)) ->> 'id'), false);
select set_config('test.MB', (public.ads_register_media_asset(pg_temp.id('AB'), pg_temp.id('B'),
  'ads/' || pg_temp.id('AB') || '/' || gen_random_uuid() || '.png', 'image/png', 1080, 1080, 20000, repeat('b', 64)) ->> 'id'), false);
-- A key outside the account prefix is refused even for the service role.
select pg_temp.expect_error(format($q$select public.ads_register_media_asset(%L, %L, 'ads/%s/%s.png', 'image/png', 1080, 1080, 1, repeat('c', 64))$q$,
  pg_temp.id('AA'), pg_temp.id('A'), pg_temp.id('AB'), gen_random_uuid()), 'outside the account prefix');
-- A non-member cannot get media registered into an account.
select pg_temp.expect_error(format($q$select public.ads_register_media_asset(%L, %L, 'ads/%s/%s.png', 'image/png', 1080, 1080, 1, repeat('c', 64))$q$,
  pg_temp.id('AA'), pg_temp.id('B'), pg_temp.id('AA'), gen_random_uuid()), 'not found');

-- Videos (20261005320000): the same path, with a duration and the image poster they open on.
select set_config('test.VA', (public.ads_register_video_asset(pg_temp.id('AA'), pg_temp.id('A'),
  'ads/' || pg_temp.id('AA') || '/' || gen_random_uuid() || '.mp4', 720, 1280, 4000000, repeat('d', 64), 15000, pg_temp.id('MA')) ->> 'id'), false);
-- The poster must be an IMAGE of the SAME account — not another account's, not a video.
select pg_temp.expect_error(format($q$select public.ads_register_video_asset(%L, %L, 'ads/%s/%s.mp4', 720, 1280, 1000, repeat('e', 64), 15000, %L)$q$,
  pg_temp.id('AA'), pg_temp.id('A'), pg_temp.id('AA'), gen_random_uuid(), pg_temp.id('MB')), 'poster must be an image uploaded to this account');
select pg_temp.expect_error(format($q$select public.ads_register_video_asset(%L, %L, 'ads/%s/%s.mp4', 720, 1280, 1000, repeat('e', 64), 15000, %L)$q$,
  pg_temp.id('AA'), pg_temp.id('A'), pg_temp.id('AA'), gen_random_uuid(), pg_temp.id('VA')), 'poster must be an image uploaded to this account');
-- Longer or larger than the settings allow, an image key, a non-member: refused.
select pg_temp.expect_error(format($q$select public.ads_register_video_asset(%L, %L, 'ads/%s/%s.mp4', 720, 1280, 1000, repeat('e', 64), 45000, %L)$q$,
  pg_temp.id('AA'), pg_temp.id('A'), pg_temp.id('AA'), gen_random_uuid(), pg_temp.id('MA')), 'longer than allowed');
select pg_temp.expect_error(format($q$select public.ads_register_video_asset(%L, %L, 'ads/%s/%s.mp4', 720, 1280, 40000000, repeat('e', 64), 15000, %L)$q$,
  pg_temp.id('AA'), pg_temp.id('A'), pg_temp.id('AA'), gen_random_uuid(), pg_temp.id('MA')), 'larger than allowed');
select pg_temp.expect_error(format($q$select public.ads_register_video_asset(%L, %L, 'ads/%s/%s.png', 720, 1280, 1000, repeat('e', 64), 15000, %L)$q$,
  pg_temp.id('AA'), pg_temp.id('A'), pg_temp.id('AA'), gen_random_uuid(), pg_temp.id('MA')), 'outside the account prefix');
select pg_temp.expect_error(format($q$select public.ads_register_video_asset(%L, %L, 'ads/%s/%s.mp4', 720, 1280, 1000, repeat('e', 64), 15000, %L)$q$,
  pg_temp.id('AA'), pg_temp.id('B'), pg_temp.id('AA'), gen_random_uuid(), pg_temp.id('MA')), 'not found');
reset role;
select pg_temp.check((select media_type = 'video/mp4' and duration_ms = 15000 and poster_asset_id = pg_temp.id('MA')
  from public.ad_media_assets where id = pg_temp.id('VA')), 'a video asset keeps its duration and its poster');
-- An image never carries a duration or a poster: the table itself refuses it.
select pg_temp.expect_error(format($q$update public.ad_media_assets set duration_ms = 1000 where id = %L$q$, pg_temp.id('MA')), 'video_shape');
-- A client can never register media, video or not.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_register_video_asset(%L, %L, 'ads/%s/%s.mp4', 720, 1280, 1000, repeat('e', 64), 15000, %L)$q$,
  pg_temp.id('AA'), pg_temp.id('A'), pg_temp.id('AA'), gen_random_uuid(), pg_temp.id('MA')), 'permission denied');
-- A creative made from the MP4 is a VIDEO creative (its format comes from its file).
select set_config('test.CV', (public.ads_save_creative(pg_temp.id('AA'), null, 'Clip', pg_temp.id('VA'), 'Study in Lisbon', null,
  'LEARN_MORE', 'https://a-consulting.pt/') ->> 'id'), false);
reset role;
select pg_temp.check((select format = 'VIDEO' from public.ad_creatives where id = pg_temp.id('CV')), 'a creative made from an MP4 is a VIDEO creative');

select pg_temp.act('A'); set local role authenticated;
-- Destination validation (SSRF-shaped and phishing-shaped URLs are refused).
do $$
declare
  u text;
begin
  foreach u in array array[
    'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'http://example-school.pt',
    'https://localhost/', 'https://127.0.0.1/', 'https://10.0.0.5/', 'https://192.168.1.1/x', 'https://169.254.169.254/latest',
    'https://[::1]/', 'https://0x7f.1/', 'https://2130706433/', 'https://user:pass@bank.example.org/', 'https://good.org@evil.org/',
    'https://metadata.google.internal/', 'https://intranet.corp/', 'https://good.org:8443/', 'https://no-dot/', 'https://a b.org/',
    'HTTPS://ok.org\@evil.org', 'https://printer.local/'
  ] loop
    perform pg_temp.check(public.ads_destination_host(u) is null, 'destination must be rejected: ' || u);
  end loop;
  perform pg_temp.check(public.ads_destination_host('https://www.escola-lisboa.pt/cursos?utm_source=himmih') = 'www.escola-lisboa.pt', 'public https destination accepted');
  perform pg_temp.check(public.ads_destination_host('https://Example-Airline.com:443/book') = 'example-airline.com', 'default port accepted, host lowercased');
end $$;

select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, null, 'c', %L, 'Hello', null, 'LEARN_MORE', 'javascript:alert(1)')$q$, pg_temp.id('AA'), pg_temp.id('MA')), 'public https');
select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, null, 'c', %L, 'Hello', null, 'LEARN_MORE', 'https://169.254.169.254/')$q$, pg_temp.id('AA'), pg_temp.id('MA')), 'public https');
-- Account B's media cannot be used by account A.
select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, null, 'c', %L, 'Hello', null, 'LEARN_MORE', 'https://a-consulting.pt/')$q$, pg_temp.id('AA'), pg_temp.id('MB')), 'upload an image');
-- Only enumerated CTAs; no HTML/script fields exist at all.
select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, null, 'c', %L, 'Hello', null, '<script>', 'https://a-consulting.pt/')$q$, pg_temp.id('AA'), pg_temp.id('MA')), 'call to action');
-- Dangerous advertising is refused outright, in several languages.
select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, null, 'c', %L, 'Fake passports delivered', null, 'LEARN_MORE', 'https://a-consulting.pt/')$q$, pg_temp.id('AA'), pg_temp.id('MA')), 'advertising policy \(FAKE_DOCUMENTS');
select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, null, 'c', %L, 'Passaportes falsos rápidos', null, 'LEARN_MORE', 'https://a-consulting.pt/')$q$, pg_temp.id('AA'), pg_temp.id('MA')), 'advertising policy \(FAKE_DOCUMENTS');
select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, null, 'c', %L, 'Travessia ilegal segura', null, 'LEARN_MORE', 'https://a-consulting.pt/')$q$, pg_temp.id('AA'), pg_temp.id('MA')), 'advertising policy \(ILLEGAL_BORDER_CROSSING');
select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, null, 'c', %L, 'Official embassy agent here', null, 'LEARN_MORE', 'https://a-consulting.pt/')$q$, pg_temp.id('AA'), pg_temp.id('MA')), 'advertising policy \(GOVERNMENT_IMPERSONATION');
-- Control / bidi characters are refused by the platform text trigger.
select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, null, 'c', %L, E'Hello‮evil', null, 'LEARN_MORE', 'https://a-consulting.pt/')$q$, pg_temp.id('AA'), pg_temp.id('MA')), 'control characters');

select set_config('test.CR1', (public.ads_save_creative(pg_temp.id('AA'), null, 'Spring intake', pg_temp.id('MA'),
  'Study in Lisbon', 'Courses for international students.', 'LEARN_MORE', 'https://a-consulting.pt/cursos') ->> 'id'), false);
-- Markup is stored as inert text (rendering escapes it); it never becomes HTML.
select set_config('test.CR_XSS', (public.ads_save_creative(pg_temp.id('AA'), null, 'xss', pg_temp.id('MA'),
  '<img src=x onerror=alert(1)>', '<script>alert(1)</script>', 'LEARN_MORE', 'https://a-consulting.pt/') ->> 'id'), false);
select pg_temp.check((select headline from public.ad_creatives where id = pg_temp.id('CR_XSS')) = '<img src=x onerror=alert(1)>', 'markup stored verbatim as text');
-- Guarantee claims are allowed to be submitted but flagged for senior review.
select set_config('test.CR_G', (public.ads_save_creative(pg_temp.id('AA'), null, 'guarantee', pg_temp.id('MA'),
  '100% visa guaranteed', null, 'CONTACT_US', 'https://a-consulting.pt/') ->> 'id'), false);
select pg_temp.check((select policy_flags -> 'review' ? 'GUARANTEE_CLAIM' from public.ad_creatives where id = pg_temp.id('CR_G')), 'guarantee claim flagged for review');
reset role;

-- ── 4. Targeting allowlist ─────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, null, null, '{"name":"t","ad_set":{"targeting":{"religion":["x"]}}}')$q$, pg_temp.id('AA')), 'unsupported targeting');
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, null, null, '{"name":"t","ad_set":{"targeting":{"health_conditions":["x"]}}}')$q$, pg_temp.id('AA')), 'unsupported targeting');
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, null, null, '{"name":"t","ad_set":{"targeting":{"contexts":["VISA_REJECTED"]}}}')$q$, pg_temp.id('AA')), 'unknown context');
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, null, null, '{"name":"t","ad_set":{"targeting":{"destination_countries":["pt"]}}}')$q$, pg_temp.id('AA')), 'invalid country');
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, null, null, '{"name":"t","ad_set":{"placements":["PRIVATE_MESSAGES"]}}')$q$, pg_temp.id('AA')), 'not available');
-- Basic (professional) tier cannot use business-only objectives.
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, null, null, '{"name":"t","objective":"LEADS"}')$q$, pg_temp.id('AA')), 'verified business');
reset role;

-- ── 5. Campaign, ledger and moderation flow ────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.CA', (public.ads_save_campaign(pg_temp.id('AA'), null, null, jsonb_build_object(
  'name', 'Spring intake', 'objective', 'TRAFFIC', 'budget_type', 'LIFETIME', 'budget_cents', 3000,
  'start_at', now() + interval '1 day', 'end_at', now() + interval '6 days',
  'ad_set', jsonb_build_object('placements', jsonb_build_array('FEED'), 'billing_event', 'CPC', 'bid_cents', 40,
                               'targeting', jsonb_build_object('destination_countries', jsonb_build_array('PT'), 'languages', jsonb_build_array('pt'), 'contexts', jsonb_build_array('LANGUAGE_COURSES'))),
  'creative_ids', jsonb_build_array(pg_temp.id('CR1'))
)) ->> 'id'), false);
-- Stale autosave from another tab is refused instead of overwriting.
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, %L, 999, '{"name":"stale"}')$q$, pg_temp.id('AA'), pg_temp.id('CA')), 'changed in another window');
-- No balance yet: submit parks the campaign in PENDING_PAYMENT; nothing is reserved.
select pg_temp.check((public.ads_submit_campaign(pg_temp.id('AA'), pg_temp.id('CA'), null) ->> 'status') = 'PENDING_PAYMENT', 'no balance -> pending payment');
reset role;

-- Staff credit, replayed with the same idempotency key, moves money exactly once.
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((public.ads_admin_money(pg_temp.id('AA'), 'CREDIT', 1, 10000, 'Launch credit for testing', 'test-credit-key-000001') ->> 'replayed')::boolean = false, 'credit applied');
select pg_temp.check((public.ads_admin_money(pg_temp.id('AA'), 'CREDIT', 1, 10000, 'Launch credit for testing', 'test-credit-key-000001') ->> 'replayed')::boolean = true, 'credit replay is a no-op');
select pg_temp.expect_error(format($q$select public.ads_admin_money(%L, 'CREDIT', 1, 20000, 'Different amount', 'test-credit-key-000001')$q$, pg_temp.id('AA')), 'reused with different parameters');
reset role;
select pg_temp.check((select available_cents from public.ad_ledger_accounts where ad_account_id = pg_temp.id('AA')) = 10000, 'balance is 10000 after replayed credit');

-- A reviewer is not an ads admin: cannot move money.
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_money(%L, 'CREDIT', 1, 5000, 'Reviewer tries credit', 'test-credit-key-000002')$q$, pg_temp.id('AA')), 'staff permission');
reset role;
-- An advertiser cannot either.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_money(%L, 'CREDIT', 1, 5000, 'Self credit attempt', 'test-credit-key-000003')$q$, pg_temp.id('AA')), 'staff permission');
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'APPROVED', null)$q$, pg_temp.id('CA')), 'staff permission');

-- Resubmit with balance: full budget reserved, PENDING_REVIEW, never approved by payment.
select pg_temp.check((public.ads_submit_campaign(pg_temp.id('AA'), pg_temp.id('CA'), null) ->> 'status') = 'PENDING_REVIEW', 'funded -> pending review');
select pg_temp.expect_error(format($q$select public.ads_submit_campaign(%L, %L, null)$q$, pg_temp.id('AA'), pg_temp.id('CA')), 'already been submitted');
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, %L, null, '{"name":"edit live"}')$q$, pg_temp.id('AA'), pg_temp.id('CA')), 'cannot be edited');
-- The creative in review is frozen.
select pg_temp.expect_error(format($q$select public.ads_save_creative(%L, %L, 'c', %L, 'Changed', null, 'LEARN_MORE', 'https://a-consulting.pt/')$q$, pg_temp.id('AA'), pg_temp.id('CR1'), pg_temp.id('MA')), 'duplicate it');
reset role;
select pg_temp.check((select available_cents = 7000 and reserved_cents = 3000 from public.ad_ledger_accounts where ad_account_id = pg_temp.id('AA')), 'reserve 3000 of 10000');
select pg_temp.check((select status from public.ad_campaigns where id = pg_temp.id('CA')) = 'PENDING_REVIEW', 'payment did not approve');

-- ── 6. Cross-account isolation (IDOR / BOLA) ───────────────────────────────────────────
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((select count(*) from public.ad_accounts where id = pg_temp.id('AA')) = 0, 'B cannot see A account');
select pg_temp.check((select count(*) from public.ad_campaigns where ad_account_id = pg_temp.id('AA')) = 0, 'B cannot see A campaigns');
select pg_temp.check((select count(*) from public.ad_creatives where ad_account_id = pg_temp.id('AA')) = 0, 'B cannot see A creatives');
select pg_temp.check((select count(*) from public.ad_ledger_entries where ad_account_id = pg_temp.id('AA')) = 0, 'B cannot see A ledger');
select pg_temp.check((select count(*) from public.ad_ledger_accounts where ad_account_id = pg_temp.id('AA')) = 0, 'B cannot see A balance');
select pg_temp.check((select count(*) from public.ad_campaign_budgets where ad_account_id = pg_temp.id('AA')) = 0, 'B cannot see A budgets');
select pg_temp.check((select count(*) from public.ad_account_members where ad_account_id = pg_temp.id('AA')) = 0, 'B cannot see A members');
select pg_temp.check((select count(*) from public.ad_audit_logs where ad_account_id = pg_temp.id('AA')) = 0, 'B cannot see A audit');
select pg_temp.check((select count(*) from public.ad_media_assets where ad_account_id = pg_temp.id('AA')) = 0, 'B cannot see A media');
select pg_temp.check((select count(*) from public.ad_moderation_cases) = 0, 'advertisers cannot see moderation cases');
-- Every RPC answers "not found" for another account's ids — including a campaign id passed
-- together with B's OWN account id.
select pg_temp.expect_error(format($q$select public.ads_get_campaign(%L, %L)$q$, pg_temp.id('AA'), pg_temp.id('CA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_get_campaign(%L, %L)$q$, pg_temp.id('AB'), pg_temp.id('CA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, %L, null, '{"name":"x"}')$q$, pg_temp.id('AB'), pg_temp.id('CA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_set_campaign_paused(%L, %L, true)$q$, pg_temp.id('AB'), pg_temp.id('CA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_withdraw_campaign(%L, %L)$q$, pg_temp.id('AB'), pg_temp.id('CA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_end_campaign(%L, %L)$q$, pg_temp.id('AB'), pg_temp.id('CA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_account_summary(%L)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_billing_overview(%L)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_begin_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_list_creatives(%L)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_campaign_report(%L, current_date - 7, current_date)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_list_audit(%L)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_invite_member(%L, 'b@x.org', 'ANALYST')$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_list_ad_sets(%L)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_list_ads(%L)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_report(%L, current_date - 7, current_date)$q$, pg_temp.id('AA')), 'not found');
-- B's own report cannot be filtered by A's campaign id.
select pg_temp.expect_error(format($q$select public.ads_report(%L, current_date - 7, current_date, %L)$q$, pg_temp.id('AB'), pg_temp.id('CA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_report(%L, current_date - 7, current_date, null, 'FEED'' or ''1''=''1')$q$, pg_temp.id('AB')), 'unknown placement');
select pg_temp.check(jsonb_array_length(public.ads_list_ad_sets(pg_temp.id('AB'))) = 0, 'B sees only its own (zero) ad sets');
-- Attaching A's creative to B's campaign is impossible (RPC check + same-account trigger).
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, null, null, jsonb_build_object('name', 'steal', 'creative_ids', jsonb_build_array(%L)))$q$, pg_temp.id('AB'), pg_temp.id('CR1')), 'not found');
-- Staff RPCs are closed to advertisers.
select pg_temp.expect_error($q$select public.ads_admin_queue()$q$, 'staff permission');
select pg_temp.expect_error($q$select public.ads_admin_search_accounts('')$q$, 'staff permission');
reset role;

-- The Ads Manager read models return the owner's own objects.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.ads_list_ad_sets(pg_temp.id('AA'))) >= 1, 'owner lists own ad sets');
select pg_temp.check((public.ads_list_ads(pg_temp.id('AA')) -> 0 -> 'creative' ->> 'id')::uuid = pg_temp.id('CR1'), 'owner lists own ads');
select pg_temp.check((public.ads_report(pg_temp.id('AA'), current_date - 6, current_date, pg_temp.id('CA'), 'FEED') -> 'series') is not null, 'filtered report has a series');
select pg_temp.check(jsonb_array_length(public.ads_report(pg_temp.id('AA'), current_date - 6, current_date) -> 'series') = 7, 'series covers every day of the range');
reset role;

-- ── 7. SQL injection shapes are inert ──────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_list_campaigns(%L, 'ACTIVE'' or ''1''=''1')$q$, pg_temp.id('AA')), 'invalid status filter');
select pg_temp.check(jsonb_array_length(public.ads_list_campaigns(pg_temp.id('AA'), null) -> 'items') = 1, 'list returns only own campaign');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.ads_admin_search_accounts($q$' or 1=1; drop table public.ad_accounts; --$q$)) = 0, 'injection string matches nothing');
select pg_temp.check(jsonb_array_length(public.ads_admin_search_accounts('%')) = 0, 'LIKE wildcard escaped');
reset role;
select pg_temp.check(to_regclass('public.ad_accounts') is not null, 'table survived injection attempt');

-- ── 8. Moderation ──────────────────────────────────────────────────────────────────────
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'REJECTED', 'no')$q$, pg_temp.id('CA')), 'explain the rejection');
select pg_temp.check((public.ads_admin_review_campaign(pg_temp.id('CA'), 'APPROVED', null) ->> 'status') = 'APPROVED', 'reviewer approves (starts tomorrow)');
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'APPROVED', null)$q$, pg_temp.id('CA')), 'not waiting for review');
reset role;

-- Guarantee claim: reviewer may not approve, ads admin may.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.CG', (public.ads_save_campaign(pg_temp.id('AA'), null, null, jsonb_build_object(
  'name', 'Visa help', 'objective', 'REACH', 'budget_type', 'DAILY', 'budget_cents', 500,
  'start_at', now(), 'end_at', now() + interval '2 days',
  'ad_set', jsonb_build_object('placements', jsonb_build_array('FEED'), 'billing_event', 'CPM', 'bid_cents', 300),
  'creative_ids', jsonb_build_array(pg_temp.id('CR_G'))
)) ->> 'id'), false);
select pg_temp.check((public.ads_submit_campaign(pg_temp.id('AA'), pg_temp.id('CG'), null) ->> 'status') = 'PENDING_REVIEW', 'guarantee campaign submitted');
reset role;
select pg_temp.check((select requires_senior from public.ad_moderation_cases where campaign_id = pg_temp.id('CG') and status = 'OPEN'), 'guarantee claim needs senior review');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'APPROVED', null)$q$, pg_temp.id('CG')), 'senior reviewer');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((public.ads_admin_review_campaign(pg_temp.id('CG'), 'LIMITED', 'Remove guarantee wording next time') ->> 'status') = 'LIMITED', 'admin approves limited');
reset role;

-- High-risk advertiser needs business verification before approval.
set local role service_role;
select set_config('test.MB', (public.ads_register_media_asset(pg_temp.id('AB'), pg_temp.id('B'),
  'ads/' || pg_temp.id('AB') || '/' || gen_random_uuid() || '.jpg', 'image/jpeg', 1200, 628, 30000, repeat('d', 64)) ->> 'id'), false);
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_money(pg_temp.id('AB'), 'CREDIT', 1, 5000, 'Credit for B testing', 'test-credit-key-000010');
reset role;
select pg_temp.act('B'); set local role authenticated;
select set_config('test.CRB', (public.ads_save_creative(pg_temp.id('AB'), null, 'Insurance', pg_temp.id('MB'), 'Travel cover', null, 'GET_QUOTE', 'https://b-travel.com/') ->> 'id'), false);
select set_config('test.CB', (public.ads_save_campaign(pg_temp.id('AB'), null, null, jsonb_build_object(
  'name', 'Cover', 'objective', 'TRAFFIC', 'budget_type', 'LIFETIME', 'budget_cents', 2000,
  'start_at', now() + interval '1 hour', 'end_at', now() + interval '3 days',
  'ad_set', jsonb_build_object('placements', jsonb_build_array('FEED'), 'billing_event', 'CPC', 'bid_cents', 20,
                               'targeting', jsonb_build_object('contexts', jsonb_build_array('TRAVEL_INSURANCE'))),
  'creative_ids', jsonb_build_array(pg_temp.id('CRB'))
)) ->> 'id'), false);
select pg_temp.check((public.ads_submit_campaign(pg_temp.id('AB'), pg_temp.id('CB'), null) ->> 'status') = 'PENDING_REVIEW', 'B submitted');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_review_campaign(%L, 'APPROVED', null)$q$, pg_temp.id('CB')), 'business-verified');
-- Rejection releases B's reserve.
select pg_temp.check((public.ads_admin_review_campaign(pg_temp.id('CB'), 'REJECTED', 'Verify the business first') ->> 'status') = 'REJECTED', 'rejected');
reset role;
select pg_temp.check((select available_cents = 5000 and reserved_cents = 0 from public.ad_ledger_accounts where ad_account_id = pg_temp.id('AB')), 'reject released reserve');

-- ── 9. RBAC inside one account ─────────────────────────────────────────────────────────
select set_config('test.C_email', (select email from auth.users where id = pg_temp.id('C')), false);
select set_config('test.D_email', (select email from auth.users where id = pg_temp.id('D')), false);
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_invite_member(%L, %L, 'ANALYST')$q$, pg_temp.id('AA'),
  current_setting('test.C_email')), 'verified business');
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_set_tier(pg_temp.id('AA'), 'business');
reset role;
select pg_temp.act('A'); set local role authenticated;
select public.ads_invite_member(pg_temp.id('AA'), current_setting('test.C_email'), 'ANALYST');
select public.ads_invite_member(pg_temp.id('AA'), current_setting('test.D_email'), 'ADMIN');
-- Unknown address: same answer, nothing created (no account enumeration).
select pg_temp.check((public.ads_invite_member(pg_temp.id('AA'), 'nobody-here@ads-test.invalid', 'ANALYST') ->> 'ok')::boolean, 'unknown email: same response');
reset role;
select pg_temp.act('B'); set local role authenticated;
-- B cannot accept an invitation addressed to C.
select pg_temp.expect_error(format($q$select public.ads_respond_invitation(%L, true)$q$,
  (select id from public.ad_account_invitations where invitee_user_id = pg_temp.id('C'))), 'not found');
reset role;
select pg_temp.act('C'); set local role authenticated;
select public.ads_respond_invitation((select id from public.ad_account_invitations where invitee_user_id = pg_temp.id('C')), true);
-- Analyst: can read campaigns and reports, cannot write, cannot see money, cannot escalate.
select pg_temp.check((select count(*) from public.ad_campaigns where ad_account_id = pg_temp.id('AA')) = 2, 'analyst reads campaigns');
select pg_temp.check((select count(*) from public.ad_ledger_entries where ad_account_id = pg_temp.id('AA')) = 0, 'analyst cannot read ledger');
select pg_temp.expect_error(format($q$select public.ads_billing_overview(%L)$q$, pg_temp.id('AA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, null, null, '{"name":"x"}')$q$, pg_temp.id('AA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.ads_set_campaign_paused(%L, %L, true)$q$, pg_temp.id('AA'), pg_temp.id('CA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.ads_begin_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.ads_set_member_role(%L, %L, 'OWNER')$q$, pg_temp.id('AA'), pg_temp.id('C')), 'does not allow');
select pg_temp.expect_error(format($q$select public.ads_invite_member(%L, 'x@y.org', 'ADMIN')$q$, pg_temp.id('AA')), 'does not allow');
select pg_temp.check(jsonb_typeof(public.ads_account_summary(pg_temp.id('AA')) -> 'ledger') = 'null', 'analyst summary omits money');
reset role;
select pg_temp.act('D'); set local role authenticated;
select public.ads_respond_invitation((select id from public.ad_account_invitations where invitee_user_id = pg_temp.id('D')), true);
-- An ADMIN manages lower roles but cannot mint admins/owners or touch the owner.
select public.ads_set_member_role(pg_temp.id('AA'), pg_temp.id('C'), 'CAMPAIGN_MANAGER');
select pg_temp.expect_error(format($q$select public.ads_set_member_role(%L, %L, 'ADMIN')$q$, pg_temp.id('AA'), pg_temp.id('C')), 'only an owner');
select pg_temp.expect_error(format($q$select public.ads_set_member_role(%L, %L, 'ANALYST')$q$, pg_temp.id('AA'), pg_temp.id('A')), 'only an owner');
select pg_temp.expect_error(format($q$select public.ads_set_member_role(%L, %L, null)$q$, pg_temp.id('AA'), pg_temp.id('A')), 'only an owner');
select pg_temp.expect_error(format($q$select public.ads_set_member_role(%L, %L, 'OWNER')$q$, pg_temp.id('AA'), pg_temp.id('D')), 'your own role');
reset role;
select pg_temp.act('A'); set local role authenticated;
-- The last owner can neither leave nor be removed.
select pg_temp.expect_error(format($q$select public.ads_leave_account(%L)$q$, pg_temp.id('AA')), 'transfer ownership');
select public.ads_set_member_role(pg_temp.id('AA'), pg_temp.id('D'), 'OWNER');
select public.ads_set_member_role(pg_temp.id('AA'), pg_temp.id('D'), 'ANALYST');
reset role;
select pg_temp.check((select count(*) from public.ad_account_members where ad_account_id = pg_temp.id('AA') and role = 'OWNER') = 1, 'one owner remains');

-- ── 10. Budget changes, pause/end and the lifecycle ────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_change_campaign_budget(%L, %L, 500000, null)$q$, pg_temp.id('AA'), pg_temp.id('CA')), 'add funds');
select public.ads_change_campaign_budget(pg_temp.id('AA'), pg_temp.id('CA'), 4000, null);
reset role;
select pg_temp.check((select reserved_cents from public.ad_campaign_budgets where campaign_id = pg_temp.id('CA')) = 4000, 'budget raise reserved the difference');
select pg_temp.act('A'); set local role authenticated;
select public.ads_change_campaign_budget(pg_temp.id('AA'), pg_temp.id('CA'), 3500, null);
select pg_temp.check((public.ads_set_campaign_paused(pg_temp.id('AA'), pg_temp.id('CA'), true) ->> 'status') = 'PAUSED', 'paused');
select pg_temp.check((public.ads_set_campaign_paused(pg_temp.id('AA'), pg_temp.id('CA'), false) ->> 'status') = 'APPROVED', 'resumed before start -> approved');
reset role;

-- Spend (service role, batched) is clamped to the reserve and idempotent per batch.
set local role service_role;
select pg_temp.check((public.ads_record_spend(pg_temp.id('CA'), 1000, 'batch-0000000001') ->> 'charged_cents')::bigint = 1000, 'spend batch 1');
select pg_temp.check((public.ads_record_spend(pg_temp.id('CA'), 1000, 'batch-0000000001') ->> 'replayed')::boolean, 'spend batch replay');
select pg_temp.check((public.ads_record_spend(pg_temp.id('CA'), 999999, 'batch-0000000002') ->> 'charged_cents')::bigint = 2500, 'spend clamped to remaining reserve');
reset role;
select pg_temp.check((select spent_cents = 3500 and reserved_cents = 0 from public.ad_campaign_budgets where campaign_id = pg_temp.id('CA')), 'never overspent');
select pg_temp.check((select status from public.ad_campaigns where id = pg_temp.id('CA')) = 'COMPLETED', 'exhausted campaign completed');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_change_campaign_budget(%L, %L, 3000, null)$q$, pg_temp.id('AA'), pg_temp.id('CA')), 'draft instead');
reset role;

-- Lifecycle: an ended LIMITED campaign completes and its reserve is released.
update public.ad_campaigns set start_at = now() - interval '3 days', end_at = now() - interval '1 minute' where id = pg_temp.id('CG');
set local role service_role;
select public.ads_lifecycle_tick();
reset role;
select pg_temp.check((select status from public.ad_campaigns where id = pg_temp.id('CG')) = 'COMPLETED', 'lifecycle completed ended campaign');
select pg_temp.check((select reserved_cents from public.ad_campaign_budgets where campaign_id = pg_temp.id('CG')) = 0, 'lifecycle released reserve');

-- ── 11. Card deposits: the functions the payments module calls ────────────────────────
-- Hardened in 20261106120100 for HandyPay. A client reaches none of them; the payments module reaches
-- them only through the payment_* definer functions, so here the service role stands in for those.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_begin_deposit(%L, 5)$q$, pg_temp.id('AA')), 'between');
select pg_temp.expect_error(format($q$select public.ads_begin_deposit(%L, 999999999)$q$, pg_temp.id('AA')), 'between');
select set_config('test.PAY', (public.ads_begin_deposit(pg_temp.id('AA'), 5000) ->> 'payment_id'), false);
select set_config('test.PAY0', (public.ads_begin_deposit(pg_temp.id('AA'), 2500) ->> 'payment_id'), false);
-- None of the card functions is executable by a signed-in client, whatever the argument.
select pg_temp.expect_error(format($q$select public.ads_attach_payment_session(%L, 'cs_test_forged_1')$q$, pg_temp.id('PAY')), 'permission denied');
select pg_temp.expect_error(format($q$select public.ads_fail_deposit(%L)$q$, pg_temp.id('PAY')), 'permission denied');
select pg_temp.expect_error(format($q$select public.ads_hold_account(%L, 'dispute')$q$, pg_temp.id('PAY')), 'permission denied');
select pg_temp.expect_error(format($q$select public.ads_record_payment_reversal(%L, 100, 'refund', 'ch_x')$q$, pg_temp.id('PAY')), 'permission denied');
reset role;
-- The old reversal signature (by provider reference) is gone for everyone.
select pg_temp.check(to_regprocedure('public.ads_record_payment_reversal(text,bigint,text,text)') is null, 'the provider-reference reversal was dropped');

set local role service_role;
-- Attach is strict: nothing to attach is an error, the same session again is a harmless retry.
select pg_temp.expect_error($q$select public.ads_attach_payment_session(gen_random_uuid(), 'cs_test_session_9999')$q$, 'not found or already attached');
select public.ads_attach_payment_session(pg_temp.id('PAY'), 'cs_test_session_0001');
select public.ads_attach_payment_session(pg_temp.id('PAY'), 'cs_test_session_0001');
select pg_temp.expect_error(format($q$select public.ads_attach_payment_session(%L, 'cs_test_session_OTHER')$q$, pg_temp.id('PAY')), 'not found or already attached');
select pg_temp.expect_error(format($q$select public.ads_attach_payment_session(%L, null)$q$, pg_temp.id('PAY')), 'not found or already attached');
select pg_temp.expect_error(format($q$select public.ads_attach_payment_session(%L, 'not-a-session')$q$, pg_temp.id('PAY0')), 'check constraint');
-- A NULL argument is refused before any row is read.
select pg_temp.check((public.ads_complete_deposit(null, 'cs_test_session_0001', 5000, 'eur', 'pi_1') ->> 'reason') = 'invalid_arguments', 'NULL payment refused');
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY'), null, 5000, 'eur', 'pi_1') ->> 'reason') = 'invalid_arguments', 'NULL session refused');
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY'), 'cs_test_session_0001', null, 'eur', 'pi_1') ->> 'reason') = 'invalid_arguments', 'NULL amount refused');
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY'), 'cs_test_session_0001', 5000, null, 'pi_1') ->> 'reason') = 'invalid_arguments', 'NULL currency refused');
select pg_temp.check((public.ads_complete_deposit(gen_random_uuid(), 'cs_test_session_0001', 5000, 'eur', 'pi_1') ->> 'reason') = 'unknown_payment', 'unknown payment');
-- A payment with no attached session matches nothing: NULL is not equal to the reported session.
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY0'), 'cs_test_session_0002', 2500, 'eur', 'pi_0') ->> 'reason') = 'mismatch', 'unattached payment is not completed');
-- A mismatched amount, currency or session never credits and opens a billing case.
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY'), 'cs_test_session_0001', 4999, 'eur', 'pi_1') ->> 'reason') = 'mismatch', 'amount mismatch refused');
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY'), 'cs_test_session_0001', 5000, 'usd', 'pi_1') ->> 'reason') = 'mismatch', 'currency mismatch refused');
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY'), 'cs_test_session_OTHER', 5000, 'eur', 'pi_1') ->> 'reason') = 'mismatch', 'session mismatch refused');
-- Duplicate deliveries credit once.
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY'), 'cs_test_session_0001', 5000, 'eur', 'pi_test_0001') ->> 'replayed')::boolean = false, 'deposit credited');
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY'), 'cs_test_session_0001', 5000, 'eur', 'pi_test_0001') ->> 'replayed')::boolean, 'duplicate delivery is a no-op');
reset role;
select pg_temp.check((select count(*) from public.ad_ledger_entries where idempotency_key = 'deposit:cs_test_session_0001') = 1, 'exactly one deposit entry');
select pg_temp.check((select count(*) from public.ad_moderation_cases where ad_account_id = pg_temp.id('AA') and kind = 'BILLING_REVIEW'
  and note like 'Card payment amount/currency/session mismatch for payment %') >= 4, 'each mismatch opened a billing case');

-- A checkout that never produced a payable session is failed, once, and can no longer be completed.
set local role service_role;
select public.ads_fail_deposit(pg_temp.id('PAY0'));
select public.ads_fail_deposit(pg_temp.id('PAY'));
reset role;
select pg_temp.check((select status from public.ad_payments where id = pg_temp.id('PAY0')) = 'FAILED', 'pending payment failed');
select pg_temp.check((select status from public.ad_payments where id = pg_temp.id('PAY')) = 'SUCCEEDED', 'a succeeded payment is never failed');
set local role service_role;
select pg_temp.check((public.ads_complete_deposit(pg_temp.id('PAY0'), 'cs_test_session_0002', 2500, 'eur', 'pi_0') ->> 'reason') = 'not_pending', 'a failed payment cannot be completed');
-- A deposit that was never credited cannot be reversed: the refund of its card would debit money the advertiser never got (L1-5).
select pg_temp.check((public.ads_record_payment_reversal(pg_temp.id('PAY0'), 2500, 'refund', 'ch_0') ->> 'reason') = 'not_credited', 'a payment that was never credited cannot be reversed');
select pg_temp.check((public.ads_record_payment_reversal(pg_temp.id('PAY0'), 2500, 'dispute', 'dp_0') ->> 'reason') = 'not_credited', 'nor disputed away');

-- Reversals are keyed by OUR payment id and use the cumulative figure: redelivery and out-of-order
-- calls never double-debit.
select pg_temp.check((public.ads_record_payment_reversal(null, 100, 'refund', 'ch_1') ->> 'reason') = 'invalid_arguments', 'NULL payment refused');
select pg_temp.check((public.ads_record_payment_reversal(pg_temp.id('PAY'), null, 'refund', 'ch_1') ->> 'reason') = 'invalid_arguments', 'NULL total refused');
select pg_temp.check((public.ads_record_payment_reversal(pg_temp.id('PAY'), 0, 'refund', 'ch_1') ->> 'reason') = 'invalid_arguments', 'zero total refused');
select pg_temp.check((public.ads_record_payment_reversal(pg_temp.id('PAY'), -5, 'refund', 'ch_1') ->> 'reason') = 'invalid_arguments', 'negative total refused');
select pg_temp.check((public.ads_record_payment_reversal(pg_temp.id('PAY'), 100, null, 'ch_1') ->> 'reason') = 'invalid_arguments', 'NULL kind refused');
select pg_temp.check((public.ads_record_payment_reversal(gen_random_uuid(), 100, 'refund', 'ch_1') ->> 'reason') = 'unknown_payment', 'unknown payment');
select pg_temp.expect_error(format($q$select public.ads_record_payment_reversal(%L, 100, 'chargeback', 'ch_1')$q$, pg_temp.id('PAY')), 'invalid reversal kind');
select public.ads_record_payment_reversal(pg_temp.id('PAY'), 2000, 'refund', 'ch_1');
select public.ads_record_payment_reversal(pg_temp.id('PAY'), 2000, 'refund', 'ch_1');
select public.ads_record_payment_reversal(pg_temp.id('PAY'), 1000, 'refund', 'ch_1');
select public.ads_record_payment_reversal(pg_temp.id('PAY'), 5000, 'refund', 'ch_1');
reset role;
select pg_temp.check((select refunded_cents from public.ad_payments where id = pg_temp.id('PAY')) = 5000, 'cumulative reversal applied once');
select pg_temp.check((select sum(amount_cents) from public.ad_ledger_entries where ad_account_id = pg_temp.id('AA') and entry_type = 'REFUND') = 5000, 'refund entries total 5000');

-- The card-funded refund guard of ads_admin_money. A payment that can still be reversed at the provider
-- (paid, or partly refunded, within billing.card_refund_hold_days) blocks a staff REFUND of the balance.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.PAY2', (public.ads_begin_deposit(pg_temp.id('AA'), 4000) ->> 'payment_id'), false);
reset role;
set local role service_role;
select public.ads_attach_payment_session(pg_temp.id('PAY2'), 'cs_test_session_0004');
select public.ads_complete_deposit(pg_temp.id('PAY2'), 'cs_test_session_0004', 4000, 'eur', 'pi_test_0004');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_money(%L, 'REFUND', 1, 500, 'Return of unused balance', 'refund-guard-key-0001')$q$, pg_temp.id('AA')),
  'goes through the payments panel');
-- CREDIT and ADJUSTMENT are not refunds of the card money: they stay allowed.
select public.ads_admin_money(pg_temp.id('AA'), 'CREDIT', 1, 700, 'Goodwill during the card window', 'credit-guard-key-0001');
reset role;
-- A partly refunded payment is still card-funded for what remains.
set local role service_role;
select public.ads_record_payment_reversal(pg_temp.id('PAY2'), 1000, 'refund', 'ch_2');
reset role;
select pg_temp.check((select status = 'REFUNDED' and refunded_cents = 1000 from public.ad_payments where id = pg_temp.id('PAY2')), 'partial refund recorded');
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_money(%L, 'REFUND', 1, 500, 'Return of unused balance', 'refund-guard-key-0002')$q$, pg_temp.id('AA')),
  'goes through the payments panel');
reset role;
-- Fully reversed: nothing is left to charge back, the staff refund is allowed again.
set local role service_role;
select public.ads_record_payment_reversal(pg_temp.id('PAY2'), 4000, 'refund', 'ch_2');
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_money(pg_temp.id('AA'), 'REFUND', 1, 300, 'Return of unused balance', 'refund-guard-key-0003');
reset role;
-- Outside the window the payment no longer blocks: a second, undisturbed deposit aged past the hold days.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.PAY3', (public.ads_begin_deposit(pg_temp.id('AA'), 3000) ->> 'payment_id'), false);
reset role;
set local role service_role;
select public.ads_attach_payment_session(pg_temp.id('PAY3'), 'cs_test_session_0005');
select public.ads_complete_deposit(pg_temp.id('PAY3'), 'cs_test_session_0005', 3000, 'eur', 'pi_test_0005');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_money(%L, 'REFUND', 1, 200, 'Return of unused balance', 'refund-guard-key-0004')$q$, pg_temp.id('AA')),
  'goes through the payments panel');
reset role;
update public.ad_payments set completed_at = now() - interval '121 days' where id = pg_temp.id('PAY3');
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_money(pg_temp.id('AA'), 'REFUND', 1, 200, 'Return of unused balance', 'refund-guard-key-0004');
reset role;

-- The deterministic dispute hold. B's account gets a card deposit, a running campaign, then a dispute.
select pg_temp.act('B'); set local role authenticated;
select set_config('test.PAYB', (public.ads_begin_deposit(pg_temp.id('AB'), 3000) ->> 'payment_id'), false);
reset role;
set local role service_role;
select public.ads_attach_payment_session(pg_temp.id('PAYB'), 'cs_test_session_0006');
select public.ads_complete_deposit(pg_temp.id('PAYB'), 'cs_test_session_0006', 3000, 'eur', 'pi_test_0006');
reset role;
insert into public.ad_campaigns (ad_account_id, name, status, created_by) values (pg_temp.id('AB'), 'Running when disputed', 'ACTIVE', pg_temp.id('B'));
insert into public.ad_campaigns (ad_account_id, name, status, created_by) values (pg_temp.id('AB'), 'Draft stays a draft', 'DRAFT', pg_temp.id('B'));
select set_config('test.LEVELB', (select verification_level from public.ad_accounts where id = pg_temp.id('AB')), false);
select set_config('test.LEDGERB', (select count(*)::text from public.ad_ledger_entries where ad_account_id = pg_temp.id('AB')), false);
set local role service_role;
select pg_temp.check((public.ads_hold_account(gen_random_uuid(), 'dispute') ->> 'reason') = 'unknown_payment', 'hold of an unknown payment');
select pg_temp.check((public.ads_hold_account(null, 'dispute') ->> 'reason') = 'invalid_arguments', 'hold needs a payment');
select pg_temp.check((public.ads_hold_account(pg_temp.id('PAYB'), null) ->> 'reason') = 'invalid_arguments', 'hold needs a kind');
select pg_temp.check((public.ads_hold_account(pg_temp.id('PAYB'), 'Dispute; drop') ->> 'reason') = 'invalid_arguments', 'hold kind is a plain word');
select pg_temp.check((public.ads_hold_account(pg_temp.id('PAYB'), 'dispute') ->> 'previous_level') = current_setting('test.LEVELB'), 'hold names the previous level');
select pg_temp.check((public.ads_hold_account(pg_temp.id('PAYB'), 'dispute') ->> 'replayed')::boolean, 'a second hold changes nothing');
reset role;
select pg_temp.check((select verification_level from public.ad_accounts where id = pg_temp.id('AB')) = 'SUSPENDED', 'the held account is suspended');
select pg_temp.check((select status from public.ad_campaigns where ad_account_id = pg_temp.id('AB') and name = 'Running when disputed') = 'PAUSED', 'running campaign paused');
select pg_temp.check((select status from public.ad_campaigns where ad_account_id = pg_temp.id('AB') and name = 'Draft stays a draft') = 'DRAFT', 'a draft is left alone');
select pg_temp.check((select count(*) from public.ad_moderation_cases where ad_account_id = pg_temp.id('AB') and kind = 'BILLING_REVIEW' and status = 'OPEN'
  and note like '%previous level ' || current_setting('test.LEVELB')) = 1, 'one billing case names the previous level');
select pg_temp.check((select count(*) from public.ad_audit_logs where ad_account_id = pg_temp.id('AB') and action = 'payment.held') = 1, 'one audit row');
select pg_temp.check((select count(*)::text from public.ad_ledger_entries where ad_account_id = pg_temp.id('AB')) = current_setting('test.LEDGERB'), 'the hold moved no money');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_begin_deposit(%L, 5000)$q$, pg_temp.id('AB')), 'suspended');
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_set_account_level(pg_temp.id('AB'), current_setting('test.LEVELB'), 'Dispute closed in our favour');
reset role;
select pg_temp.check((select verification_level from public.ad_accounts where id = pg_temp.id('AB')) = current_setting('test.LEVELB'), 'staff released the hold');

-- ── 12. Bank-transfer deposits ──────────────────────────────────────────────────────────
-- Closed by default. The advertiser asks, staff confirm what ARRIVED, the ledger gets that amount.
select pg_temp.check((select value = 'false'::jsonb and not is_public from public.ads_settings where key = 'billing.manual_deposits_enabled'), 'bank transfers ship OFF and private');
select pg_temp.check((select value = '100000'::jsonb and not is_public from public.ads_settings where key = 'billing.manual_deposit_claim_required_cents'), 'claim threshold seeded and private');
select pg_temp.check((select value = '120'::jsonb and not is_public from public.ads_settings where key = 'billing.card_refund_hold_days'), 'refund hold days seeded and private');
-- Locked down like the other money tables: no client privilege on the table, no anonymous execute anywhere.
select pg_temp.check((select relrowsecurity from pg_class where oid = 'public.ad_manual_deposits'::regclass), 'RLS on');
select pg_temp.check(not has_table_privilege('anon', 'public.ad_manual_deposits', 'select') and not has_table_privilege('authenticated', 'public.ad_manual_deposits', 'select')
  and not has_table_privilege('authenticated', 'public.ad_manual_deposits', 'insert') and not has_table_privilege('authenticated', 'public.ad_manual_deposits', 'update')
  and not has_table_privilege('authenticated', 'public.ad_manual_deposits', 'delete'), 'no client privilege on the table');
select pg_temp.check(has_table_privilege('service_role', 'public.ad_manual_deposits', 'select') and not has_table_privilege('service_role', 'public.ad_manual_deposits', 'delete'), 'service role reads and writes, never deletes');
select pg_temp.check(not has_function_privilege('anon', 'public.ads_request_manual_deposit(uuid,bigint,text)', 'execute')
  and not has_function_privilege('anon', 'public.ads_cancel_manual_deposit(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.ads_list_manual_deposits(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.ads_admin_list_manual_deposits(text,integer)', 'execute')
  and not has_function_privilege('anon', 'public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)', 'execute')
  and not has_function_privilege('anon', 'public.ads_admin_reject_manual_deposit(uuid,text)', 'execute'), 'anonymous cannot execute a manual-deposit RPC');
select pg_temp.check(has_function_privilege('authenticated', 'public.ads_request_manual_deposit(uuid,bigint,text)', 'execute')
  and has_function_privilege('authenticated', 'public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)', 'execute'), 'signed-in users execute them (each checks its own permission)');
-- The card functions are reachable by the service role only.
select pg_temp.check(not has_function_privilege('authenticated', 'public.ads_attach_payment_session(uuid,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.ads_complete_deposit(uuid,text,bigint,text,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.ads_fail_deposit(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.ads_record_payment_reversal(uuid,bigint,text,text)', 'execute')
  and not has_function_privilege('authenticated', 'public.ads_hold_account(uuid,text)', 'execute')
  and not has_function_privilege('anon', 'public.ads_hold_account(uuid,text)', 'execute')
  and has_function_privilege('service_role', 'public.ads_hold_account(uuid,text)', 'execute'), 'card functions are service-role only');

-- Switch OFF: nobody can ask, however well they are placed.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'bank transfers are not available yet');
reset role;
set local role anon;
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'permission denied');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$select * from public.ad_manual_deposits$q$, 'permission denied');
reset role;

update public.ads_settings set value = 'true' where key = 'billing.manual_deposits_enabled';

-- Who may ask: a billing writer of the account. A stranger, and a member of another account, learn nothing.
select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'not found');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'not found');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, 5)$q$, pg_temp.id('AA')), 'between');
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, 999999999)$q$, pg_temp.id('AA')), 'between');
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, null)$q$, pg_temp.id('AA')), 'between');
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, 5000, repeat('n', 501))$q$, pg_temp.id('AA')), 'note is too long');
select set_config('test.D1', (public.ads_request_manual_deposit(pg_temp.id('AA'), 5000, '  paid from my savings  ') ->> 'id'), false);
select pg_temp.check((select (r ->> 'reference') ~ '^HA-[0-9A-F]{6}-USER-A-[0-9]{14}$' and (r ->> 'currency') = 'EUR' and (r ->> 'status') = 'PENDING' and (r ->> 'amount_cents')::bigint = 6000
  from (select public.ads_request_manual_deposit(pg_temp.id('AA'), 6000) as r) q), 'request answers reference (from the registry, with the requester''s name: 20261106170000, and the moment: 20261106170400), currency and status');
select public.ads_request_manual_deposit(pg_temp.id('AA'), 7000);
-- At most three pending requests per account.
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, 8000)$q$, pg_temp.id('AA')), 'too many pending bank transfer requests');
-- The list: the account's own rows, newest first, no internal column.
select pg_temp.check(jsonb_array_length(public.ads_list_manual_deposits(pg_temp.id('AA'))) = 3, 'the account sees its three requests');
select pg_temp.check((select bool_and(r ?& array['id', 'reference', 'amount_cents', 'currency', 'status', 'created_at'] and not (r ? 'requested_by') and not (r ? 'note') and not (r ? 'payment_claim_id'))
  from jsonb_array_elements(public.ads_list_manual_deposits(pg_temp.id('AA'))) r), 'list shows no internal column');
reset role;
select pg_temp.check((select note from public.ad_manual_deposits where id = pg_temp.id('D1')) = 'paid from my savings', 'the note is trimmed');
-- Every request of this transaction shares one now(), so the others are picked by amount, not by order.
select set_config('test.D2', (select id::text from public.ad_manual_deposits where ad_account_id = pg_temp.id('AA') and amount_cents = 6000), false);
select set_config('test.D3', (select id::text from public.ad_manual_deposits where ad_account_id = pg_temp.id('AA') and amount_cents = 7000), false);
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_list_manual_deposits(%L)$q$, pg_temp.id('AA')), 'not found');
select pg_temp.expect_error(format($q$select public.ads_cancel_manual_deposit(%L)$q$, pg_temp.id('D1')), 'not found');
reset role;

-- Cancelling: the advertiser withdraws what staff have not handled, once.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$select public.ads_cancel_manual_deposit(gen_random_uuid())$q$, 'bank transfer request not found');
select public.ads_cancel_manual_deposit(pg_temp.id('D2'));
select pg_temp.expect_error(format($q$select public.ads_cancel_manual_deposit(%L)$q$, pg_temp.id('D2')), 'already handled');
reset role;
select pg_temp.check((select status from public.ad_manual_deposits where id = pg_temp.id('D2')) = 'CANCELLED', 'cancelled');

-- Staff side. A reviewer may look; only an Ads admin moves money.
select pg_temp.act('N'); set local role authenticated;
select pg_temp.expect_error($q$select public.ads_admin_list_manual_deposits()$q$, 'staff permission');
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$select public.ads_admin_list_manual_deposits()$q$, 'staff permission');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-owner-01', 5000, 'EUR', 'A Consulting')$q$, pg_temp.id('D1')), 'staff permission');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.ads_admin_list_manual_deposits() -> 'items') = 2, 'reviewer sees the two pending requests');
select pg_temp.check((public.ads_admin_list_manual_deposits() ->> 'pending_total')::integer = 2, 'pending total');
select pg_temp.check((public.ads_admin_list_manual_deposits() -> 'items' -> 0 ->> 'account_name') = 'A Consulting' and (public.ads_admin_list_manual_deposits() -> 'items' -> 0 ->> 'requester_name') = 'User A', 'queue names the account and the requester');
select pg_temp.expect_error($q$select public.ads_admin_list_manual_deposits('ALL')$q$, 'invalid status filter');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-review-1', 5000, 'EUR', 'A Consulting')$q$, pg_temp.id('D1')), 'staff permission');
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'Not seen in the bank')$q$, pg_temp.id('D1')), 'staff permission');
reset role;

-- Confirming: the received amount is what is credited, never the requested one.
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'short', 5000, 'EUR', 'A Consulting')$q$, pg_temp.id('D1')), 'invalid idempotency key');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-01', 5000, 'USD', 'A Consulting')$q$, pg_temp.id('D1')), 'received amount does not match');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-01', 5001, 'EUR', 'A Consulting')$q$, pg_temp.id('D1')), 'received amount does not match');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-01', 0, 'EUR', 'A Consulting')$q$, pg_temp.id('D1')), 'received amount does not match');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-01', null, 'EUR', 'A Consulting')$q$, pg_temp.id('D1')), 'received amount does not match');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-01', 5000, null, 'A Consulting')$q$, pg_temp.id('D1')), 'received amount does not match');
select pg_temp.expect_error($q$select public.ads_admin_confirm_manual_deposit(gen_random_uuid(), 'confirm-key-by-admin-01', 5000, 'EUR', 'A Consulting')$q$, 'bank transfer request not found');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-01', 5000, 'EUR', 'A Consulting')$q$, pg_temp.id('D2')), 'already handled');
reset role;
select set_config('test.AVAIL0', (select available_cents::text from public.ad_ledger_accounts where ad_account_id = pg_temp.id('AA')), false);
select pg_temp.act('X'); set local role authenticated;
-- 5000 asked, 4800 arrived (the bank kept a fee): 4800 is credited.
select pg_temp.check((public.ads_admin_confirm_manual_deposit(pg_temp.id('D1'), 'confirm-key-by-admin-01', 4800, 'eur', 'IBAN ...4821 A CONSULTING', null, 'Matched on the statement')
  ->> 'replayed')::boolean = false, 'confirmed');
reset role;
select pg_temp.check((select available_cents from public.ad_ledger_accounts where ad_account_id = pg_temp.id('AA')) = current_setting('test.AVAIL0')::bigint + 4800, 'the ledger got the RECEIVED amount');
select pg_temp.check((select status = 'CONFIRMED' and received_cents = 4800 and received_currency = 'EUR' and handled_by = pg_temp.id('X') and ledger_transaction_id is not null
  and payer_reference = 'IBAN ...4821 A CONSULTING' and handled_note = 'Matched on the statement' from public.ad_manual_deposits where id = pg_temp.id('D1')), 'confirmed row carries the received facts');
select pg_temp.check((select amount_cents = 4800 and idempotency_key = 'manual-deposit:' || pg_temp.id('D1')::text from public.ad_ledger_entries where idempotency_key = 'manual-deposit:' || pg_temp.id('D1')::text), 'one DEPOSIT entry keyed by the request');
-- A replay returns the stored result and credits nothing more.
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((public.ads_admin_confirm_manual_deposit(pg_temp.id('D1'), 'confirm-key-by-admin-02', 4800, 'EUR', 'again')->> 'replayed')::boolean, 'replay');
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'Too late to reject this')$q$, pg_temp.id('D1')), 'already handled');
reset role;
select pg_temp.check((select available_cents from public.ad_ledger_accounts where ad_account_id = pg_temp.id('AA')) = current_setting('test.AVAIL0')::bigint + 4800, 'a replay credits nothing');
select pg_temp.check((select count(*) from public.ad_ledger_entries where idempotency_key = 'manual-deposit:' || pg_temp.id('D1')::text) = 1, 'still one entry');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_cancel_manual_deposit(%L)$q$, pg_temp.id('D1')), 'already handled');
reset role;

-- Rejecting needs a reason the advertiser can read.
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'no')$q$, pg_temp.id('D3')), 'explain the rejection');
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, null)$q$, pg_temp.id('D3')), 'explain the rejection');
select pg_temp.expect_error($q$select public.ads_admin_reject_manual_deposit(gen_random_uuid(), 'Not seen in the bank')$q$, 'bank transfer request not found');
select public.ads_admin_reject_manual_deposit(pg_temp.id('D3'), 'Nothing arrived with this reference');
select pg_temp.expect_error(format($q$select public.ads_admin_reject_manual_deposit(%L, 'Nothing arrived with this reference')$q$, pg_temp.id('D3')), 'already handled');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-03', 7000, 'EUR', 'x')$q$, pg_temp.id('D3')), 'already handled');
select pg_temp.check((select count(*) from jsonb_array_elements(public.ads_admin_list_manual_deposits('REJECTED') -> 'items')) = 1, 'the filter lists rejected requests');
reset role;
select pg_temp.check((select status = 'REJECTED' and handled_note = 'Nothing arrived with this reference' from public.ad_manual_deposits where id = pg_temp.id('D3')), 'rejected row');

-- A large transfer needs a verified bank claim. Before payment_claims exists (the Ads-only database)
-- the id is only required; where it exists it is checked as well.
select pg_temp.act('A'); set local role authenticated;
select set_config('test.D4', (public.ads_request_manual_deposit(pg_temp.id('AA'), 150000) ->> 'id'), false);
select set_config('test.D5', (public.ads_request_manual_deposit(pg_temp.id('AA'), 150000) ->> 'id'), false);
select set_config('test.D6', (public.ads_request_manual_deposit(pg_temp.id('AA'), 99999) ->> 'id'), false);
reset role;
select set_config('test.CLAIM1', gen_random_uuid()::text, false);
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-04', 150000, 'EUR', 'Big transfer')$q$, pg_temp.id('D4')), 'verified bank claim is required');
-- Just under the threshold needs none.
select public.ads_admin_confirm_manual_deposit(pg_temp.id('D6'), 'confirm-key-by-admin-05', 99999, 'EUR', 'Small transfer');
select public.ads_admin_confirm_manual_deposit(pg_temp.id('D4'), 'confirm-key-by-admin-06', 150000, 'EUR', 'Big transfer', pg_temp.id('CLAIM1'));
-- A claim backs ONE deposit.
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-07', 150000, 'EUR', 'Big transfer', %L)$q$, pg_temp.id('D5'), pg_temp.id('CLAIM1')), 'verified bank claim is required');
reset role;
select pg_temp.check((select payment_claim_id = pg_temp.id('CLAIM1') from public.ad_manual_deposits where id = pg_temp.id('D4')), 'the claim is kept on the deposit');

-- Where payment_claims exists the claim must be verified, the requester's, and for the money that arrived.
create table public.payment_claims (id uuid primary key default gen_random_uuid(), user_id uuid not null, amount_claimed numeric(20, 4) not null, currency text not null, status text not null);
select set_config('test.CL_OK', (insert_id), false) from (select gen_random_uuid()::text as insert_id) s;
insert into public.payment_claims (id, user_id, amount_claimed, currency, status) values
  (pg_temp.id('CL_OK'), pg_temp.id('A'), 1500, 'EUR', 'verified'),
  (gen_random_uuid(), pg_temp.id('A'), 1500, 'EUR', 'claimed'),
  (gen_random_uuid(), pg_temp.id('B'), 1500, 'EUR', 'verified'),
  (gen_random_uuid(), pg_temp.id('A'), 1400, 'EUR', 'verified'),
  (gen_random_uuid(), pg_temp.id('A'), 1500, 'USD', 'verified');
select pg_temp.act('X'); set local role authenticated;
-- A claim id that does not exist, one that is unverified, someone else's, for another amount or currency: all refused.
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-08', 150000, 'EUR', 'x', gen_random_uuid())$q$, pg_temp.id('D5')), 'verified bank claim is required');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-09', 150000, 'EUR', 'x', %L)$q$, pg_temp.id('D5'),
  (select id from public.payment_claims where status = 'claimed')), 'verified bank claim is required');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-10', 150000, 'EUR', 'x', %L)$q$, pg_temp.id('D5'),
  (select id from public.payment_claims where user_id = pg_temp.id('B'))), 'verified bank claim is required');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-11', 150000, 'EUR', 'x', %L)$q$, pg_temp.id('D5'),
  (select id from public.payment_claims where amount_claimed = 1400)), 'verified bank claim is required');
select pg_temp.expect_error(format($q$select public.ads_admin_confirm_manual_deposit(%L, 'confirm-key-by-admin-12', 150000, 'EUR', 'x', %L)$q$, pg_temp.id('D5'),
  (select id from public.payment_claims where currency = 'USD')), 'verified bank claim is required');
select public.ads_admin_confirm_manual_deposit(pg_temp.id('D5'), 'confirm-key-by-admin-13', 150000, 'EUR', 'x', pg_temp.id('CL_OK'));
reset role;
drop table public.payment_claims;

-- Everything above left the ledger consistent and wrote its audit trail.
set local role service_role;
select pg_temp.check((select count(*) from public.ads_ledger_reconcile()) = 0, 'ledger projections reconcile after bank transfers');
reset role;
select pg_temp.check((select count(distinct action) from public.ad_audit_logs where action in
  ('manual_deposit.requested', 'manual_deposit.confirmed', 'manual_deposit.cancelled', 'manual_deposit.rejected', 'payment.held')) = 5, 'every new action is audited');

-- Bank-transfer evidence (20261106170400): what HIMMIH TRIP recorded on the advertiser's device just before the request
-- (the Worker records it, as service_role) is stamped into the HA- reference — the moment and the location, joined with
-- no separator. Ads staff see it and open the selfie, an Ads ADMIN may delete it; each time in the platform's STAFF audit
-- log (fin_audit), never in the account's own audit log, which the advertiser's people read. Nobody else sees it.
-- The staff audit (fin_audit, financial_audit_logs) is not in this Ads-only database: a stand-in for this transaction.
create table public.financial_audit_logs (id bigint generated always as identity primary key, actor_id uuid, action text not null,
  entity_type text not null, entity_id uuid, metadata jsonb not null default '{}'::jsonb);
create function public.fin_audit(p_action text, p_entity_type text, p_entity_id uuid, p_metadata jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = pg_catalog, public as $f$
  insert into public.financial_audit_logs (actor_id, action, entity_type, entity_id, metadata) values (auth.uid(), p_action, p_entity_type, p_entity_id, p_metadata)
$f$;
set local role service_role;
select set_config('test.EVA', (public.transfer_evidence_record(pg_temp.id('A'), 'HA',
  'private/transfer-evidence/' || pg_temp.id('A') || '/' || gen_random_uuid() || '.jpg', now(), -8.83833, 13.23444, 12.44, now(), 'ao', 'Mozilla/5.0') ->> 'id'), false);
-- Evidence for another product is never stamped into an Ads reference.
select public.transfer_evidence_record(pg_temp.id('A'), 'HB', null, null, 38.7223, -9.1393, 5, now(), 'PT', null);
reset role;
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error('select * from public.transfer_evidence', 'permission denied');
select pg_temp.expect_error(format($q$select public.transfer_evidence_record(%L, 'HA', null, null, 1, 1, 1, now(), null, null)$q$, pg_temp.id('A')), 'permission denied');
select set_config('test.HA7', public.ads_request_manual_deposit(pg_temp.id('AA'), 5000) ->> 'reference', false);
select set_config('test.HA8', public.ads_request_manual_deposit(pg_temp.id('AA'), 5100) ->> 'reference', false);
select pg_temp.expect_error(format($q$select public.ads_admin_transfer_evidence(array[%L])$q$, current_setting('test.HA7')), 'staff permission');
select pg_temp.expect_error(format($q$select public.transfer_evidence_staff_list(array[%L])$q$, current_setting('test.HA7')), 'Não autorizado');
select pg_temp.expect_error(format($q$select public.transfer_evidence_photo_key(%L)$q$, pg_temp.id('EVA')), 'Não autorizado');
select pg_temp.expect_error(format($q$select public.transfer_evidence_delete_photo(%L)$q$, pg_temp.id('EVA')), 'Não autorizado');
reset role;
select pg_temp.check(current_setting('test.HA7') = 'HA-' || substr(current_setting('test.HA7'), 4, 6) || '-USER-A-'
  || to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MISS') || 'S088383E0132344', 'the HA- reference carries the moment (UTC, to the second) and the location (S 8.8383, E 13.2344), no hyphen between');
select pg_temp.check(current_setting('test.HA8') ~ '^HA-[0-9A-F]{6}-USER-A-[0-9]{14}$', 'one evidence stamps one reference: the next request has the moment only');
select pg_temp.check((select used_at is not null and reference = current_setting('test.HA7') and source = 'ad_manual_deposits'
  from public.transfer_evidence where id = pg_temp.id('EVA')), 'the evidence is marked used with the reference it stamped');
select pg_temp.check((select count(*) = 1 from public.transfer_evidence where purpose = 'HB' and used_at is null), 'evidence for HIMMIH Business stays unused');
select pg_temp.act('S'); set local role authenticated;
select set_config('test.EVL', public.ads_admin_transfer_evidence(array[lower(current_setting('test.HA7')), current_setting('test.HA8')])::text, false);
-- An Ads reviewer is not staff of HIMMIH TRIP's own queues.
select pg_temp.expect_error(format($q$select public.transfer_evidence_staff_list(array[%L])$q$, current_setting('test.HA7')), 'Não autorizado');
reset role;
select pg_temp.check((select jsonb_array_length(current_setting('test.EVL')::jsonb) = 1), 'the reviewer sees the evidence of the reference that has one');
select pg_temp.check((select (x ->> 'latitude')::numeric = -8.8383 and (x ->> 'longitude')::numeric = 13.2344 and (x ->> 'accuracy_m')::numeric = 12.4
  and (x ->> 'has_photo')::boolean and x ->> 'network_country' = 'AO' and not (x ? 'photo_key') and not (x ? 'user_id')
  and not (x ->> 'can_delete')::boolean
  from jsonb_array_elements(current_setting('test.EVL')::jsonb) x), 'location to 4 decimals, the selfie''s presence, never its key; a reviewer may not delete');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(public.transfer_evidence_photo_key(pg_temp.id('EVA')) ~ ('^private/transfer-evidence/' || pg_temp.id('A') || '/'), 'staff get the key for the Worker that streams it');
select pg_temp.expect_error(format($q$select public.transfer_evidence_delete_photo(%L)$q$, pg_temp.id('EVA')), 'Não autorizado');
reset role;
-- Deleting takes managing rights: an Ads admin.
select pg_temp.act('X'); set local role authenticated;
select pg_temp.check((select (x ->> 'can_delete')::boolean from jsonb_array_elements(public.ads_admin_transfer_evidence(array[current_setting('test.HA7')])) x),
  'an Ads admin is offered the deletion');
select pg_temp.check(public.transfer_evidence_delete_photo(pg_temp.id('EVA')) ~ '^private/transfer-evidence/', 'an Ads admin deletes the selfie: the key goes back to the Worker');
select pg_temp.expect_error(format($q$select public.transfer_evidence_delete_photo(%L)$q$, pg_temp.id('EVA')), 'no selfie');
select pg_temp.expect_error(format($q$select public.transfer_evidence_photo_key(%L)$q$, pg_temp.id('EVA')), 'no selfie');
select pg_temp.check((select not (x ->> 'has_photo')::boolean and x ->> 'photo_delete_reason' = 'staff' and x ->> 'photo_deleted_at' is not null
  from jsonb_array_elements(public.ads_admin_transfer_evidence(array[current_setting('test.HA7')])) x), 'a deleted selfie is shown as deleted; the location stays');
reset role;
select pg_temp.check(not exists (select 1 from public.ad_audit_logs where target_type = 'transfer_evidence'),
  'nothing of it in the account''s own audit log, which the advertiser''s owners and admins read');
select pg_temp.check((select count(*) filter (where action = 'transfer_evidence.listed') = 3
    and bool_and((metadata ->> 'count')::int = 1) filter (where action = 'transfer_evidence.listed')
    and bool_and(actor_id = pg_temp.id('S')) filter (where action = 'transfer_evidence.photo_viewed')
    and bool_and(actor_id = pg_temp.id('X') and entity_id = pg_temp.id('EVA')) filter (where action = 'transfer_evidence.photo_deleted')
    and count(*) filter (where action = 'transfer_evidence.photo_deleted') = 1
  from public.financial_audit_logs where entity_type = 'transfer_evidence'), 'listings (one line each), the view and the deletion are in the staff audit log');
drop function public.fin_audit(text, text, uuid, jsonb);
drop table public.financial_audit_logs;
set local role service_role;
select pg_temp.check((select count(*) = 1 from jsonb_array_elements(public.transfer_evidence_purge_due(10)) x where (x ->> 'id')::uuid = pg_temp.id('EVA')),
  'the deleted selfie still in R2 is handed to the retention job');
select pg_temp.check(public.transfer_evidence_forget_keys(array[pg_temp.id('EVA')]) = 1, 'and its key is forgotten once the object is gone');
reset role;
select pg_temp.check((select photo_key is null from public.transfer_evidence where id = pg_temp.id('EVA')), 'no key left');
select pg_temp.check(not has_function_privilege('anon', 'public.ads_admin_transfer_evidence(text[])', 'execute')
  and not has_function_privilege('authenticated', 'public.transfer_evidence_list(text[], text[])', 'execute')
  and not has_function_privilege('authenticated', 'public.transfer_evidence_purge_due(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.transfer_reference_new(text, text, uuid)', 'execute')
  and not has_table_privilege('authenticated', 'public.transfer_evidence', 'select'), 'no anonymous access; members only through the functions');
select set_config('test.D7', (select id::text from public.ad_manual_deposits where reference = current_setting('test.HA7')), false),
       set_config('test.D8', (select id::text from public.ad_manual_deposits where reference = current_setting('test.HA8')), false);
select pg_temp.act('A'); set local role authenticated;
select public.ads_cancel_manual_deposit(pg_temp.id('D7'));
select public.ads_cancel_manual_deposit(pg_temp.id('D8'));
reset role;

-- Switch back OFF: the same advertiser is refused again at once.
update public.ads_settings set value = 'false' where key = 'billing.manual_deposits_enabled';
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_request_manual_deposit(%L, 5000)$q$, pg_temp.id('AA')), 'bank transfers are not available yet');
reset role;

-- ── 13. Suspension ─────────────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select set_config('test.CS', (public.ads_save_campaign(pg_temp.id('AA'), null, null, jsonb_build_object(
  'name', 'Summer', 'objective', 'REACH', 'budget_type', 'LIFETIME', 'budget_cents', 1500,
  'start_at', now() + interval '2 days', 'end_at', now() + interval '4 days',
  'ad_set', jsonb_build_object('placements', jsonb_build_array('FEED'), 'billing_event', 'CPM', 'bid_cents', 300),
  'creative_ids', jsonb_build_array(pg_temp.id('CR1'))
)) ->> 'id'), false);
select public.ads_submit_campaign(pg_temp.id('AA'), pg_temp.id('CS'), null);
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_admin_set_account_level(%L, 'SUSPENDED', 'Scam reports')$q$, pg_temp.id('AA')), 'staff permission');
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_set_account_level(pg_temp.id('AA'), 'SUSPENDED', 'Scam reports under investigation');
reset role;
select pg_temp.check((select status = 'SUSPENDED' and suspended_from_status = 'PENDING_REVIEW' from public.ad_campaigns where id = pg_temp.id('CS')), 'suspension froze the review');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_save_campaign(%L, null, null, '{"name":"x"}')$q$, pg_temp.id('AA')), 'suspended');
select pg_temp.check(public.ads_account_summary(pg_temp.id('AA')) is not null, 'suspended advertiser can still read');
reset role;
select pg_temp.act('X'); set local role authenticated;
select public.ads_admin_set_account_level(pg_temp.id('AA'), 'BASIC_VERIFIED', 'Investigation closed');
reset role;
select pg_temp.check((select status from public.ad_campaigns where id = pg_temp.id('CS')) = 'PENDING_REVIEW', 'restore returns review to review, not approved');

-- Withdrawing returns the reserve.
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.ads_withdraw_campaign(pg_temp.id('AA'), pg_temp.id('CS')) ->> 'released_cents')::bigint = 1500, 'withdraw released 1500');
reset role;

-- ── 14. SSO handoff grants ─────────────────────────────────────────────────────────────
select pg_temp.act('N'); set local role authenticated;
select public.ads_sso_issue(encode(sha256('code-1'::bytea), 'hex'), rpad('chal1', 43, 'x'));
select public.ads_sso_issue(encode(sha256('code-2'::bytea), 'hex'), rpad('chal2', 43, 'x'));
select pg_temp.expect_error($q$select public.ads_sso_issue('not-a-hash', 'short')$q$, 'invalid handoff');
reset role;
select pg_temp.act('NOBODY'); set local role authenticated;
select pg_temp.expect_error($q$select public.ads_sso_issue(repeat('a', 64), repeat('b', 43))$q$, 'authentication required');
reset role;
set local role service_role;
-- Wrong verifier fails AND burns the code; the right verifier afterwards gets nothing.
select pg_temp.check(public.ads_sso_redeem(encode(sha256('code-1'::bytea), 'hex'), rpad('wrong', 43, 'x')) is null, 'wrong verifier refused');
select pg_temp.check(public.ads_sso_redeem(encode(sha256('code-1'::bytea), 'hex'), rpad('chal1', 43, 'x')) is null, 'burned code refused');
select pg_temp.check((public.ads_sso_redeem(encode(sha256('code-2'::bytea), 'hex'), rpad('chal2', 43, 'x')) ->> 'user_id')::uuid = pg_temp.id('N'), 'valid redeem returns the issuing user');
select pg_temp.check(public.ads_sso_redeem(encode(sha256('code-2'::bytea), 'hex'), rpad('chal2', 43, 'x')) is null, 'single use');
reset role;
-- Expired grants are refused.
insert into public.ads_sso_grants (code_hash, user_id, challenge, expires_at)
values (encode(sha256('code-3'::bytea), 'hex'), pg_temp.id('N'), rpad('chal3', 43, 'x'), now() - interval '1 second');
set local role service_role;
select pg_temp.check(public.ads_sso_redeem(encode(sha256('code-3'::bytea), 'hex'), rpad('chal3', 43, 'x')) is null, 'expired refused');
reset role;
-- MFA-enrolled user needs an aal2 social session to hand off.
insert into auth.mfa_factors (user_id, status) values (pg_temp.id('B'), 'verified');
select pg_temp.act('B', 'aal1'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.ads_sso_issue(%L, %L)$q$, encode(sha256('code-4'::bytea), 'hex'), rpad('chal4', 43, 'x')), 'two-factor');
reset role;
select pg_temp.act('B', 'aal2'); set local role authenticated;
select public.ads_sso_issue(encode(sha256('code-5'::bytea), 'hex'), rpad('chal5', 43, 'x'));
reset role;
-- Banned users cannot redeem even a valid code.
select pg_temp.act('C'); set local role authenticated;
select public.ads_sso_issue(encode(sha256('code-6'::bytea), 'hex'), rpad('chal6', 43, 'x'));
reset role;
update public.profiles set is_banned = true where id = pg_temp.id('C');
set local role service_role;
select pg_temp.check(public.ads_sso_redeem(encode(sha256('code-6'::bytea), 'hex'), rpad('chal6', 43, 'x')) is null, 'banned user refused');
reset role;

-- Unconfirmed email addresses cannot be handed off (the magic-link mint would confirm them).
select pg_temp.act('D'); set local role authenticated;
select public.ads_sso_issue(encode(sha256('code-7'::bytea), 'hex'), rpad('chal7', 43, 'x'));
reset role;
update auth.users set email_confirmed_at = null where id = pg_temp.id('D');
set local role service_role;
select pg_temp.check(public.ads_sso_redeem(encode(sha256('code-7'::bytea), 'hex'), rpad('chal7', 43, 'x')) is null, 'unconfirmed email refused');
reset role;

-- ── 15. Append-only history and reconciliation ─────────────────────────────────────────
select pg_temp.expect_error($q$update public.ad_ledger_entries set amount_cents = 1$q$, 'append-only');
select pg_temp.expect_error($q$delete from public.ad_ledger_entries$q$, 'append-only');
select pg_temp.expect_error($q$update public.ad_audit_logs set action = 'x.y'$q$, 'append-only');
set local role service_role;
select pg_temp.check((select count(*) from public.ads_ledger_reconcile()) = 0, 'ledger projections reconcile with entries');
reset role;
select pg_temp.check((select count(*) from public.ad_audit_logs where ad_account_id = pg_temp.id('AA')) >= 15, 'audit trail recorded');

do $$ begin raise notice 'ALL ADS AUTHORIZATION TESTS PASSED'; end $$;
rollback;
