-- Specialist verification — the rules of 20261006140000_specialist_verification.sql, as executable checks.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh).
--
--   BADGE       is_verified is given and withdrawn only by a verification decision — not by the
--               owner, not by an administrator's direct update, not by approving the page.
--   REQUEST     Only the owner of an approved page asks; the tax ID is checked; one pending
--               request per page; one live claim per tax ID; the policies are enforced.
--   STATE       The owner sees the state and a masked tax ID; a stranger sees nothing.
--   STAFF       Only administrators and 'verifications' workers review; rejecting needs a note;
--               a withdrawal needs a reason; the owner is told; every read and decision is recorded.
--   CLOSED      The tables are unreadable to clients; the helpers are not callable; the trail is
--               append-only.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.act_none() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.run(p_sql text) returns void language plpgsql as $$ begin execute p_sql; end $$;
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
-- The request the Hub sends: page, legal name, country, tax ID, registration, website.
create function pg_temp.request_sql(p_page text, p_tax text, p_country text default 'PT',
                                    p_registration text default null, p_website text default null,
                                    p_legal text default 'Ana Maria Silva')
returns text language sql as $$
  select format(
    'select public.specialist_request_verification(%L, %L, %L, %L, %L, %L, null, null, null, null, %L, %L, %L)',
    pg_temp.id(p_page), p_legal, p_country, p_tax, p_registration, p_website,
    'private/specialist-docs/' || (select owner_id::text from public.business_profiles where id = pg_temp.id(p_page)) || '/00000000-0000-4000-8000-000000000001.jpg',
    'private/specialist-docs/' || (select owner_id::text from public.business_profiles where id = pg_temp.id(p_page)) || '/00000000-0000-4000-8000-000000000002.jpg',
    'private/specialist-docs/' || (select owner_id::text from public.business_profiles where id = pg_temp.id(p_page)) || '/00000000-0000-4000-8000-000000000003.jpg'
  )
$$;
-- Read as the test's superuser (security definer): the tables are closed to the roles under test.
create function pg_temp.state_of(p_page text) returns text language sql security definer as $$
  select public.specialist_verification_page_state(pg_temp.id(p_page))
$$;
create function pg_temp.verified(p_page text) returns boolean language sql security definer as $$
  select is_verified from public.business_profiles where id = pg_temp.id(p_page)
$$;
create function pg_temp.latest_request(p_page text) returns uuid language sql security definer as $$
  select id from public.specialist_verifications where business_id = pg_temp.id(p_page) order by created_at desc limit 1
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- OW: owns page P (approved) and PP (awaiting approval). O2: owns page Q. ST: a stranger.
-- AD: an administrator. WV: a worker holding 'verifications'. WA: a worker holding only
-- 'approvals'. BL: a blocked account that owns page PB.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['OW', 'O2', 'O3', 'O4', 'ST', 'AD', 'WV', 'WA', 'BL'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@verification-test.invalid');
    insert into public.profiles (id, full_name, role, preferred_language)
    values (v, 'User ' || n, case when n = 'AD' then 'admin' else 'user' end, case when n = 'O2' then 'en' else 'pt' end);
  end loop;
  update public.profiles set is_banned = true where id = pg_temp.id('BL');
  insert into public.workers (id, permissions) values (pg_temp.id('WV'), '["verifications"]'), (pg_temp.id('WA'), '["approvals"]');

  insert into public.business_profiles (owner_id, business_name, status) values (pg_temp.id('OW'), 'Ana Advogada', 'active') returning id into v;
  perform set_config('test.P', v::text, false);
  -- One business per owner (business_profiles_one_per_owner, A46): the second page has its own owner.
  insert into public.business_profiles (owner_id, business_name, status) values (pg_temp.id('O3'), 'Ainda em analise', 'pending') returning id into v;
  perform set_config('test.PP', v::text, false);
  insert into public.business_profiles (owner_id, business_name, status) values (pg_temp.id('O2'), 'Outro escritorio', 'active') returning id into v;
  perform set_config('test.Q', v::text, false);
  insert into public.business_profiles (owner_id, business_name, status) values (pg_temp.id('BL'), 'Conta bloqueada', 'active') returning id into v;
  perform set_config('test.PB', v::text, false);
end $$;

-- ── BADGE: nobody hands it out by writing the column ───────────────────────────────────────
select pg_temp.check(pg_temp.state_of('P') = 'UNVERIFIED', 'a page starts unverified');
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_error(format('update public.business_profiles set is_verified = true where id = %L', pg_temp.id('P')),
  '(given only by a verification review|Only an admin can verify)');
-- A second page for the same owner is refused by the unique index (one schedule per specialist, A46).
select pg_temp.expect_error(format('insert into public.business_profiles (owner_id, business_name, status) values (%L, %L, %L)', pg_temp.id('OW'), 'Segunda', 'pending'),
  'business_profiles_one_per_owner|duplicate key');
select pg_temp.act('O4');
insert into public.business_profiles (owner_id, business_name, status, is_verified) values (pg_temp.id('O4'), 'Nova', 'pending', true);
-- Found by its owner: since 20261023100000 a page written with a session carries the owner's name, whatever was sent.
select pg_temp.check((select not is_verified from public.business_profiles where owner_id = pg_temp.id('O4')), 'a new page is born without the badge');
reset role;
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.expect_error(format('update public.business_profiles set is_verified = true where id = %L', pg_temp.id('P')),
  'given only by a verification review');
-- Approving a page publishes it; it does not verify it.
select public.moderate_business(pg_temp.id('PP'), 'active', null);
reset role;
select pg_temp.check((select status = 'active' and not is_verified from public.business_profiles where id = pg_temp.id('PP')),
  'approving a page does not verify it');
update public.business_profiles set status = 'pending' where id = pg_temp.id('PP');

-- ── REQUEST: who may ask ───────────────────────────────────────────────────────────────────
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.expect_error(pg_temp.request_sql('P', '123456789'), 'not_found');
reset role;
select pg_temp.act('O3'); set local role authenticated;
select pg_temp.expect_error(pg_temp.request_sql('PP', '123456789'), 'page_not_active');
reset role;
select pg_temp.act('BL'); set local role authenticated;
select pg_temp.expect_error(pg_temp.request_sql('PB', '123456789'), 'account_blocked');
reset role;
select pg_temp.act_none(); set local role anon;
select pg_temp.expect_error(pg_temp.request_sql('P', '123456789'), 'permission denied');
reset role;

-- ── REQUEST: what is checked ───────────────────────────────────────────────────────────────
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_error(pg_temp.request_sql('P', '123456789', p_legal => 'A'), 'legal_name_invalid');
select pg_temp.expect_error(pg_temp.request_sql('P', '123456789', p_country => 'Portugal'), 'country_invalid');
-- A Portuguese NIF carries a check digit: 123456789 is valid, 123456780 is not.
select pg_temp.expect_error(pg_temp.request_sql('P', '123456780'), 'tax_id_invalid');
select pg_temp.expect_error(pg_temp.request_sql('P', '12'), 'tax_id_invalid');
select pg_temp.expect_error(pg_temp.request_sql('P', '123456789', p_website => 'http://ana.pt'), 'website_invalid');
select pg_temp.expect_error(pg_temp.request_sql('P', '123456789', p_website => 'https://:ana.pt'), 'website_invalid');
select pg_temp.expect_error(pg_temp.request_sql('P', '123456789', p_registration => repeat('9', 81)), 'registration_too_long');
select pg_temp.expect_error(format('select public.specialist_request_verification(%L, %L, %L, %L, null, null, 38.7, null)',
  pg_temp.id('P'), 'Ana Maria Silva', 'PT', '123456789'), 'location_invalid');
select pg_temp.expect_error(format('select public.specialist_request_verification(%L, %L, %L, %L, null, null, 38.7, -9.1, 12, %L)',
  pg_temp.id('P'), 'Ana Maria Silva', 'PT', '123456789', now() - interval '1 hour'), 'location_stale');
select pg_temp.check(pg_temp.latest_request('P') is null, 'no refused request leaves a row');

-- The request, with spaces and the country prefix in the number, and the device's location.
select pg_temp.run(format(
  'select public.specialist_request_verification(%L, %L, %L, %L, %L, %L, 38.7223, -9.1393, 15, %L, %L, %L, %L)',
  pg_temp.id('P'), '  Ana Maria Silva ', 'PT', 'PT 123 456 789', 'OA-12345', 'https://ana.pt', now(),
  'private/specialist-docs/' || pg_temp.id('OW') || '/00000000-0000-4000-8000-000000000001.jpg',
  'private/specialist-docs/' || pg_temp.id('OW') || '/00000000-0000-4000-8000-000000000002.jpg',
  'private/specialist-docs/' || pg_temp.id('OW') || '/00000000-0000-4000-8000-000000000003.jpg'
));
select pg_temp.check(pg_temp.state_of('P') = 'PENDING', 'the page is pending');
select pg_temp.expect_error(pg_temp.request_sql('P', '123456789'), 'already_pending');
reset role;
select pg_temp.check((select tax_id = '123456789' and legal_name = 'Ana Maria Silva' and website_url = 'https://ana.pt'
                        from public.specialist_verifications where id = pg_temp.latest_request('P')),
  'the tax ID is stored normalized, the legal name trimmed');
select pg_temp.check((select latitude = 38.7223 and accuracy_m = 15 from public.specialist_verification_locations
                       where verification_id = pg_temp.latest_request('P')), 'the location is stored with the request');
select pg_temp.check((select count(*) = 1 and bool_and(not (metadata::text ~ '123456789|38\.72'))
                        from public.specialist_verification_audit where action = 'verification.requested'),
  'the request is recorded, without the tax ID or the coordinates');

-- One live claim per tax ID: another page cannot use the same Portuguese number.
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.expect_error(pg_temp.request_sql('Q', '123456789'), 'tax_id_taken');
reset role;

-- ── STATE: the owner sees it masked, a stranger not at all ─────────────────────────────────
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((select s ->> 'status' = 'PENDING'
                          and s -> 'latest' ->> 'tax_id_masked' = '•••• 6789'
                          and s::text !~ '123456789'
                          and (s -> 'policies' ->> 'require_location')::boolean = false
                        from (select public.specialist_verification_state(pg_temp.id('P')) as s) x),
  'the owner sees the state and a masked tax ID, never the number');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.expect_error(format('select public.specialist_verification_state(%L)', pg_temp.id('P')), 'not_found');
reset role;

-- ── STAFF: who reviews ─────────────────────────────────────────────────────────────────────
select pg_temp.act('WA'); set local role authenticated;
select pg_temp.expect_error('select public.specialist_admin_verification_queue()', 'not_found');
select pg_temp.expect_error(format('select public.specialist_admin_verification_detail(%L)', pg_temp.latest_request('P')), 'not_found');
select pg_temp.expect_error(format('select public.specialist_admin_review_verification(%L, true, null)', pg_temp.latest_request('P')), 'not_found');
reset role;
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_error(format('select public.specialist_admin_review_verification(%L, true, null)', pg_temp.latest_request('P')), 'not_found');
reset role;

select pg_temp.act('WV'); set local role authenticated;
select pg_temp.check((select jsonb_array_length(q -> 'pending') = 1
                          and q -> 'pending' -> 0 ->> 'business_name' = 'Ana Advogada'
                          and q::text !~ '123456789'
                          and (q ->> 'can_change_policies')::boolean = false
                        from (select public.specialist_admin_verification_queue() as q) x),
  'a verifications worker sees the queue; the list carries no tax ID');
select pg_temp.check((select d -> 'verification' ->> 'tax_id' = '123456789'
                          and d -> 'location' ->> 'latitude' is not null
                          and d -> 'owner' ->> 'email' like 'ow-%'
                          and d -> 'page' ->> 'verification_status' = 'PENDING'
                        from (select public.specialist_admin_verification_detail(pg_temp.latest_request('P')) as d) x),
  'the request page shows the reviewer the tax ID, the location and the account');
-- Rejecting needs a note the specialist can act on.
select pg_temp.expect_error(format('select public.specialist_admin_review_verification(%L, false, null)', pg_temp.latest_request('P')), 'note_required');
select pg_temp.expect_error(format('select public.specialist_admin_review_verification(%L, false, %L)', pg_temp.latest_request('P'), 'ok'), 'note_required');
select public.specialist_admin_review_verification(pg_temp.latest_request('P'), false, 'O nome legal nao corresponde ao NIF.');
reset role;
select pg_temp.check(pg_temp.state_of('P') = 'REJECTED' and not pg_temp.verified('P'), 'a rejected request leaves the page without the badge');
select pg_temp.check((select count(*) = 1 from public.notifications
                       where user_id = pg_temp.id('OW') and type = 'specialist_verification_rejected'
                         and content like 'O nome legal nao corresponde ao NIF.%'),
  'the owner is told why, in Portuguese');
select pg_temp.check((select count(*) = 1 from public.worker_action_log
                       where worker_id = pg_temp.id('WV') and permission = 'verifications' and action = 'rejected'),
  'the decision counts as the worker''s');
select pg_temp.check((select count(*) >= 2 from public.specialist_verification_audit
                       where action in ('staff.queue_viewed', 'staff.verification_viewed') and actor_id = pg_temp.id('WV')),
  'every staff read is recorded');

-- Rejected: the number is free again, and the owner asks again with it.
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.run(pg_temp.request_sql('P', '123456789', p_legal => 'Ana Maria da Silva'));
reset role;
select pg_temp.act('WV'); set local role authenticated;
select pg_temp.expect_error(format('select public.specialist_admin_review_verification(%L, null, null)', pg_temp.latest_request('P')), 'decision_required');
select public.specialist_admin_review_verification(pg_temp.latest_request('P'), true, null);
-- A decided request is not decided twice.
select pg_temp.expect_error(format('select public.specialist_admin_review_verification(%L, false, %L)', pg_temp.latest_request('P'), 'Mudei de ideias'), 'not_found');
reset role;
select pg_temp.check(pg_temp.state_of('P') = 'VERIFIED' and pg_temp.verified('P'), 'an approved request verifies the page');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('OW') and type = 'specialist_verification_approved'),
  'the owner is told it is verified');
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_error(pg_temp.request_sql('P', '123456789'), 'already_verified');
-- The owner cannot take the badge off either: it is a decision, not a field.
select pg_temp.expect_error(format('update public.business_profiles set is_verified = false where id = %L', pg_temp.id('P')),
  'given only by a verification review');
reset role;
-- Sending the page back to review does not touch its verification.
select pg_temp.act('AD'); set local role authenticated;
select public.moderate_business(pg_temp.id('P'), 'pending', 'Rever fotografias');
select public.moderate_business(pg_temp.id('P'), 'active', null);
reset role;
select pg_temp.check(pg_temp.verified('P'), 'moderating a verified page keeps its badge');

-- ── STAFF: a withdrawal ────────────────────────────────────────────────────────────────────
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_error(format('select public.specialist_admin_revoke_verification(%L, %L)', pg_temp.latest_request('P'), 'Licenca caducada'), 'not_found');
reset role;
select pg_temp.act('WV'); set local role authenticated;
select pg_temp.expect_error(format('select public.specialist_admin_revoke_verification(%L, %L)', pg_temp.latest_request('P'), 'x'), 'reason_required');
select public.specialist_admin_revoke_verification(pg_temp.latest_request('P'), 'A cedula profissional caducou.');
select pg_temp.expect_error(format('select public.specialist_admin_revoke_verification(%L, %L)', pg_temp.latest_request('P'), 'De novo'), 'not_found');
reset role;
select pg_temp.check(pg_temp.state_of('P') = 'UNVERIFIED' and not pg_temp.verified('P'), 'a withdrawal removes the badge');
select pg_temp.check((select status = 'REVOKED' and reviewed_by = pg_temp.id('WV') and revoked_by = pg_temp.id('WV')
                             and revoke_reason = 'A cedula profissional caducou.'
                        from public.specialist_verifications where id = pg_temp.latest_request('P')),
  'the withdrawal keeps the approval it ends');
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('OW')
                         and type = 'specialist_verification_revoked' and content = 'A cedula profissional caducou.'),
  'the owner is told why it was withdrawn');

-- Withdrawn: the number is free for the page it really belongs to — told in English to O2.
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.run(pg_temp.request_sql('Q', '123456789', p_legal => 'Outro Escritorio Lda'));
reset role;
select pg_temp.act('AD'); set local role authenticated;
select public.specialist_admin_review_verification(pg_temp.latest_request('Q'), true, 'Confirmado no registo.');
reset role;
select pg_temp.check((select title = 'Page verified' from public.notifications
                       where user_id = pg_temp.id('O2') and type = 'specialist_verification_approved'),
  'the owner is told in their own language');
-- The same digits in another country are another number.
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.run(pg_temp.request_sql('P', '123456789', p_country => 'ES'));
reset role;

-- ── POLICIES: administrators switch them, the request obeys them ───────────────────────────
select pg_temp.act('WV'); set local role authenticated;
select pg_temp.expect_error('select public.specialist_admin_set_verification_policy(''specialist_verification_require_website'', true)', 'not_found');
reset role;
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.expect_error('select public.specialist_admin_set_verification_policy(''post_moderation_enabled'', false)', 'policy_invalid');
select public.specialist_admin_set_verification_policy('specialist_verification_require_registration', true);
select public.specialist_admin_set_verification_policy('specialist_verification_require_website', true);
select public.specialist_admin_set_verification_policy('specialist_verification_require_location', true);
select pg_temp.check((select (q ->> 'can_change_policies')::boolean from (select public.specialist_admin_verification_queue() as q) x),
  'an administrator may change the policies');
-- The ES request is still pending: decide it so page P can ask again under the new rules.
select public.specialist_admin_review_verification(pg_temp.latest_request('P'), false, 'NIF espanhol sem registo.');
reset role;
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_error(pg_temp.request_sql('P', '501964843'), 'registration_required');
select pg_temp.expect_error(pg_temp.request_sql('P', '501964843', p_registration => 'OA-1'), 'website_required');
select pg_temp.expect_error(pg_temp.request_sql('P', '501964843', p_registration => 'OA-1', p_website => 'https://ana.pt'), 'location_required');
reset role;
select pg_temp.check((select count(*) = 3 from public.specialist_verification_audit where action = 'policy.updated'),
  'every policy change is recorded');

-- ── CLOSED: tables, helpers, the trail ─────────────────────────────────────────────────────
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_error('select count(*) from public.specialist_verifications', 'permission denied');
select pg_temp.expect_error('select count(*) from public.specialist_verification_locations', 'permission denied');
select pg_temp.expect_error('select count(*) from public.specialist_verification_audit', 'permission denied');
select pg_temp.expect_error(format('select public.specialist_verification_page_state(%L)', pg_temp.id('P')), 'permission denied');
select pg_temp.expect_error(format('select public.specialist_verification_notify(%L, %L, %L)', pg_temp.id('P'), 'approved', null), 'permission denied');
select pg_temp.expect_error(format('select public.specialist_verification_log(%L, %L, null, %L)', 'x', pg_temp.id('P'), 'owner'), 'permission denied');
select pg_temp.expect_error('select public.specialist_refuse(400, ''x'', ''y'')', 'permission denied');
select pg_temp.expect_error('select public.specialist_verification_policies()', 'permission denied');
reset role;
select pg_temp.expect_error('update public.specialist_verification_audit set action = ''x''', 'append-only');
select pg_temp.expect_error('delete from public.specialist_verification_audit', 'append-only');

do $$ begin raise notice 'ALL SPECIALIST VERIFICATION TESTS PASSED'; end $$;
rollback;
