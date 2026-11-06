-- HIMMIH Business — authorization, isolation, tax-ID privacy, SSO and audit tests.
--
--   psql "$BUSINESS_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/business_authorization.sql
--
-- Runs inside BEGIN ... ROLLBACK and seeds its own users, so it is meant for a DISPOSABLE
-- database (supabase/tests/run_business_db_tests.sh) — never production. Every assertion raises
-- on failure; the final "ALL BUSINESS AUTHORIZATION TESTS PASSED" notice means every case held.
-- Each case impersonates a user exactly the way PostgREST does (JWT claims + role authenticated),
-- so the results hold whether a request comes through the Business Worker or straight at PostgREST.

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

grant execute on all functions in schema pg_temp to authenticated, service_role;

-- ── Seed ─────────────────────────────────────────────────────────────────────────────
-- A: founder. B: founder of another organization. C, D: invited colleagues. N: outsider.
-- Z: banned account. S: Business reviewer. X: Business admin.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'B', 'C', 'D', 'N', 'Z', 'S', 'X'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@business-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'User ' || n) on conflict (id) do nothing;
    perform set_config('test.email' || n, lower(n) || '-' || left(v::text, 8) || '@business-test.invalid', false);
  end loop;
  update public.profiles set is_banned = true where id = pg_temp.id('Z');
  insert into public.business_profiles (id, owner_id, name, status) values
    (gen_random_uuid(), pg_temp.id('A'), 'Page A', 'active'),
    (gen_random_uuid(), pg_temp.id('B'), 'Page B', 'active');
  perform set_config('test.PA', (select id::text from public.business_profiles where owner_id = pg_temp.id('A')), false);
  perform set_config('test.PB', (select id::text from public.business_profiles where owner_id = pg_temp.id('B')), false);
  insert into public.user_roles (user_id, business_role) values (pg_temp.id('S'), 'reviewer'), (pg_temp.id('X'), 'admin')
  on conflict (user_id) do update set business_role = excluded.business_role;
end $$;

-- ── 1. Everything starts closed ────────────────────────────────────────────────────────
select pg_temp.check((select bool_and(value = 'false'::jsonb) from public.business_settings where key like '%.enabled'), 'every Business flag starts OFF');
-- Business, Talent, Partners, the Ads integration, HIMMIH BUY (20261008120000), the
-- Relocation product (20261022110000), plans with their card payments (20261106120000) and
-- Panfilo.ai for business (20261106130000).
select pg_temp.check((select count(*) from public.business_settings where key like '%.enabled') = 9, 'exactly the nine rollout flags exist');
-- Policies (20261005260000) start permissive: switching one on is a staff decision.
select pg_temp.check((select bool_and(value in ('false'::jsonb, '5'::jsonb)) from public.business_settings where key not like '%.enabled'), 'policies start permissive');

select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.business_bootstrap() -> 'access' ->> 'is_open')::boolean = false, 'closed for a normal user');
select pg_temp.check(jsonb_array_length(public.business_bootstrap() -> 'organizations') = 0, 'no organizations while closed');
select pg_temp.expect_error($q$select public.business_create_organization('A Lda', 'A Lda', 'COMPANY', 'PT', '123456789')$q$, 'not open yet');
select pg_temp.expect_error($q$select public.platform_sso_issue('business', encode(sha256('c0'::bytea), 'hex'), rpad('ch0', 43, 'x'))$q$, 'not open yet');
reset role;

-- Staff can use the product (internal testing) while it is closed to everyone else.
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.business_bootstrap() -> 'access' ->> 'is_open')::boolean, 'staff can open Business while closed');
select public.platform_sso_issue('business', encode(sha256('staff-code'::bytea), 'hex'), rpad('chs', 43, 'x'));
reset role;

update public.business_settings set value = 'true' where key = 'business.enabled';

-- ── 2. Creating organizations; tax ID rules ────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_create_organization('A Lda', 'A Lda', 'COMPANY', 'PT', '')$q$, 'valid tax ID');
select pg_temp.expect_error($q$select public.business_create_organization('A Lda', 'A Lda', 'COMPANY', 'PT', '123456780')$q$, 'valid tax ID');
select pg_temp.expect_error($q$select public.business_create_organization('A Lda', 'A Lda', 'RELIGIOUS', 'PT', '123456789')$q$, 'organization type');
select pg_temp.expect_error($q$select public.business_create_organization('A Lda', 'A Lda', 'COMPANY', 'PT', '123456789', null, null, null, 'javascript:alert(1)')$q$, 'https://');
select pg_temp.expect_error($q$select public.business_create_organization('A Lda', 'A Lda', 'COMPANY', 'pt', '123456789')$q$, 'choose a country');
-- "PT 123 456 789" normalizes to the NIF 123456789 (valid check digit).
select set_config('test.OA', (public.business_create_organization('A Recrutamento', 'A Recrutamento Lda', 'RECRUITMENT_AGENCY', 'PT', 'PT 123 456 789',
  'Recruitment', '11-50', 'Lisboa', 'https://a-recrutamento.pt', 'We hire.') ->> 'id'), false);
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) -> 'tax_id' ->> 'masked') = '•••• 6789', 'tax ID is masked');
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) ->> 'role') = 'OWNER', 'creator is OWNER');
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) -> 'tax_id' ->> 'masked') !~ '123456', 'masked value never contains the full ID');
reset role;

select pg_temp.act('B'); set local role authenticated;
-- The same NIF cannot be registered twice; the message names no organization.
select pg_temp.expect_error($q$select public.business_create_organization('Copy', 'Copy Lda', 'COMPANY', 'PT', '123456789')$q$, 'already on HIMMIH Business');
select set_config('test.OB', (public.business_create_organization('B Escola', 'B Escola SA', 'SCHOOL', 'ES', 'B-12345678') ->> 'id'), false);
reset role;

select pg_temp.act('Z'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_create_organization('Z', 'Z Lda', 'COMPANY', 'FR', '12345678901')$q$, 'cannot use HIMMIH Business');
select pg_temp.expect_error($q$select public.platform_sso_issue('business', encode(sha256('cz'::bytea), 'hex'), rpad('chz', 43, 'x'))$q$, 'cannot use HIMMIH Business');
reset role;

-- ── 3. Isolation: no direct writes, no tax-ID reads, no cross-organization reads ───────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error($q$select * from public.organization_tax_ids$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.business_settings$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.platform_sso_grants$q$, 'permission denied');
select pg_temp.expect_error(format($q$update public.organizations set verification_status = 'VERIFIED' where id = %L$q$, pg_temp.id('OA')), 'permission denied');
select pg_temp.expect_error(format($q$insert into public.organization_members (organization_id, user_id, role) values (%L, %L, 'OWNER')$q$, pg_temp.id('OB'), pg_temp.id('A')), 'permission denied');
select pg_temp.expect_error($q$delete from public.organization_audit_logs$q$, 'permission denied');
select pg_temp.expect_error(format($q$select public.business_require(%L, 'org.manage')$q$, pg_temp.id('OA')), 'permission denied');
select pg_temp.expect_error($q$select public.platform_sso_redeem('business', repeat('a', 64), repeat('b', 43))$q$, 'permission denied');
select pg_temp.expect_error($q$select public.business_admin_queue()$q$, 'not found');
select pg_temp.check((select count(*) from public.organizations) = 1, 'A sees only its own organization');
select pg_temp.check((select count(*) from public.organization_members where organization_id = pg_temp.id('OB')) = 0, 'A sees no members of B''s organization');
-- A client-supplied organization id is only a lookup key: another organization is "not found".
select pg_temp.expect_error(format($q$select public.business_get_organization(%L)$q$, pg_temp.id('OB')), 'not found');
select pg_temp.expect_error(format($q$select public.business_list_members(%L)$q$, pg_temp.id('OB')), 'not found');
select pg_temp.expect_error(format($q$select public.business_reveal_tax_id(%L)$q$, pg_temp.id('OB')), 'not found');
select pg_temp.expect_error(format($q$select public.business_invite_member(%L, 'x@y.org', 'ADMIN')$q$, pg_temp.id('OB')), 'not found');
-- Linking someone else's page is refused.
select pg_temp.expect_error(format($q$select public.business_link_page(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('PB')), 'your own active HIMMIH pages');
select public.business_link_page(pg_temp.id('OA'), pg_temp.id('PA'));
reset role;

set local role anon;
select pg_temp.expect_error($q$select public.business_bootstrap()$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.organizations$q$, 'permission denied');
reset role;

-- ── 4. Invitations and roles ───────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select public.business_invite_member(pg_temp.id('OA'), current_setting('test.emailC'), 'RECRUITER');
-- An unknown address answers exactly the same and creates nothing (no account discovery).
select pg_temp.check((public.business_invite_member(pg_temp.id('OA'), 'nobody@nowhere.invalid', 'MEMBER') ->> 'ok')::boolean, 'unknown address answers ok');
select pg_temp.expect_error(format($q$select public.business_invite_member(%L, 'c@x.org', 'OWNER')$q$, pg_temp.id('OA')), 'invalid role');
select pg_temp.check(jsonb_array_length(public.business_list_members(pg_temp.id('OA')) -> 'invitations') = 1, 'one pending invitation');
reset role;
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('C') and type = 'business_invitation' and link_path = '/business-sso') = 1, 'invitee notified with a social link');

select pg_temp.act('D'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_respond_invitation(%L, true)$q$,
  (select id from public.organization_invitations where invitee_user_id = pg_temp.id('C'))), 'not found');
reset role;

select pg_temp.act('C'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_bootstrap() -> 'invitations') = 1, 'C sees the invitation');
select public.business_respond_invitation((select id from public.organization_invitations where invitee_user_id = pg_temp.id('C')), true);
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) ->> 'role') = 'RECRUITER', 'C joined as RECRUITER');
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) -> 'latest_verification') = 'null'::jsonb, 'a recruiter does not see verification details');
select pg_temp.expect_error(format($q$select public.business_invite_member(%L, 'x@y.org', 'MEMBER')$q$, pg_temp.id('OA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.business_reveal_tax_id(%L)$q$, pg_temp.id('OA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.business_list_audit(%L)$q$, pg_temp.id('OA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.business_update_organization(%L, 'X', 'A Recrutamento Lda', 'COMPANY')$q$, pg_temp.id('OA')), 'does not allow');
select pg_temp.check(jsonb_array_length(public.business_list_members(pg_temp.id('OA')) -> 'invitations') = 0, 'non-managers do not see invitations');
select pg_temp.check((select count(*) from public.organization_audit_logs) = 0, 'a recruiter reads no audit rows');
-- Member listings never carry e-mail addresses.
select pg_temp.check(position('@' in (public.business_list_members(pg_temp.id('OA')))::text) = 0, 'no e-mail addresses in member listings');
reset role;

select pg_temp.act('A'); set local role authenticated;
select public.business_set_member_role(pg_temp.id('OA'), pg_temp.id('C'), 'ADMIN');
select pg_temp.expect_error(format($q$select public.business_set_member_role(%L, %L, 'MEMBER')$q$, pg_temp.id('OA'), pg_temp.id('A')), 'your own role');
select pg_temp.expect_error(format($q$select public.business_leave_organization(%L)$q$, pg_temp.id('OA')), 'transfer ownership');
reset role;

select pg_temp.act('C'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_invite_member(%L, 'd@x.org', 'ADMIN')$q$, pg_temp.id('OA')), 'only an owner');
select pg_temp.expect_error(format($q$select public.business_set_member_role(%L, %L, 'MEMBER')$q$, pg_temp.id('OA'), pg_temp.id('A')), 'only an owner');
select pg_temp.expect_error(format($q$select public.business_set_member_role(%L, %L, null)$q$, pg_temp.id('OA'), pg_temp.id('A')), 'only an owner');
select public.business_invite_member(pg_temp.id('OA'), current_setting('test.emailD'), 'MEMBER');
-- An administrator may reveal the tax ID; the reveal is audited without the value.
select pg_temp.check((public.business_reveal_tax_id(pg_temp.id('OA')) ->> 'tax_id') = '123456789', 'admin reveals the full tax ID');
select pg_temp.expect_error(format($q$select public.business_update_tax_id(%L, 'PT', '501964843')$q$, pg_temp.id('OA')), 'does not allow');
reset role;

select pg_temp.act('D'); set local role authenticated;
select public.business_respond_invitation((select id from public.organization_invitations where invitee_user_id = pg_temp.id('D') and status = 'pending'), false);
select pg_temp.check((select count(*) from public.organizations) = 0, 'a declined invitee sees nothing');
reset role;

-- ── 5. Verification, staff review, verified-name lock ─────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select public.business_request_verification(pg_temp.id('OA'), 'A Recrutamento Lda', '515 000 000', 'https://a-recrutamento.pt');
select pg_temp.expect_error(format($q$select public.business_request_verification(%L, 'A Recrutamento Lda', null, null)$q$, pg_temp.id('OA')), 'already under review');
select pg_temp.expect_error(format($q$select public.business_update_organization(%L, 'A Rec', 'Another Legal Name', 'COMPANY')$q$, pg_temp.id('OA')), 'HIMMIH support');
reset role;

select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_admin_queue() -> 'verifications') = 1, 'reviewer sees the pending request');
select pg_temp.check((public.business_admin_queue() -> 'verifications' -> 0 ->> 'tax_id') = '123456789', 'reviewer sees the full tax ID to check it');
select public.business_admin_review_verification((select id from public.organization_verifications where organization_id = pg_temp.id('OA')), true, 'Registry checked.');
-- Reviewers are not admins: no suspensions, no flag changes.
select pg_temp.expect_error(format($q$select public.business_admin_set_status(%L, 'suspended', 'test')$q$, pg_temp.id('OA')), 'not found');
select pg_temp.expect_error($q$select public.business_admin_update_setting('business.talent.enabled', 'true')$q$, 'not found');
-- Staff do not act inside organizations through member functions.
select pg_temp.expect_error(format($q$select public.business_update_organization(%L, 'Hijack', 'A Recrutamento Lda', 'COMPANY')$q$, pg_temp.id('OA')), 'not found');
reset role;

select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) ->> 'verification_status') = 'VERIFIED', 'organization verified');
-- Changing the tax ID drops the verification that checked the old one.
select pg_temp.check((public.business_update_tax_id(pg_temp.id('OA'), 'PT', '501964843') ->> 'changed')::boolean, 'owner changes the tax ID');
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) ->> 'verification_status') = 'UNVERIFIED', 'new tax ID resets verification');
reset role;

-- ── 6. Suspension, closure, kill switch ───────────────────────────────────────────────
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error($q$select public.business_admin_update_setting('business.unknown', 'true')$q$, 'not found');
select pg_temp.expect_error($q$select public.business_admin_update_setting('business.enabled', '"yes"')$q$, 'keep its type');
select public.business_admin_set_status(pg_temp.id('OA'), 'suspended', 'Policy review');
reset role;

select pg_temp.act('A'); set local role authenticated;
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) ->> 'status') = 'suspended', 'suspended organization still readable');
select pg_temp.expect_error(format($q$select public.business_invite_member(%L, 'x@y.org', 'MEMBER')$q$, pg_temp.id('OA')), 'suspended');
reset role;

select pg_temp.act('B'); set local role authenticated;
select public.business_close_organization(pg_temp.id('OB'));
select pg_temp.expect_error(format($q$select public.business_get_organization(%L)$q$, pg_temp.id('OB')), 'closed');
select pg_temp.check(jsonb_array_length(public.business_bootstrap() -> 'organizations') = 0, 'closed organizations leave the switcher');
reset role;

update public.business_settings set value = 'false' where key = 'business.enabled';
select pg_temp.act('A'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_get_organization(%L)$q$, pg_temp.id('OA')), 'not open yet');
reset role;
update public.business_settings set value = 'true' where key = 'business.enabled';

-- ── 7. Sign-in grants: audience-bound, single use, PKCE-bound ─────────────────────────
select pg_temp.act('A'); set local role authenticated;
select public.platform_sso_issue('business', encode(sha256('code-1'::bytea), 'hex'), rpad('ch1', 43, 'x'));
select public.platform_sso_issue('business', encode(sha256('code-2'::bytea), 'hex'), rpad('ch2', 43, 'x'));
select public.platform_sso_issue('business', encode(sha256('code-3'::bytea), 'hex'), rpad('ch3', 43, 'x'));
select pg_temp.expect_error($q$select public.platform_sso_issue('ads', encode(sha256('code-4'::bytea), 'hex'), rpad('ch4', 43, 'x'))$q$, 'invalid handoff');
reset role;
-- MFA accounts must hand off from an aal2 session.
insert into auth.mfa_factors (user_id, status) values (pg_temp.id('C'), 'verified');
select pg_temp.act('C'); set local role authenticated;
select pg_temp.expect_error($q$select public.platform_sso_issue('business', encode(sha256('code-5'::bytea), 'hex'), rpad('ch5', 43, 'x'))$q$, 'two-factor');
reset role;
select pg_temp.act('C', 'aal2'); set local role authenticated;
select public.platform_sso_issue('business', encode(sha256('code-5'::bytea), 'hex'), rpad('ch5', 43, 'x'));
reset role;

set local role service_role;
-- Wrong audience: refused AND burned.
select pg_temp.check(public.platform_sso_redeem('ads', encode(sha256('code-1'::bytea), 'hex'), rpad('ch1', 43, 'x')) is null, 'wrong audience refused');
select pg_temp.check(public.platform_sso_redeem('business', encode(sha256('code-1'::bytea), 'hex'), rpad('ch1', 43, 'x')) is null, 'a code tried for the wrong audience is burned');
-- Wrong verifier: refused AND burned.
select pg_temp.check(public.platform_sso_redeem('business', encode(sha256('code-2'::bytea), 'hex'), rpad('chX', 43, 'x')) is null, 'wrong verifier refused');
select pg_temp.check(public.platform_sso_redeem('business', encode(sha256('code-2'::bytea), 'hex'), rpad('ch2', 43, 'x')) is null, 'a code tried with the wrong verifier is burned');
-- Correct: user id and confirmed e-mail, once.
select pg_temp.check((public.platform_sso_redeem('business', encode(sha256('code-3'::bytea), 'hex'), rpad('ch3', 43, 'x')) ->> 'user_id')::uuid = pg_temp.id('A'), 'valid code redeems to its user');
select pg_temp.check(public.platform_sso_redeem('business', encode(sha256('code-3'::bytea), 'hex'), rpad('ch3', 43, 'x')) is null, 'replay refused');
-- The Ads grants table knows nothing of Business codes.
select pg_temp.check(public.ads_sso_redeem(encode(sha256('code-5'::bytea), 'hex'), rpad('ch5', 43, 'x')) is null, 'a Business code is not an Ads code');
select pg_temp.check((public.platform_sso_redeem('business', encode(sha256('code-5'::bytea), 'hex'), rpad('ch5', 43, 'x')) ->> 'user_id')::uuid = pg_temp.id('C'), 'aal2 grant redeems');
reset role;
update public.platform_sso_grants set expires_at = now() - interval '1 second' where code_hash = encode(sha256('staff-code'::bytea), 'hex');
set local role service_role;
select pg_temp.check(public.platform_sso_redeem('business', encode(sha256('staff-code'::bytea), 'hex'), rpad('chs', 43, 'x')) is null, 'expired code refused');
reset role;

-- ── 8. Append-only audit with no secrets in it ────────────────────────────────────────
select pg_temp.expect_error($q$update public.organization_audit_logs set action = 'x.y'$q$, 'append-only');
select pg_temp.expect_error($q$delete from public.organization_audit_logs$q$, 'append-only');
select pg_temp.check((select count(*) from public.organization_audit_logs where action = 'tax_id.revealed') = 1, 'tax-ID reveal audited');
select pg_temp.check((select count(*) from public.organization_audit_logs where metadata::text ~ '(123456789|501964843)') = 0, 'no tax ID in audit metadata');
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_list_audit(pg_temp.id('OA'), null, 5)) = 5, 'audit pages by limit');
select pg_temp.check(jsonb_array_length(public.business_list_audit(pg_temp.id('OA'), 1, 5)) = 0, 'audit keyset pagination');
reset role;

-- Account erasure still works for someone who appears in the audit log; the rows stay, unattributed.
delete from public.profiles where id = pg_temp.id('D');
delete from auth.users where id = pg_temp.id('D');
select pg_temp.check((select count(*) from public.organization_audit_logs where action = 'member.declined' and actor_id is null) = 1, 'erased actor is unlinked, the entry is kept');
select pg_temp.expect_error($q$update public.organization_audit_logs set actor_id = null$q$, 'append-only');

do $$ begin raise notice 'ALL BUSINESS AUTHORIZATION TESTS PASSED'; end $$;
rollback;
