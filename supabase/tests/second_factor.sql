-- The second factor where the data lives — the rules of 20261107191000_second_factor_member_functions.sql and
-- 20261107191100_second_factor_member_tables.sql as executable checks. Runs in BEGIN ... ROLLBACK on a DISPOSABLE
-- database (supabase/tests/run_second_factor_db_tests.sh), after run_platform_db_tests.sh built it. The pieces the shim
-- lacks (auth.sessions, GoTrue's columns on auth.users, profiles.deactivation_reason) are added inside the transaction.
--
--   HELPER   session_has_second_factor(): true for a member with no verified factor (an unverified one counts for
--            nothing), true at aal2, false at aal1 once a factor is verified
--   DELETE   account_delete_self refuses an aal1 session of an enrolled member (42501, aal2_required) and a token whose
--            session is gone or never named (42501, session_ended), before anything changes; a member with no factor
--            and a live session deletes the account
--   PUSH     a phone registers only from a live session, at aal2 once a factor is verified; the row carries the
--            session; the announcement reaches only phones whose session still exists and has not expired; a row
--            from before the binding is told nothing; housekeeping removes exactly those
--   RESET    request_mfa_reset refuses a session opened from an e-mailed link (recovery, magic link, one-time code,
--            no amr at all) and every staff account (administrator, console worker, Business staff role), without
--            spending the budget; a password or oauth session is served, a former worker's too; redeem spends a staff
--            account's link without touching the factors, and removes a member's
--   TABLES   the restrictive policy: an enrolled member at aal1 reads and writes nothing on the covered tables, at
--            aal2 everything; a member with no factor is unaffected; marking notifications read keeps working; the
--            policy is RESTRICTIVE, for authenticated, on every covered table the database has, nowhere else; the
--            planner evaluates it once per statement
--   PULSE    session_pulse() answers nothing at aal1 for an enrolled member, as before otherwise
--   GRANTS   the helper is executable by members; the guards, the housekeeping and the credential check by no client

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

-- What the platform shim lacks and the functions under test read.
create table if not exists auth.sessions (
  id uuid primary key,
  user_id uuid not null,
  aal text,
  not_after timestamptz,
  created_at timestamptz not null default now()
);
alter table auth.users
  add column if not exists encrypted_password text,
  add column if not exists email_change text,
  add column if not exists email_change_token_new text,
  add column if not exists email_change_token_current text,
  add column if not exists phone text,
  add column if not exists phone_change text,
  add column if not exists raw_user_meta_data jsonb,
  add column if not exists raw_app_meta_data jsonb,
  add column if not exists banned_until timestamptz,
  add column if not exists updated_at timestamptz;
alter table public.profiles add column if not exists deactivation_reason text;
-- GoTrue's identities, and when a factor was enrolled (request_mfa_reset compares the two).
create table if not exists auth.identities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  provider text not null,
  created_at timestamptz not null default now()
);
alter table auth.mfa_factors add column if not exists created_at timestamptz not null default now();
-- Production's staff role columns the shim lacks (request_mfa_reset / redeem_mfa_reset read them).
alter table public.user_roles
  add column if not exists ads_role text,
  add column if not exists business_role text;

-- The session of a test member: its own stored session unless another is named ('none' for no claim).
create function pg_temp.act(p_user text, p_aal text default 'aal1', p_amr text[] default array['password'], p_session text default null)
returns void language plpgsql as $$
declare
  v_claims jsonb;
  v_sid text;
begin
  v_sid := case
    when p_session = 'none' then null
    when p_session is null then current_setting('test.sid_' || p_user, true)
    else p_session
  end;
  v_claims := jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', p_aal);
  if v_sid is not null then v_claims := v_claims || jsonb_build_object('session_id', v_sid); end if;
  if p_amr is not null then
    v_claims := v_claims || jsonb_build_object('amr', (select coalesce(jsonb_agg(jsonb_build_object('method', m, 'timestamp', 0)), '[]'::jsonb) from unnest(p_amr) m));
  end if;
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', v_claims::text, true);
end $$;
create function pg_temp.act_none() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.sid(p_name text) returns uuid language sql as $$ select current_setting('test.sid_' || p_name)::uuid $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.expect_state(p_sql text, p_state text) returns void language plpgsql as $$
declare v text; begin
  begin execute p_sql; v := null; exception when others then v := sqlstate; end;
  if v is null then raise exception 'EXPECTED STATE % for: %', p_state, p_sql; end if;
  if v <> p_state then raise exception 'WRONG STATE % wanted % for: %', v, p_state, p_sql; end if;
end $$;
-- The refusal and its hint: the Worker reads the hint to tell the member which it was.
create function pg_temp.expect_hint(p_sql text, p_state text, p_hint text) returns void language plpgsql as $$
declare v_state text; v_hint text; begin
  begin
    execute p_sql; v_state := null;
  exception when others then
    v_state := sqlstate;
    get stacked diagnostics v_hint = pg_exception_hint;
  end;
  if v_state is null then raise exception 'EXPECTED STATE % (hint %) for: %', p_state, p_hint, p_sql; end if;
  if v_state <> p_state or coalesce(v_hint, '') <> p_hint then
    raise exception 'WRONG REFUSAL % hint "%" wanted % hint "%" for: %', v_state, v_hint, p_state, p_hint, p_sql;
  end if;
end $$;
-- A notification written by the platform (the trusted path): the announcement trigger runs, nothing else does.
create function pg_temp.notify(p_user text, p_key text) returns void language plpgsql as $$
begin
  insert into public.notifications (user_id, type, title, content, status, email_status, link_path, dedupe_key)
  values (pg_temp.id(p_user), 'booking_request', 'Título', 'Texto', 'pending', 'skip', '/notifications', '2fa:' || p_key);
end $$;
create function pg_temp.pushes(p_user text) returns bigint language sql stable as $$
  select count(*) from net.http_requests where body->>'kind' = 'push' and body->>'user_id' = pg_temp.id(p_user)::text
$$;
create function pg_temp.push_tokens(p_user text) returns text language sql stable as $$
  select string_agg(t->>'token', ',' order by t->>'token')
    from net.http_requests r, jsonb_array_elements(r.body->'tokens') t
   where r.body->>'kind' = 'push' and r.body->>'user_id' = pg_temp.id(p_user)::text
$$;
create function pg_temp.reset_tokens(p_user text) returns bigint language sql stable as $$
  select count(*) from public.mfa_reset_tokens where user_id = pg_temp.id(p_user)
$$;
-- The 64-hex token inside the e-mail the request sent (the only place it exists).
create function pg_temp.mailed_token(p_user text) returns text language sql stable as $$
  select (regexp_match(r.body->>'html', 'mfa-reset\?token=([0-9a-f]{64})'))[1]
    from net.http_requests r
   where r.url = 'https://api.resend.com/emails' and r.body->'to' ? current_setting('test.email_' || p_user)
   order by r.id desc limit 1
$$;
create function pg_temp.plan_has_initplan(p_sql text) returns boolean language plpgsql as $$
declare r record; v boolean := false; begin
  for r in execute 'explain ' || p_sql loop
    if r."QUERY PLAN" ~ 'InitPlan' then v := true; end if;
  end loop;
  return v;
end $$;
-- How many rows a write reached, as the current role: 0 is what row-level security leaves an aal1 session.
create function pg_temp.rows_changed(p_sql text) returns bigint language plpgsql as $$
declare n bigint; begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;
create function pg_temp.covered_tables() returns text[] language sql immutable as $$
  select array[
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
    'professional_client_relationships']
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- M and O are members with a verified factor; N and D have none; U has an unverified one; S is a console worker and
-- A an administrator, B holds only a HIMMIH Business staff role, all three enrolled; W is an enrolled former worker
-- (workers row no longer active), a member again; L is a member whose phone registered before registrations were bound.
do $$
declare
  n text;
  v uuid;
  s uuid;
begin
  foreach n in array array['M', 'O', 'N', 'D', 'U', 'S', 'A', 'B', 'W', 'L'] loop
    v := gen_random_uuid();
    s := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    perform set_config('test.sid_' || n, s::text, false);
    perform set_config('test.email_' || n, lower(n) || '-' || left(v::text, 8) || '@second-factor-test.invalid', false);
    insert into auth.users (id, email) values (v, current_setting('test.email_' || n));
    insert into public.profiles (id, full_name, email, language, preferred_language)
    values (v, 'Membro ' || n, current_setting('test.email_' || n), 'pt', 'pt');
    insert into auth.sessions (id, user_id, aal) values (s, v, 'aal1');
  end loop;
  insert into auth.mfa_factors (user_id, status) values
    (pg_temp.id('M'), 'verified'), (pg_temp.id('O'), 'verified'), (pg_temp.id('S'), 'verified'),
    (pg_temp.id('A'), 'verified'), (pg_temp.id('B'), 'verified'), (pg_temp.id('W'), 'verified'),
    (pg_temp.id('U'), 'unverified');
  insert into public.workers (id, permissions, is_active) values
    (pg_temp.id('S'), '["messages"]'::jsonb, true),
    (pg_temp.id('W'), '["messages"]'::jsonb, false);
  insert into public.user_roles (user_id, role, business_role) values (pg_temp.id('B'), 'user', 'manager');
  -- The administrator by both sources: user_roles (production's is_admin) and profiles.role (this shim's).
  insert into public.user_roles (user_id, role) values (pg_temp.id('A'), 'admin');
  update public.profiles set role = 'admin' where id = pg_temp.id('A');
  -- The Worker's event channel and the mailer, as the Vault holds them.
  insert into vault.decrypted_secrets (name, decrypted_secret) values
    ('feed_webhook_url', 'https://immitrip.com/api/internal/db-event'),
    ('feed_webhook_secret', repeat('s', 40)),
    ('resend_api_key', 're_test_key')
  on conflict (name) do update set decrypted_secret = excluded.decrypted_secret;
end $$;

-- ── HELPER ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('N', 'aal1');
select pg_temp.check(public.session_has_second_factor(), 'a member with no factor is unaffected at aal1');
select pg_temp.act('U', 'aal1');
select pg_temp.check(public.session_has_second_factor(), 'an unverified factor counts for nothing');
select pg_temp.act('M', 'aal1');
select pg_temp.check(not public.session_has_second_factor(), 'an enrolled member at aal1 has not passed the second factor');
select pg_temp.act('M', 'aal2');
select pg_temp.check(public.session_has_second_factor(), 'an enrolled member at aal2 has');
select pg_temp.act_none();
select pg_temp.check(public.session_has_second_factor(), 'no session, nothing enrolled: true (the policies never see this; the guards check the user first)');

-- ── DELETE ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M', 'aal1');
select pg_temp.expect_hint('select public.account_delete_self()', '42501', 'aal2_required');
select pg_temp.act('M', 'aal2', array['password', 'totp'], gen_random_uuid()::text);
select pg_temp.expect_hint('select public.account_delete_self()', '42501', 'session_ended');
select pg_temp.act('M', 'aal2', array['password', 'totp'], 'none');
select pg_temp.expect_hint('select public.account_delete_self()', '42501', 'session_ended');
select pg_temp.act_none();
select pg_temp.check((select full_name = 'Membro M' and status = 'active' from public.profiles where id = pg_temp.id('M')), 'a refused deletion changed nothing on the profile');
select pg_temp.check(not exists (select 1 from public.account_deletions where user_id = pg_temp.id('M')), 'a refused deletion is not recorded');
select pg_temp.check(exists (select 1 from auth.sessions where id = pg_temp.sid('M')) and exists (select 1 from auth.mfa_factors where user_id = pg_temp.id('M')),
  'a refused deletion left the session and the factor');
-- The session must be the caller's own: another member's live session id is "ended" for this one.
select pg_temp.act('M', 'aal2', array['password', 'totp'], current_setting('test.sid_N'));
select pg_temp.expect_hint('select public.account_delete_self()', '42501', 'session_ended');
-- A member with no factor and a live session deletes the account, as before.
select pg_temp.act('D', 'aal1');
select public.account_delete_self();
select pg_temp.act_none();
-- lower(): the person-name normalisation trigger (20261007150000) capitalises the tombstone name.
select pg_temp.check((select lower(full_name) = 'conta eliminada' and status = 'deactivated' and email is null from public.profiles where id = pg_temp.id('D')), 'D''s profile is anonymised');
select pg_temp.check(exists (select 1 from public.account_deletions where user_id = pg_temp.id('D')), 'D''s deletion is recorded');
select pg_temp.check(not exists (select 1 from auth.sessions where user_id = pg_temp.id('D')), 'D''s sessions are gone');
select pg_temp.check((select banned_until > now() and email like 'deleted-%@deleted.invalid' from auth.users where id = pg_temp.id('D')), 'D''s identity is tombstoned and banned');

-- ── PUSH ───────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M', 'aal1');
select pg_temp.expect_hint($q$select public.push_register_device(repeat('m', 40), 'ios', '1.0.0')$q$, '42501', 'aal2_required');
select pg_temp.check(not exists (select 1 from public.device_push_tokens where user_id = pg_temp.id('M')), 'an enrolled member at aal1 registers no phone');
select pg_temp.act('M', 'aal2', array['password', 'totp']);
select public.push_register_device(repeat('m', 40), 'ios', '1.0.0');
select pg_temp.check((select session_id = pg_temp.sid('M') from public.device_push_tokens where token = repeat('m', 40)), 'the registration carries the session that made it');
select pg_temp.act('N', 'aal1');
select public.push_register_device(repeat('n', 40), 'android', '1.0.0');
select pg_temp.check((select session_id = pg_temp.sid('N') from public.device_push_tokens where token = repeat('n', 40)), 'a member with no factor registers at aal1');
select pg_temp.act('N', 'aal1', array['password'], gen_random_uuid()::text);
select pg_temp.expect_hint($q$select public.push_register_device(repeat('x', 40), 'android', '1.0.0')$q$, '42501', 'session_ended');
select pg_temp.act('N', 'aal1', array['password'], 'none');
select pg_temp.expect_hint($q$select public.push_register_device(repeat('x', 40), 'android', '1.0.0')$q$, '42501', 'session_ended');
select pg_temp.act('N', 'aal1', array['password'], 'not-a-uuid');
select pg_temp.expect_hint($q$select public.push_register_device(repeat('x', 40), 'android', '1.0.0')$q$, '42501', 'session_ended');
select pg_temp.check(not exists (select 1 from public.device_push_tokens where token = repeat('x', 40)), 'a dead or missing session registers nothing');
-- The same phone registered again from a new session of the same member follows that session.
insert into auth.sessions (id, user_id, aal) values ('00000000-0000-4000-8000-00000000aa02', pg_temp.id('N'), 'aal1');
select pg_temp.act('N', 'aal1', array['password'], '00000000-0000-4000-8000-00000000aa02');
select public.push_register_device(repeat('n', 40), 'android', '1.0.1');
select pg_temp.check((select session_id = '00000000-0000-4000-8000-00000000aa02' and app_version = '1.0.1' from public.device_push_tokens where token = repeat('n', 40)),
  'a registration follows the session that renewed it');
select pg_temp.act_none();
-- The announcement: told while the session lives, silent once it is gone.
delete from net.http_requests;
select pg_temp.notify('M', 'push-1');
select pg_temp.check(pg_temp.pushes('M') = 1 and pg_temp.push_tokens('M') = repeat('m', 40), 'a phone with a live session is told');
delete from auth.sessions where id = pg_temp.sid('M');
select pg_temp.notify('M', 'push-2');
select pg_temp.check(pg_temp.pushes('M') = 1, 'a phone whose session ended is told nothing more');
-- An expired session is as good as gone.
update auth.sessions set not_after = now() - interval '1 hour' where id = '00000000-0000-4000-8000-00000000aa02';
select pg_temp.notify('N', 'push-3');
select pg_temp.check(pg_temp.pushes('N') = 0, 'a phone whose session expired is told nothing');
update auth.sessions set not_after = null where id = '00000000-0000-4000-8000-00000000aa02';
select pg_temp.notify('N', 'push-4');
select pg_temp.check(pg_temp.pushes('N') = 1, 'a phone with a live session is told again');
-- A row from before the binding (session_id null) is told nothing.
insert into public.device_push_tokens (token, user_id, platform) values (repeat('l', 40), pg_temp.id('L'), 'ios');
select pg_temp.notify('L', 'push-5');
select pg_temp.check(pg_temp.pushes('L') = 0, 'a registration from before the binding is told nothing');
-- Housekeeping removes exactly the dead and the unbound rows.
select pg_temp.check(public.push_tokens_housekeeping() = 2, 'housekeeping removes the ended session''s phone and the unbound row');
select pg_temp.check((select array_agg(token order by token) = array[repeat('n', 40)] from public.device_push_tokens), 'the live registration stays');
select pg_temp.check(public.push_tokens_housekeeping() = 0, 'housekeeping is idempotent');

-- ── RESET ──────────────────────────────────────────────────────────────────────────────────────
delete from net.http_requests;
-- Sessions opened from an e-mailed link, or with no amr at all, are refused without spending the budget.
select pg_temp.act('M', 'aal1', array['recovery']);
select pg_temp.check((public.request_mfa_reset()) = jsonb_build_object('sent', false, 'reason', 'password_session_required'), 'a recovery-link session is refused');
select pg_temp.act('M', 'aal1', array['magiclink']);
select pg_temp.check((public.request_mfa_reset()) ->> 'reason' = 'password_session_required', 'a magic-link session is refused');
select pg_temp.act('M', 'aal1', array['otp']);
select pg_temp.check((public.request_mfa_reset()) ->> 'reason' = 'password_session_required', 'a one-time-code session is refused');
select pg_temp.act('M', 'aal1', null);
select pg_temp.check((public.request_mfa_reset()) ->> 'reason' = 'password_session_required', 'a session with no amr is refused');
select pg_temp.check(pg_temp.reset_tokens('M') = 0 and (select count(*) from net.http_requests) = 0, 'a refused request issues no link and sends no mail');
-- A member with no factor still hears there is nothing to reset, whatever the session.
select pg_temp.act('N', 'aal1', array['recovery']);
select pg_temp.check((public.request_mfa_reset()) ->> 'reason' = 'no_factor', 'nothing to reset for a member with no factor');
-- Staff are never reset by e-mail, even from a password session.
select pg_temp.act('S', 'aal1', array['password']);
select pg_temp.check((public.request_mfa_reset()) = jsonb_build_object('sent', false, 'reason', 'staff_contact_admin'), 'a console worker is refused');
select pg_temp.act('A', 'aal1', array['password']);
select pg_temp.check((public.request_mfa_reset()) = jsonb_build_object('sent', false, 'reason', 'staff_contact_admin'), 'an administrator is refused');
select pg_temp.act('B', 'aal1', array['password']);
select pg_temp.check((public.request_mfa_reset()) = jsonb_build_object('sent', false, 'reason', 'staff_contact_admin'), 'a HIMMIH Business staff role is refused');
select pg_temp.check(pg_temp.reset_tokens('S') = 0 and pg_temp.reset_tokens('A') = 0 and pg_temp.reset_tokens('B') = 0
                     and (select count(*) from net.http_requests) = 0, 'staff refusals issue no link');
-- A former worker (the row no longer active) is a member again and is served.
select pg_temp.act('W', 'aal1', array['password']);
select pg_temp.check((public.request_mfa_reset()) ->> 'sent' = 'true', 'a former worker is served like any member');
delete from net.http_requests;
-- A password session is served (the refusals above did not count against the budget); so is Google / Apple sign-in.
select pg_temp.act('M', 'aal1', array['password']);
select pg_temp.check((public.request_mfa_reset()) ->> 'sent' = 'true', 'a password session is served');
select pg_temp.check(pg_temp.reset_tokens('M') = 1 and pg_temp.mailed_token('M') is not null, 'one link issued and mailed to M');
-- A Google / Apple identity linked on or after enrolment is the mailbox again: its session is refused.
insert into auth.identities (user_id, provider, created_at) values (pg_temp.id('O'), 'google', now());
select pg_temp.act('O', 'aal1', array['oauth']);
select pg_temp.check((public.request_mfa_reset()) ->> 'reason' = 'password_session_required', 'an oauth session through an identity linked after enrolment is refused');
select pg_temp.check(pg_temp.reset_tokens('O') = 0, 'that refusal issued no link');
delete from auth.identities where user_id = pg_temp.id('O');
-- An identity the account held before enrolling is a credential.
insert into auth.identities (user_id, provider, created_at) values (pg_temp.id('O'), 'apple', now() - interval '1 day');
select pg_temp.act('O', 'aal1', array['oauth']);
select pg_temp.check((public.request_mfa_reset()) ->> 'sent' = 'true', 'an oauth session is served');
select pg_temp.check(pg_temp.reset_tokens('O') = 1, 'one link issued for O');
select pg_temp.act_none();
-- Redeem: a member's link removes the factors; a staff account's link is spent and removes nothing.
select set_config('test.token_M', pg_temp.mailed_token('M'), true);
set local role anon;
select pg_temp.check((public.redeem_mfa_reset(current_setting('test.token_M'))) = jsonb_build_object('ok', true), 'M''s link is redeemed');
reset role;
select pg_temp.check(not exists (select 1 from auth.mfa_factors where user_id = pg_temp.id('M')), 'M''s factors are gone');
insert into public.mfa_reset_tokens (user_id, token_hash, expires_at)
values (pg_temp.id('S'), encode(extensions.digest(repeat('ab', 32), 'sha256'), 'hex'), now() + interval '30 minutes');
set local role anon;
select pg_temp.check((public.redeem_mfa_reset(repeat('ab', 32))) = jsonb_build_object('ok', false), 'a staff account''s link answers the generic refusal');
reset role;
select pg_temp.check(exists (select 1 from auth.mfa_factors where user_id = pg_temp.id('S') and status = 'verified'), 'the staff account keeps its factor');
select pg_temp.check((select used_at is not null from public.mfa_reset_tokens where user_id = pg_temp.id('S')), 'the staff account''s link is spent');
set local role anon;
select pg_temp.check((public.redeem_mfa_reset(repeat('ab', 32))) = jsonb_build_object('ok', false), 'a spent link stays spent');
reset role;
-- The same for a link held by an account that only has a Business staff role.
insert into public.mfa_reset_tokens (user_id, token_hash, expires_at)
values (pg_temp.id('B'), encode(extensions.digest(repeat('cd', 32), 'sha256'), 'hex'), now() + interval '30 minutes');
set local role anon;
select pg_temp.check((public.redeem_mfa_reset(repeat('cd', 32))) = jsonb_build_object('ok', false), 'a Business staff account''s link answers the generic refusal');
reset role;
select pg_temp.check(exists (select 1 from auth.mfa_factors where user_id = pg_temp.id('B') and status = 'verified'), 'the Business staff account keeps its factor');

-- ── TABLES ─────────────────────────────────────────────────────────────────────────────────────
-- O keeps a verified factor (M's went with the redeem above): the enrolled member of these checks.
select pg_temp.act_none();
select pg_temp.notify('O', 'tables-1');
select pg_temp.notify('N', 'tables-2');
-- Reads: nothing at aal1, everything at aal2; a member with no factor is unaffected.
select pg_temp.act('O', 'aal1');
set local role authenticated;
select pg_temp.check((select count(*) = 0 from public.notifications where user_id = pg_temp.id('O')), 'an enrolled member at aal1 reads no notification');
select pg_temp.check(pg_temp.rows_changed(format('update public.notifications set is_read = true where user_id = %L', pg_temp.id('O'))) = 0,
  'an enrolled member at aal1 updates nothing');
reset role;
select pg_temp.act('O', 'aal2', array['password', 'totp']);
set local role authenticated;
select pg_temp.check((select count(*) = 1 from public.notifications where user_id = pg_temp.id('O')), 'an enrolled member at aal2 reads their notifications');
reset role;
select pg_temp.act('N', 'aal1');
set local role authenticated;
select pg_temp.check((select count(*) >= 1 from public.notifications where user_id = pg_temp.id('N')), 'a member with no factor reads theirs at aal1');
-- Marking read keeps working: for a member with no factor, and for an enrolled member past the gate.
select pg_temp.check(pg_temp.rows_changed(format('update public.notifications set is_read = true where user_id = %L', pg_temp.id('N'))) >= 1,
  'a member with no factor marks notifications read at aal1');
reset role;
select pg_temp.act('O', 'aal2', array['password', 'totp']);
set local role authenticated;
select pg_temp.check(pg_temp.rows_changed(format('update public.notifications set is_read = true where user_id = %L', pg_temp.id('O'))) = 1,
  'an enrolled member at aal2 marks notifications read');
reset role;
select pg_temp.act_none();
select pg_temp.check((select bool_and(is_read) from public.notifications where user_id in (pg_temp.id('O'), pg_temp.id('N'))), 'both marks were kept');
update public.notifications set is_read = false where user_id in (pg_temp.id('O'), pg_temp.id('N'));
-- Writes: refused at aal1 (the row-level security refusal), accepted at aal2.
select pg_temp.act('O', 'aal1');
set local role authenticated;
select pg_temp.expect_state(format($q$insert into public.dating_profiles (user_id, participating) values (%L, true)$q$, pg_temp.id('O')), '42501');
select pg_temp.expect_state(format($q$insert into public.saved_collections (user_id, name) values (%L, 'Lisboa')$q$, pg_temp.id('O')), '42501');
reset role;
select pg_temp.act('O', 'aal2', array['password', 'totp']);
set local role authenticated;
insert into public.dating_profiles (user_id, participating) values (pg_temp.id('O'), true);
insert into public.saved_collections (user_id, name) values (pg_temp.id('O'), 'Lisboa');
select pg_temp.check((select count(*) = 1 from public.dating_profiles where user_id = pg_temp.id('O')), 'an enrolled member at aal2 writes');
reset role;
select pg_temp.act('O', 'aal1');
set local role authenticated;
select pg_temp.check((select count(*) = 0 from public.dating_profiles where user_id = pg_temp.id('O')), 'what was written is invisible again at aal1');
select pg_temp.check(pg_temp.rows_changed(format('delete from public.dating_profiles where user_id = %L', pg_temp.id('O'))) = 0, 'and cannot be deleted at aal1');
reset role;
select pg_temp.act('N', 'aal1');
set local role authenticated;
insert into public.dating_profiles (user_id, participating) values (pg_temp.id('N'), true);
select pg_temp.check((select count(*) = 1 from public.dating_profiles where user_id = pg_temp.id('N')), 'a member with no factor writes at aal1');
reset role;
select pg_temp.act_none();
-- The policy sits on every covered table this database has, as intended, and nowhere else.
select pg_temp.check((
  select count(*) = 0
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity and c.relname = any (pg_temp.covered_tables())
     and not exists (
       select 1 from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'second_factor_when_enrolled'
          and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL' and p.roles = '{authenticated}'::name[]
          and p.qual = '( SELECT session_has_second_factor() AS session_has_second_factor)'
          and p.with_check = '( SELECT session_has_second_factor() AS session_has_second_factor)')),
  'every covered table with RLS carries the restrictive policy, for authenticated, on every command');
select pg_temp.check((select count(*) >= 10 from pg_policies where policyname = 'second_factor_when_enrolled'), 'this database carries the policy on its covered tables');
select pg_temp.check((select count(*) = 0 from pg_policies p where p.policyname = 'second_factor_when_enrolled' and not (p.schemaname = 'public' and p.tablename = any (pg_temp.covered_tables()))),
  'no table outside the list carries it');
select pg_temp.check((select count(*) = 0 from pg_policies p where p.policyname = 'second_factor_when_enrolled'
   and (p.tablename in ('profiles', 'activation_requests', 'workers', 'user_roles') or p.tablename ~ '^(ad|ads|organization|business|talent)_')),
  'never on profiles, the reactivation requests, the staff tables, HIMMIH Ads or HIMMIH Business');
-- Once per statement: the helper is an initplan, not a per-row call.
select pg_temp.act('O', 'aal1');
set local role authenticated;
select pg_temp.check(pg_temp.plan_has_initplan(format('select * from public.notifications where user_id = %L', pg_temp.id('O'))), 'the policy''s subselect is an initplan');
reset role;
select pg_temp.act_none();

-- ── PULSE ──────────────────────────────────────────────────────────────────────────────────────
-- Before the second factor the pulse answers nothing (never "nothing unread", which the edge would cache for the
-- account); past it, and for a member with no factor, it answers as before.
select pg_temp.act('O', 'aal1');
set local role authenticated;
select pg_temp.check(public.session_pulse() is null, 'an enrolled member at aal1 gets no pulse');
reset role;
select pg_temp.act('O', 'aal2', array['password', 'totp']);
set local role authenticated;
select pg_temp.check((public.session_pulse()) ->> 'unread_notifications' = 'true', 'an enrolled member at aal2 gets the pulse, unread notification included');
select pg_temp.check((select array_agg(k order by k) from jsonb_object_keys(public.session_pulse()) k)
                     = array['next_session', 'pending_compliance', 'unread_messages', 'unread_notifications'], 'the pulse keeps its four keys');
reset role;
select pg_temp.act('N', 'aal1');
set local role authenticated;
select pg_temp.check(jsonb_typeof(public.session_pulse()) = 'object', 'a member with no factor gets the pulse at aal1');
reset role;
select pg_temp.act_none();
select pg_temp.check(public.session_pulse() is null, 'no session, no pulse (as before)');
select pg_temp.check((select not p.prosecdef and p.provolatile = 's' from pg_proc p where p.oid = 'public.session_pulse()'::regprocedure),
  'the pulse is still a STABLE SECURITY INVOKER function (PostgREST serves it over GET)');

-- ── GRANTS ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check(has_function_privilege('authenticated', 'public.session_has_second_factor()', 'execute')
                     and not has_function_privilege('anon', 'public.session_has_second_factor()', 'execute'),
  'members may ask the question; anon may not');
select pg_temp.check(not has_function_privilege('authenticated', 'public.require_second_factor()', 'execute')
                     and not has_function_privilege('authenticated', 'public.require_live_session()', 'execute')
                     and not has_function_privilege('authenticated', 'public.session_first_factor_is_credential()', 'execute')
                     and not has_function_privilege('authenticated', 'public.push_tokens_housekeeping()', 'execute')
                     and not has_function_privilege('anon', 'public.require_second_factor()', 'execute')
                     and not has_function_privilege('anon', 'public.require_live_session()', 'execute')
                     and not has_function_privilege('anon', 'public.session_first_factor_is_credential()', 'execute')
                     and not has_function_privilege('anon', 'public.push_tokens_housekeeping()', 'execute'),
  'the guards, the credential check and the housekeeping are no client''s to call');
select pg_temp.check(has_function_privilege('authenticated', 'public.account_delete_self()', 'execute')
                     and has_function_privilege('authenticated', 'public.push_register_device(text, text, text)', 'execute')
                     and has_function_privilege('authenticated', 'public.request_mfa_reset()', 'execute')
                     and has_function_privilege('anon', 'public.redeem_mfa_reset(text)', 'execute')
                     and not has_function_privilege('anon', 'public.account_delete_self()', 'execute')
                     and not has_function_privilege('anon', 'public.push_register_device(text, text, text)', 'execute')
                     and not has_function_privilege('anon', 'public.request_mfa_reset()', 'execute'),
  'the member functions keep their grants');
select pg_temp.check(not has_table_privilege('authenticated', 'public.device_push_tokens', 'select,insert,update,delete')
                     and not has_table_privilege('anon', 'public.device_push_tokens', 'select,insert,update,delete'),
  'the registrations table is still reached through its functions only');

do $$ begin raise notice 'ALL SECOND FACTOR TESTS PASSED'; end $$;
rollback;
