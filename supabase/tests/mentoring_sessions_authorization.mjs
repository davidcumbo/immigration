#!/usr/bin/env node
/**
 * Mentoring by video (1-to-1) — LIVE-database authorization suite.
 *
 *   node supabase/tests/mentoring_sessions_authorization.mjs
 *
 * What the disposable-database suite (supabase/tests/mentoring_sessions.sql) cannot prove is what
 * PRODUCTION does: the grants the project's ALTER DEFAULT PRIVILEGES leave behind, the event
 * trigger that attaches text validation to a new table, the real booking guards, the real blocking
 * and ban primitives, and the real rows. This file runs the rules of
 * supabase/migrations/20261015120000_mentoring_video_sessions.sql against the live database inside
 * ONE transaction that is rolled back, impersonating people the way PostgREST does.
 *
 * Self-contained: when the migration is not applied yet (to_regclass('public.mentoring_sessions')
 * is null) its text is read from disk and executed inside the same transaction, then the checks
 * run, then everything rolls back — nothing is applied, and a last query proves the table and the
 * column are gone. After the owner applies the migration the same file runs unchanged against the
 * live objects.
 *
 * Groups:
 *   SETUP      synthetic people (no auth.users row is needed: profiles.id carries no such key), a
 *              business WITHOUT a zone, an active service (written as an admin: the moderation
 *              trigger parks anybody else's new service as pending, and the booking guard needs an
 *              active one), seven bookings requested by their customers under the authenticated
 *              role through the booking guard (born pending) and decided by the server path.
 *   GRANTS     anon and PUBLIC hold EXECUTE on nothing; authenticated on exactly the four signed-in
 *              functions; service_role on every job function (aclexplode dump as INFO lines).
 *   TABLE      RLS on, zero policies, no client grants; a client's SELECT and a client's call to a
 *              job function are insufficient_privilege.
 *   REAL ROWS  the latest approved production booking with a distinct owner: a stranger and a
 *              random id read exactly alike; the customer is the client, the owner the mentor.
 *   CLOCK      no zone -> unavailable to both; after hub_set_timezone('Europe/Lisbon') as the owner
 *              the states follow the database clock on the Lisbon wall clock.
 *   PAIR       a block between the pair, a banned customer and a self-booking: unavailable.
 *   SERVICE    materialize -> provision_claim -> provision_record (mentor, then client releasing
 *              the lease) -> ready; each party gets its own sealed token and never the other's;
 *              mark_joined; close_claim/close_record; a closed row no longer speaks for the
 *              booking and materialize creates a fresh one.
 *   TIMEZONE   an invalid zone is refused with hint timezone_invalid; a user without a business is
 *              refused; the 10-an-hour throttle refuses the eleventh call.
 *   DURATION   every distinct production services.duration parses into 15..180 minutes.
 *
 * Credentials: SUPABASE_ACCESS_TOKEN from the environment, else the gitignored .mcp.json of this
 * checkout, else the main checkout's (a git worktree has none). The token is never printed.
 * MENTORING_MIGRATION_PATH points the injection at another copy of the migration: a sabotaged copy
 * (a stranger let through the party check) must make this suite FAIL, which is how the suite
 * itself was proven on 2026-10-15.
 *
 * Machine rules honoured: no build, no vitest, no install, no git write.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, resolve } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'aqntoiismiwfjnknjhyk';
const MIGRATION_PATH = process.env.MENTORING_MIGRATION_PATH
  || resolve(REPO, 'supabase', 'migrations', '20261015120000_mentoring_video_sessions.sql');
// A worktree has no .mcp.json of its own: the main checkout's is the fallback.
const TOKEN_FILES = [
  resolve(REPO, '.mcp.json'),
  'C:/Users/Dav HUSTLER/Documents/IMMIGRATION/Immigration project/.mcp.json',
];

function accessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  for (const file of TOKEN_FILES) {
    try {
      const token = JSON.parse(readFileSync(file, 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
      if (token) return token;
    } catch {
      // not here; try the next location
    }
  }
  console.error('No SUPABASE_ACCESS_TOKEN in the environment and no .mcp.json to read it from.');
  process.exit(2);
}

const token = accessToken();

async function query(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
}

// The migration text is spliced into the SQL by concatenation — never by String.replace with a
// string replacement, whose `$` patterns would mangle the `$$` function bodies.
const INJECT_TAG = '$mentoring_migration$';

function migrationText() {
  let text;
  try {
    text = readFileSync(MIGRATION_PATH, 'utf8');
  } catch (err) {
    console.error(`Cannot read the migration at ${MIGRATION_PATH}: ${err.message}`);
    process.exit(2);
  }
  if (/^\s*(begin|commit)\s*;/im.test(text)) {
    console.error('The migration carries its own begin/commit; this suite would not roll it back.');
    process.exit(2);
  }
  for (const tag of [INJECT_TAG, '$inject$']) {
    if (text.includes(tag)) {
      console.error(`The migration contains ${tag}, the dollar quote this suite wraps it in.`);
      process.exit(2);
    }
  }
  return text;
}

const sqlLiteral = (s) => `'${String(s).replace(/'/g, "''")}'`;

// ---------------------------------------------------------------------------
// Helpers: the result table and the pg_temp functions. Everything a client role will need is
// granted HERE, while the session still holds the privileges to grant it: `set local role
// authenticated` drops the right to write the scratch table and to call the helpers.
// ---------------------------------------------------------------------------
const helpers = `
create temp table results (
  ts timestamptz not null default clock_timestamp(),
  grp text not null,
  check_name text not null,
  outcome text not null
) on commit drop;
grant insert, select on results to authenticated;

create function pg_temp.rec(p_grp text, p_name text, p_outcome text) returns void language plpgsql as $h$
begin
  insert into results (grp, check_name, outcome) values (p_grp, p_name, p_outcome);
end $h$;

-- PASS when the condition is true; FAIL when false OR NULL (a NULL verdict is no verdict).
create function pg_temp.ok(p_grp text, p_name text, p_cond boolean, p_detail text default null) returns void language plpgsql as $h$
begin
  perform pg_temp.rec(p_grp, p_name, case when p_cond then 'PASS' else 'FAIL' end || coalesce(' - ' || p_detail, ''));
end $h$;

-- PASS when the statement raises with that SQLSTATE or a message matching the pattern.
create function pg_temp.refused(p_grp text, p_name text, p_sql text, p_pattern text) returns void language plpgsql as $h$
begin
  execute p_sql;
  perform pg_temp.rec(p_grp, p_name, 'FAIL - allowed');
exception when others then
  if sqlstate = p_pattern or sqlerrm ~* p_pattern then
    perform pg_temp.rec(p_grp, p_name, 'PASS - refused ' || sqlstate);
  else
    perform pg_temp.rec(p_grp, p_name, 'FAIL - wrong error ' || sqlstate || ': ' || left(sqlerrm, 200));
  end if;
end $h$;

-- Impersonate a signed-in person the way PostgREST does: the JWT claims, then the role.
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $h$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  execute 'set local role authenticated';
end $h$;

-- The server path: no JWT, the session's own role (what the Worker's service connection is).
create function pg_temp.svc() returns void language plpgsql as $h$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $h$;

create function pg_temp.keep(p_name text, p_value text) returns void language plpgsql as $h$
begin
  perform set_config('mentoring_test.' || p_name, p_value, false);
end $h$;

create function pg_temp.id(p_name text) returns uuid language plpgsql stable as $h$
begin
  return nullif(current_setting('mentoring_test.' || p_name, true), '')::uuid;
end $h$;

-- T is the minute the transaction started; every instant in this file is T + an offset.
create function pg_temp.t(p_offset interval default interval '0') returns timestamptz language plpgsql stable as $h$
begin
  return current_setting('mentoring_test.t')::timestamptz + p_offset;
end $h$;

create function pg_temp.ticket(p_name text) returns jsonb language plpgsql as $h$
begin
  return public.mentoring_join_ticket(pg_temp.id(p_name));
end $h$;

grant execute on all functions in schema pg_temp to authenticated;`;

// ---------------------------------------------------------------------------
// The migration, when the database does not have it yet.
// ---------------------------------------------------------------------------
function injection(migration) {
  return `
do $inject$
begin
  if to_regclass('public.mentoring_sessions') is null then
    execute ${INJECT_TAG}${migration}${INJECT_TAG};
    perform pg_temp.rec('SETUP', 'migration', 'INFO - not applied in this database: ' || ${sqlLiteral(basename(MIGRATION_PATH))} || ' injected inside this transaction (rolled back at the end)');
  else
    perform pg_temp.rec('SETUP', 'migration', 'INFO - already applied in this database: the live objects are under test');
  end if;
end $inject$;`;
}

// ---------------------------------------------------------------------------
// SETUP — the synthetic fixture. Bookings are requested by their customers under the
// authenticated role, through the real guard (born pending), then decided by the server path.
// The business is born WITHOUT a time zone.
// ---------------------------------------------------------------------------
const setup = `
do $g$
declare
  v_t     timestamptz := date_trunc('minute', now());
  v_ad    uuid := gen_random_uuid();
  v_ow    uuid := gen_random_uuid();
  v_cu    uuid := gen_random_uuid();
  v_c2    uuid := gen_random_uuid();
  v_bu    uuid := gen_random_uuid();
  v_st    uuid := gen_random_uuid();
  v_biz   uuid;
  v_svc   uuid;
  v_id    uuid;
  v_who   uuid;
  v_local timestamp;
  v_hours text[] := '{}';
  -- booking name, customer, slot as an offset from T (Lisbon wall clock), decided status
  v_plan  text[][] := array[
    array['early', 'cu', '2 hours',    'approved'],
    array['in',    'cu', '-5 minutes', 'approved'],
    array['done',  'cu', '-2 hours',   'completed'],
    array['pend',  'cu', '1 hour',     'pending'],
    array['self',  'ow', '30 minutes', 'approved'],
    array['blk',   'c2', '40 minutes', 'approved'],
    array['ban',   'bu', '45 minutes', 'approved']];
  i int;
begin
  perform pg_temp.svc();
  perform pg_temp.keep('t', v_t::text);
  insert into public.profiles (id, full_name) values
    (v_ad, 'Mentoring Suite Admin'), (v_ow, 'Mentoring Suite Owner'), (v_cu, 'Mentoring Suite Customer'),
    (v_c2, 'Mentoring Suite Blocker'), (v_bu, 'Mentoring Suite Banned'), (v_st, 'Mentoring Suite Stranger');
  insert into public.user_roles (user_id, role) values (v_ad, 'admin');
  perform pg_temp.keep('ad', v_ad::text);
  perform pg_temp.keep('ow', v_ow::text);
  perform pg_temp.keep('cu', v_cu::text);
  perform pg_temp.keep('c2', v_c2::text);
  perform pg_temp.keep('bu', v_bu::text);
  perform pg_temp.keep('st', v_st::text);

  -- The business, by the server path: the moderation guard lets it be born active. No zone.
  insert into public.business_profiles (owner_id, name, business_name, status)
  values (v_ow, 'Mentoring Suite Business', 'Mentoring Suite Business', 'active')
  returning id into v_biz;
  perform pg_temp.keep('biz', v_biz::text);

  -- The hours the bookings will take, as the service editor would list them.
  for i in 1 .. array_length(v_plan, 1) loop
    v_local := (v_t + v_plan[i][3]::interval) at time zone 'Europe/Lisbon';
    v_hours := v_hours || to_char(v_local, 'HH24:MI');
  end loop;

  -- The service, written as an admin so enforce_service_moderation keeps it active.
  perform set_config('request.jwt.claim.sub', v_ad::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_ad, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  insert into public.services (business_id, title, status, duration, available_days, available_hours)
  values (v_biz, 'Mentoria por video', 'active', '60 minutos', array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], v_hours)
  returning id into v_svc;
  perform pg_temp.svc();
  perform pg_temp.keep('svc', v_svc::text);
  perform pg_temp.ok('SETUP', 'the fixture service is active (written as an admin)',
    (select s.status = 'active' from public.services s where s.id = v_svc));

  -- The bookings: each customer asks under the authenticated role; the guard makes it pending;
  -- the server path decides it (the owner's approval screen, in production).
  for i in 1 .. array_length(v_plan, 1) loop
    v_who := pg_temp.id(v_plan[i][2]);
    v_local := (v_t + v_plan[i][3]::interval) at time zone 'Europe/Lisbon';
    perform pg_temp.act(v_who);
    insert into public.bookings (user_id, business_id, service_id, booking_date, booking_time)
    values (v_who, v_biz, v_svc, v_local::date, v_local::time)
    returning id into v_id;
    perform pg_temp.svc();
    if v_plan[i][4] <> 'pending' then
      update public.bookings set status = v_plan[i][4] where id = v_id;
    end if;
    perform pg_temp.keep(v_plan[i][1], v_id::text);
  end loop;
  perform pg_temp.ok('SETUP', 'seven bookings through the guard: five approved, one completed, one pending',
    (select count(*) from public.bookings b where b.business_id = v_biz) = 7
    and (select count(*) from public.bookings b where b.business_id = v_biz and b.status = 'approved') = 5
    and (select b.status from public.bookings b where b.id = pg_temp.id('done')) = 'completed'
    and (select b.status from public.bookings b where b.id = pg_temp.id('pend')) = 'pending');
  perform pg_temp.ok('SETUP', 'the business has no time zone yet',
    (select bp.timezone is null from public.business_profiles bp where bp.id = v_biz));
  perform pg_temp.rec('SETUP', 'fixture', 'INFO - T=' || v_t::text || ' business=' || v_biz || ' service hours=' || array_to_string(v_hours, ','));
exception when others then
  perform pg_temp.rec('SETUP', 'group aborted', 'FAIL - ' || sqlstate || ' ' || left(sqlerrm, 300));
end $g$;`;

// ---------------------------------------------------------------------------
// GRANTS — who may execute what. has_function_privilege is the verdict (it sees PUBLIC and
// membership); the aclexplode dump is the record.
// ---------------------------------------------------------------------------
const grants = `
do $g$
declare
  r record;
  v_all    text[] := '{}';
  v_anon   text[] := '{}';
  v_public text[] := '{}';
  v_auth   text[] := '{}';
  v_svc    text[] := '{}';
  v_expected_auth text[] := array['hub_set_timezone', 'mentoring_join_ticket', 'mentoring_mark_joined', 'mentoring_upcoming'];
  v_expected_svc  text[] := array['mentoring_close_claim', 'mentoring_close_record', 'mentoring_materialize_due', 'mentoring_on_demand_claim',
                                  'mentoring_provision_claim', 'mentoring_provision_fail', 'mentoring_provision_record'];
begin
  perform pg_temp.svc();
  for r in
    select p.proname,
           has_function_privilege('anon', p.oid, 'EXECUTE') as anon_x,
           has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_x,
           has_function_privilege('service_role', p.oid, 'EXECUTE') as svc_x,
           exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                    where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public_x,
           coalesce((select string_agg(coalesce(rr.rolname, 'PUBLIC') || ':' || a.privilege_type, ' ' order by rr.rolname nulls first)
                       from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                       left join pg_roles rr on rr.oid = a.grantee), '-') as acl
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and (p.proname like 'mentoring\\_%' or p.proname in ('hub_set_timezone', 'validate_business_timezone'))
     order by p.proname
  loop
    v_all := v_all || r.proname;
    perform pg_temp.rec('GRANTS', 'acl ' || r.proname, 'INFO - ' || r.acl);
    if r.anon_x then v_anon := v_anon || r.proname; end if;
    if r.public_x then v_public := v_public || r.proname; end if;
    if r.auth_x then v_auth := v_auth || r.proname; end if;
    if r.svc_x then v_svc := v_svc || r.proname; end if;
  end loop;
  perform pg_temp.ok('GRANTS', 'the mentoring functions, hub_set_timezone and validate_business_timezone exist',
    cardinality(v_all) >= 17, cardinality(v_all)::text || ' functions');
  perform pg_temp.ok('GRANTS', 'anon holds EXECUTE on none of them',
    cardinality(v_anon) = 0, coalesce(nullif(array_to_string(v_anon, ', '), ''), 'none'));
  perform pg_temp.ok('GRANTS', 'PUBLIC holds EXECUTE on none of them',
    cardinality(v_public) = 0, coalesce(nullif(array_to_string(v_public, ', '), ''), 'none'));
  perform pg_temp.ok('GRANTS', 'authenticated holds EXECUTE on exactly mentoring_join_ticket, mentoring_mark_joined, mentoring_upcoming, hub_set_timezone',
    (select array_agg(x order by x) from unnest(v_auth) x) = v_expected_auth, array_to_string(v_auth, ', '));
  perform pg_temp.ok('GRANTS', 'service_role holds EXECUTE on every service function',
    v_expected_svc <@ v_svc, array_to_string(v_svc, ', '));
  perform pg_temp.ok('GRANTS', 'exactly one overload of mentoring_provision_record (the six-argument draft would keep default grants)',
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'mentoring_provision_record') = 1);
exception when others then
  perform pg_temp.rec('GRANTS', 'group aborted', 'FAIL - ' || sqlstate || ' ' || left(sqlerrm, 300));
end $g$;`;

// ---------------------------------------------------------------------------
// TABLE — fails closed: RLS on, no policy, no client grant, and the client role is refused.
// ---------------------------------------------------------------------------
const table = `
do $g$
begin
  perform pg_temp.svc();
  perform pg_temp.ok('TABLE', 'RLS is on',
    (select c.relrowsecurity from pg_class c where c.oid = 'public.mentoring_sessions'::regclass));
  perform pg_temp.ok('TABLE', 'zero policies',
    (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = 'mentoring_sessions') = 0);
  perform pg_temp.ok('TABLE', 'anon holds no privilege on it',
    not has_table_privilege('anon', 'public.mentoring_sessions', 'SELECT, INSERT, UPDATE, DELETE'));
  perform pg_temp.ok('TABLE', 'authenticated holds no privilege on it',
    not has_table_privilege('authenticated', 'public.mentoring_sessions', 'SELECT, INSERT, UPDATE, DELETE'));
  perform pg_temp.ok('TABLE', 'service_role reaches it',
    has_table_privilege('service_role', 'public.mentoring_sessions', 'SELECT')
    and has_table_privilege('service_role', 'public.mentoring_sessions', 'INSERT')
    and has_table_privilege('service_role', 'public.mentoring_sessions', 'UPDATE')
    and has_table_privilege('service_role', 'public.mentoring_sessions', 'DELETE'));
  perform pg_temp.rec('TABLE', 'grants', 'INFO - ' || coalesce((select string_agg(g.grantee || ':' || g.privilege_type, ' ' order by g.grantee, g.privilege_type)
    from information_schema.role_table_grants g where g.table_schema = 'public' and g.table_name = 'mentoring_sessions'), '-'));
  perform pg_temp.rec('TABLE', 'triggers', 'INFO - ' || coalesce((select string_agg(t.tgname, ' ' order by t.tgname)
    from pg_trigger t where t.tgrelid = 'public.mentoring_sessions'::regclass and not t.tgisinternal), '-'));

  perform pg_temp.act(pg_temp.id('cu'));
  perform pg_temp.refused('TABLE', 'a client''s SELECT on mentoring_sessions -> insufficient_privilege',
    'select count(*) from public.mentoring_sessions', '42501');
  perform pg_temp.refused('TABLE', 'a client calling mentoring_provision_claim -> insufficient_privilege',
    'select public.mentoring_provision_claim(1, 60)', '42501');
  perform pg_temp.refused('TABLE', 'a client calling mentoring_provision_record -> insufficient_privilege',
    format('select public.mentoring_provision_record(%L, %L, %L, null, null, null)', gen_random_uuid(), gen_random_uuid(), 'x'), '42501');
  perform pg_temp.refused('TABLE', 'a client calling mentoring_booking_facts (internal) -> insufficient_privilege',
    format('select * from public.mentoring_booking_facts(%L)', pg_temp.id('in')), '42501');
  perform pg_temp.svc();
exception when others then
  perform pg_temp.rec('TABLE', 'group aborted', 'FAIL - ' || sqlstate || ' ' || left(sqlerrm, 300));
end $g$;`;

// ---------------------------------------------------------------------------
// REAL ROWS — the latest approved production booking whose business has an owner distinct from
// the customer (and an eligible pair). Only the ticket, which is read-only, is exercised as them.
// ---------------------------------------------------------------------------
const realRows = `
do $g$
declare
  v          record;
  v_stranger jsonb;
  v_random   jsonb;
  v_cu       jsonb;
  v_ow       jsonb;
begin
  perform pg_temp.svc();
  select b.id as booking_id, b.user_id as client_id, bp.owner_id as mentor_id, bp.id as business_id,
         bp.timezone, b.booking_date, b.booking_time
    into v
    from public.bookings b
    join public.business_profiles bp on bp.id = b.business_id
   where b.status = 'approved'
     and bp.owner_id is not null
     and bp.owner_id <> b.user_id
     and bp.id <> pg_temp.id('biz')
     and exists (select 1 from public.profiles pm where pm.id = bp.owner_id)
     and exists (select 1 from public.profiles pc where pc.id = b.user_id)
     and not public.users_are_blocked(b.user_id, bp.owner_id)
     and not public.business_account_blocked(b.user_id)
     and not public.business_account_blocked(bp.owner_id)
   order by b.created_at desc
   limit 1;
  if v.booking_id is null then
    perform pg_temp.rec('REAL ROWS', 'latest approved booking with a distinct owner', 'SKIP - none in this database');
    return;
  end if;
  perform pg_temp.rec('REAL ROWS', 'fixture', 'INFO - booking ' || v.booking_id || ' on ' || v.booking_date || ' ' || v.booking_time
    || ', business zone ' || coalesce(v.timezone, '<none>'));

  if v.timezone is null then
    -- Before the owner records a zone the booking has no instant: unavailable to both parties.
    perform pg_temp.act(v.client_id);
    perform pg_temp.ok('REAL ROWS', 'no zone on the real business: the customer gets unavailable',
      public.mentoring_join_ticket(v.booking_id) = '{"state":"unavailable"}'::jsonb);
    perform pg_temp.act(v.mentor_id);
    perform pg_temp.ok('REAL ROWS', 'no zone on the real business: the owner gets unavailable',
      public.mentoring_join_ticket(v.booking_id) = '{"state":"unavailable"}'::jsonb);
    perform pg_temp.svc();
    update public.business_profiles set timezone = 'Europe/Lisbon' where id = v.business_id;
    perform pg_temp.rec('REAL ROWS', 'zone', 'INFO - Europe/Lisbon set on the real business inside this transaction only');
  end if;

  perform pg_temp.act(pg_temp.id('st'));
  v_stranger := public.mentoring_join_ticket(v.booking_id);
  v_random   := public.mentoring_join_ticket(gen_random_uuid());
  perform pg_temp.ok('REAL ROWS', 'a stranger gets exactly {"state":"unavailable"}',
    v_stranger = '{"state":"unavailable"}'::jsonb, v_stranger::text);
  perform pg_temp.ok('REAL ROWS', 'a random booking id gets the same shape (nothing to enumerate)',
    v_random = v_stranger and v_random = '{"state":"unavailable"}'::jsonb, v_random::text);

  perform pg_temp.act(v.client_id);
  v_cu := public.mentoring_join_ticket(v.booking_id);
  perform pg_temp.ok('REAL ROWS', 'the customer is the client',
    v_cu ->> 'role' = 'client' and v_cu ->> 'state' <> 'unavailable', 'state ' || coalesce(v_cu ->> 'state', '?'));
  perform pg_temp.ok('REAL ROWS', 'the customer gets a random booking id as unavailable too',
    public.mentoring_join_ticket(gen_random_uuid()) = '{"state":"unavailable"}'::jsonb);

  perform pg_temp.act(v.mentor_id);
  v_ow := public.mentoring_join_ticket(v.booking_id);
  perform pg_temp.ok('REAL ROWS', 'the owner is the mentor',
    v_ow ->> 'role' = 'mentor' and v_ow ->> 'state' <> 'unavailable', 'state ' || coalesce(v_ow ->> 'state', '?'));
  perform pg_temp.ok('REAL ROWS', 'both parties read the same state and the same clock',
    v_ow ->> 'state' = v_cu ->> 'state' and v_ow ->> 'starts_at' = v_cu ->> 'starts_at' and v_ow ->> 'ends_at' = v_cu ->> 'ends_at');
  perform pg_temp.svc();
exception when others then
  perform pg_temp.rec('REAL ROWS', 'group aborted', 'FAIL - ' || sqlstate || ' ' || left(sqlerrm, 300));
end $g$;`;

// ---------------------------------------------------------------------------
// CLOCK — the synthetic business: no zone, then hub_set_timezone('Europe/Lisbon') as the owner.
// ---------------------------------------------------------------------------
const clock = `
do $g$
declare
  v jsonb;
begin
  perform pg_temp.act(pg_temp.id('cu'));
  perform pg_temp.ok('CLOCK', 'no zone: unavailable to the customer, even inside the window',
    pg_temp.ticket('in') = '{"state":"unavailable"}'::jsonb);
  perform pg_temp.act(pg_temp.id('ow'));
  perform pg_temp.ok('CLOCK', 'no zone: unavailable to the owner',
    pg_temp.ticket('in') = '{"state":"unavailable"}'::jsonb);

  -- The owner records the zone through the Hub: their own business, never an id from the browser.
  perform public.hub_set_timezone('Europe/Lisbon');
  perform pg_temp.svc();
  perform pg_temp.ok('CLOCK', 'hub_set_timezone stored Europe/Lisbon on the owner''s business',
    (select bp.timezone = 'Europe/Lisbon' from public.business_profiles bp where bp.id = pg_temp.id('biz')));
  perform pg_temp.ok('CLOCK', 'the Lisbon wall clock converts: summer is UTC+1, winter is UTC',
    public.mentoring_starts_at(date '2026-07-01', time '10:00', 'Europe/Lisbon') = timestamptz '2026-07-01 09:00:00+00'
    and public.mentoring_starts_at(date '2026-12-01', time '10:00', 'Europe/Lisbon') = timestamptz '2026-12-01 10:00:00+00'
    and public.mentoring_starts_at(date '2026-12-01', time '10:00', null) is null);

  perform pg_temp.act(pg_temp.id('cu'));
  v := pg_temp.ticket('early');
  perform pg_temp.ok('CLOCK', 'two hours ahead: too_early', v ->> 'state' = 'too_early', 'state ' || coalesce(v ->> 'state', '?'));
  perform pg_temp.ok('CLOCK', 'too_early carries join_opens_at = starts_at - 10 min, on the Lisbon clock',
    (v ->> 'join_opens_at')::timestamptz = pg_temp.t(interval '110 minutes')
    and (v ->> 'starts_at')::timestamptz = pg_temp.t(interval '2 hours'),
    'join_opens_at ' || coalesce(v ->> 'join_opens_at', '?'));
  perform pg_temp.ok('CLOCK', 'too_early: role client, no session row yet, no token',
    v ->> 'role' = 'client' and v -> 'session_id' = 'null'::jsonb and not (v ? 'token_sealed'));
  v := pg_temp.ticket('in');
  perform pg_temp.ok('CLOCK', 'inside the window, no room yet: not_provisioned', v ->> 'state' = 'not_provisioned', 'state ' || coalesce(v ->> 'state', '?'));
  perform pg_temp.ok('CLOCK', 'ends_at = starts_at + the service''s 60 minutos',
    (v ->> 'ends_at')::timestamptz = pg_temp.t(interval '55 minutes') and (v ->> 'starts_at')::timestamptz = pg_temp.t(interval '-5 minutes'));
  perform pg_temp.ok('CLOCK', 'a completed booking: ended', pg_temp.ticket('done') ->> 'state' = 'ended');
  perform pg_temp.ok('CLOCK', 'a pending booking: not_approved', pg_temp.ticket('pend') ->> 'state' = 'not_approved');

  perform pg_temp.act(pg_temp.id('ow'));
  perform pg_temp.ok('CLOCK', 'the owner reads the same states, as mentor',
    pg_temp.ticket('early') ->> 'state' = 'too_early' and pg_temp.ticket('early') ->> 'role' = 'mentor'
    and pg_temp.ticket('in') ->> 'state' = 'not_provisioned' and pg_temp.ticket('in') ->> 'role' = 'mentor');
  perform pg_temp.act(pg_temp.id('st'));
  perform pg_temp.ok('CLOCK', 'a stranger: unavailable for the synthetic bookings too',
    pg_temp.ticket('in') = '{"state":"unavailable"}'::jsonb and pg_temp.ticket('early') = '{"state":"unavailable"}'::jsonb);
  perform pg_temp.svc();
exception when others then
  perform pg_temp.rec('CLOCK', 'group aborted', 'FAIL - ' || sqlstate || ' ' || left(sqlerrm, 300));
end $g$;`;

// ---------------------------------------------------------------------------
// PAIR — a block between the two, a banned customer, a self-booking.
// ---------------------------------------------------------------------------
const pair = `
do $g$
begin
  perform pg_temp.svc();
  -- The customer blocks the owner: the row user_blocks holds (blocker_id, blocked_id, kind). The
  -- table takes no direct client write (the product path is block_user()), so the server writes it.
  insert into public.user_blocks (blocker_id, blocked_id, kind) values (pg_temp.id('c2'), pg_temp.id('ow'), 'block');
  perform pg_temp.act(pg_temp.id('c2'));
  perform pg_temp.ok('PAIR', 'blocked pair: unavailable to the customer who blocked',
    pg_temp.ticket('blk') = '{"state":"unavailable"}'::jsonb);
  perform pg_temp.act(pg_temp.id('ow'));
  perform pg_temp.ok('PAIR', 'blocked pair: unavailable to the owner',
    pg_temp.ticket('blk') = '{"state":"unavailable"}'::jsonb);
  perform pg_temp.ok('PAIR', 'the block is the pair''s alone: the other customer''s booking is untouched',
    pg_temp.ticket('in') ->> 'state' = 'not_provisioned');
  perform pg_temp.ok('PAIR', 'a self-booking (the owner booked their own service): unavailable',
    pg_temp.ticket('self') = '{"state":"unavailable"}'::jsonb);
  perform pg_temp.ok('PAIR', 'before the ban, the customer''s booking is a booking (too_early)',
    pg_temp.ticket('ban') ->> 'state' = 'too_early');

  perform pg_temp.svc();
  update public.profiles set is_banned = true where id = pg_temp.id('bu');
  perform pg_temp.act(pg_temp.id('bu'));
  perform pg_temp.ok('PAIR', 'banned customer: unavailable to themselves',
    pg_temp.ticket('ban') = '{"state":"unavailable"}'::jsonb);
  perform pg_temp.act(pg_temp.id('ow'));
  perform pg_temp.ok('PAIR', 'banned customer: unavailable to the owner',
    pg_temp.ticket('ban') = '{"state":"unavailable"}'::jsonb);
  perform pg_temp.svc();
exception when others then
  perform pg_temp.rec('PAIR', 'group aborted', 'FAIL - ' || sqlstate || ' ' || left(sqlerrm, 300));
end $g$;`;

// ---------------------------------------------------------------------------
// SERVICE — the Worker's path end to end, with fake provider data, then the two tickets.
// ---------------------------------------------------------------------------
const service = `
do $g$
declare
  v_n     integer;
  v_sid   uuid;
  v_lease uuid;
  v_claim jsonb;
  v_el    jsonb;
  v       jsonb;
begin
  perform pg_temp.svc();
  v_n := public.mentoring_materialize_due(1, array[pg_temp.id('biz')], 50);
  perform pg_temp.ok('SERVICE', 'materialize_due(1 h, this business): exactly the in-window booking', v_n = 1, v_n::text || ' row(s)');
  select s.id into v_sid from public.mentoring_sessions s where s.booking_id = pg_temp.id('in') and s.status = 'scheduled';
  perform pg_temp.keep('sid', coalesce(v_sid::text, ''));
  perform pg_temp.ok('SERVICE', 'its scheduled row: pending, Lisbon, 60 minutes, the booking''s clock',
    (select s.provision_state = 'pending' and s.time_zone = 'Europe/Lisbon' and s.duration_minutes = 60
            and s.starts_at = pg_temp.t(interval '-5 minutes') and s.ends_at = pg_temp.t(interval '55 minutes')
            and s.mentor_id = pg_temp.id('ow') and s.client_id = pg_temp.id('cu')
       from public.mentoring_sessions s where s.id = v_sid));
  perform pg_temp.ok('SERVICE', 'nothing else of this business got a row (self, blocked, banned, pending, completed, too far)',
    (select count(*) from public.mentoring_sessions s where s.business_id = pg_temp.id('biz')) = 1);

  v_claim := public.mentoring_provision_claim(5, 60);
  select e into v_el from jsonb_array_elements(v_claim) e where (e ->> 'session_id')::uuid = v_sid;
  perform pg_temp.ok('SERVICE', 'provision_claim(5, 60) hands out that row with a lease_token',
    v_el is not null and (v_el ->> 'lease_token') is not null, 'batch of ' || jsonb_array_length(v_claim));
  v_lease := (v_el ->> 'lease_token')::uuid;
  perform pg_temp.ok('SERVICE', 'the claim names the parties and the names, and never a token',
    (v_el ->> 'mentor_id')::uuid = pg_temp.id('ow') and (v_el ->> 'client_id')::uuid = pg_temp.id('cu')
    and (v_el ->> 'booking_id')::uuid = pg_temp.id('in')
    and v_el ->> 'mentor_name' = 'Mentoring Suite Owner' and v_el ->> 'client_name' = 'Mentoring Suite Customer'
    and (v_el ->> 'has_mentor_token')::boolean = false and (v_el ->> 'has_client_token')::boolean = false
    and v_claim::text !~* 'token_sealed');
  perform pg_temp.ok('SERVICE', 'a wrong lease is refused and writes nothing',
    not public.mentoring_provision_record(v_sid, gen_random_uuid(), 'rehearsal-mtg', null, null, null)
    and (select s.provider_meeting_id is null and s.lease_token = v_lease from public.mentoring_sessions s where s.id = v_sid));
  perform pg_temp.ok('SERVICE', 'provision_record(meeting rehearsal-mtg, mentor p-m, token bWVudG9y) -> true',
    public.mentoring_provision_record(v_sid, v_lease, 'rehearsal-mtg', 'mentor', 'p-m', 'bWVudG9y'));
  perform pg_temp.ok('SERVICE', 'one token: still pending, lease kept, the sealed bytes stored as sent',
    (select s.provision_state = 'pending' and s.lease_token = v_lease and s.provider_meeting_id = 'rehearsal-mtg'
            and s.mentor_participant_id = 'p-m' and s.mentor_token_sealed = decode('bWVudG9y', 'base64') and s.client_token_sealed is null
       from public.mentoring_sessions s where s.id = v_sid));
  perform pg_temp.ok('SERVICE', 'provision_record(client p-c, token Y2xpZW50, p_release_lease) -> true',
    public.mentoring_provision_record(v_sid, v_lease, null, 'client', 'p-c', 'Y2xpZW50', true));
  perform pg_temp.ok('SERVICE', 'both tokens: provision_state ready, lease released',
    (select s.provision_state = 'ready' and s.lease_token is null and s.lease_until is null
            and s.client_participant_id = 'p-c' and s.client_token_sealed = decode('Y2xpZW50', 'base64')
       from public.mentoring_sessions s where s.id = v_sid));

  perform pg_temp.act(pg_temp.id('cu'));
  v := pg_temp.ticket('in');
  perform pg_temp.ok('SERVICE', 'the customer: ready, with the session id and the meeting id',
    v ->> 'state' = 'ready' and (v ->> 'session_id')::uuid = v_sid and v ->> 'provider_meeting_id' = 'rehearsal-mtg', 'state ' || coalesce(v ->> 'state', '?'));
  perform pg_temp.ok('SERVICE', 'the customer gets the client token: token_sealed = Y2xpZW50', v ->> 'token_sealed' = 'Y2xpZW50');
  perform pg_temp.ok('SERVICE', 'and NEVER the mentor token', v::text !~ 'bWVudG9y');
  perform pg_temp.ok('SERVICE', 'joined_recorded is false before mark_joined', (v ->> 'joined_recorded')::boolean = false);
  perform pg_temp.act(pg_temp.id('ow'));
  v := pg_temp.ticket('in');
  perform pg_temp.ok('SERVICE', 'the owner gets the mentor token only',
    v ->> 'state' = 'ready' and v ->> 'role' = 'mentor' and v ->> 'token_sealed' = 'bWVudG9y' and v::text !~ 'Y2xpZW50');
  perform pg_temp.act(pg_temp.id('st'));
  perform pg_temp.ok('SERVICE', 'a ready room is still nothing to a stranger', pg_temp.ticket('in') = '{"state":"unavailable"}'::jsonb);
  perform pg_temp.ok('SERVICE', 'mark_joined as a stranger -> false', not public.mentoring_mark_joined(pg_temp.id('in')));

  perform pg_temp.act(pg_temp.id('cu'));
  perform pg_temp.ok('SERVICE', 'mark_joined as the customer -> true', public.mentoring_mark_joined(pg_temp.id('in')));
  perform pg_temp.ok('SERVICE', 'the next ticket says joined_recorded', (pg_temp.ticket('in') ->> 'joined_recorded')::boolean);
  perform pg_temp.act(pg_temp.id('ow'));
  perform pg_temp.ok('SERVICE', 'the owner''s ticket speaks of the owner: not joined', (pg_temp.ticket('in') ->> 'joined_recorded')::boolean = false);

  -- Closing: the server moves the session's clock into the past; the closing scanner claims it.
  perform pg_temp.svc();
  update public.mentoring_sessions set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where id = v_sid;
  v_claim := public.mentoring_close_claim(5, 60);
  select e into v_el from jsonb_array_elements(v_claim) e where (e ->> 'session_id')::uuid = v_sid;
  perform pg_temp.ok('SERVICE', 'close_claim(5, 60) returns the row (it has a meeting id) under a lease',
    v_el is not null and v_el ->> 'provider_meeting_id' = 'rehearsal-mtg' and (v_el ->> 'lease_token') is not null,
    'batch of ' || jsonb_array_length(v_claim));
  perform pg_temp.ok('SERVICE', 'while claimed, the row is pending close and still scheduled',
    (select s.close_state = 'pending' and s.status = 'scheduled' from public.mentoring_sessions s where s.id = v_sid));
  perform public.mentoring_close_record(v_sid, (v_el ->> 'lease_token')::uuid, true);
  perform pg_temp.ok('SERVICE', 'close_record ok -> status closed, close_state done, reason ended, lease released',
    (select s.status = 'closed' and s.close_state = 'done' and s.close_reason = 'ended' and s.closed_at is not null and s.lease_token is null
       from public.mentoring_sessions s where s.id = v_sid));
  perform pg_temp.act(pg_temp.id('cu'));
  v := pg_temp.ticket('in');
  perform pg_temp.ok('SERVICE', 'a closed row no longer speaks for the booking: not_provisioned, no session, no token',
    v ->> 'state' = 'not_provisioned' and v -> 'session_id' = 'null'::jsonb and not (v ? 'token_sealed'), 'state ' || coalesce(v ->> 'state', '?'));
  perform pg_temp.svc();
  v_n := public.mentoring_materialize_due(1, array[pg_temp.id('biz')], 50);
  perform pg_temp.ok('SERVICE', 'materialize creates a fresh scheduled row beside the closed one',
    v_n = 1
    and (select count(*) from public.mentoring_sessions s where s.booking_id = pg_temp.id('in')) = 2
    and (select count(*) from public.mentoring_sessions s where s.booking_id = pg_temp.id('in') and s.status = 'scheduled'
          and s.provision_state = 'pending' and s.provider_meeting_id is null and s.id <> v_sid) = 1,
    v_n::text || ' row(s)');
exception when others then
  perform pg_temp.rec('SERVICE', 'group aborted', 'FAIL - ' || sqlstate || ' ' || left(sqlerrm, 300));
end $g$;`;

// ---------------------------------------------------------------------------
// TIMEZONE — hub_set_timezone: validation, ownership, the per-user throttle.
// ---------------------------------------------------------------------------
const timezone = `
do $g$
declare
  v_ok      integer := 0;
  v_refused text;
  i         integer;
begin
  perform pg_temp.act(pg_temp.id('ow'));
  perform pg_temp.refused('TIMEZONE', 'an invalid zone is refused with hint timezone_invalid',
    $q$select public.hub_set_timezone('Mars/Olympus')$q$, 'timezone_invalid');
  perform pg_temp.act(pg_temp.id('st'));
  perform pg_temp.refused('TIMEZONE', 'a user without a business is refused',
    $q$select public.hub_set_timezone('Europe/Lisbon')$q$, '42501');
  perform pg_temp.svc();
  perform pg_temp.ok('TIMEZONE', 'the refusals changed nothing: the zone is still Europe/Lisbon',
    (select bp.timezone = 'Europe/Lisbon' from public.business_profiles bp where bp.id = pg_temp.id('biz')));

  -- The throttle (community_rate_limit, 10 an hour): the owner's one successful call so far (CLOCK)
  -- counts; a refused call rolls back with its hit. Nine more pass, the eleventh is refused.
  perform pg_temp.act(pg_temp.id('ow'));
  for i in 1 .. 11 loop
    begin
      perform public.hub_set_timezone('Europe/Lisbon');
      v_ok := v_ok + 1;
    exception when others then
      v_refused := sqlstate || ' ' || left(sqlerrm, 80);
      exit;
    end;
  end loop;
  perform pg_temp.ok('TIMEZONE', 'the throttle lets nine more calls through and refuses the eleventh of the hour',
    v_ok = 9 and v_refused ~* 'Too many requests', v_ok::text || ' passed, then ' || coalesce(v_refused, 'nothing refused'));
  perform pg_temp.svc();
  perform pg_temp.ok('TIMEZONE', 'ten hits recorded for the owner under mentoring.timezone',
    (select r.hits from public.community_rate_limits r where r.actor_id = pg_temp.id('ow') and r.action = 'mentoring.timezone') = 10);
exception when others then
  perform pg_temp.rec('TIMEZONE', 'group aborted', 'FAIL - ' || sqlstate || ' ' || left(sqlerrm, 300));
end $g$;`;

// ---------------------------------------------------------------------------
// DURATION — the parser over what production actually holds.
// ---------------------------------------------------------------------------
const duration = `
do $g$
declare
  v_total integer;
  v_bad   integer;
  v_map   text;
begin
  perform pg_temp.svc();
  select count(*),
         count(*) filter (where public.mentoring_duration_minutes(x.d) not between 15 and 180),
         string_agg(coalesce(x.d, '<null>') || '=' || public.mentoring_duration_minutes(x.d), ', ' order by x.d)
    into v_total, v_bad, v_map
    from (select distinct sv.duration as d from public.services sv where sv.id <> pg_temp.id('svc')) x;
  perform pg_temp.ok('DURATION', 'every distinct production duration parses into 15..180 minutes',
    v_total > 0 and v_bad = 0, v_total::text || ' distinct: ' || coalesce(v_map, '-'));
  perform pg_temp.ok('DURATION', 'days and months read as an hour; minutes as written',
    public.mentoring_duration_minutes('7 dias') = 60 and public.mentoring_duration_minutes('3 mois') = 60
    and public.mentoring_duration_minutes('45 minutos') = 45 and public.mentoring_duration_minutes('45 mins') = 45);
exception when others then
  perform pg_temp.rec('DURATION', 'group aborted', 'FAIL - ' || sqlstate || ' ' || left(sqlerrm, 300));
end $g$;`;

async function main() {
  const migration = migrationText();
  const sql = [
    'begin;',
    helpers,
    injection(migration),
    setup,
    grants,
    table,
    realRows,
    clock,
    pair,
    service,
    timezone,
    duration,
    'select grp, check_name, outcome from results order by ts, check_name;',
    'rollback;',
  ].join('\n');

  const t0 = Date.now();
  const res = await query(sql);
  if (!res.ok) {
    console.error(`SQL ERROR (HTTP ${res.status}) — the transaction was not completed; nothing is kept.`);
    console.error(res.text.slice(0, 3000));
    process.exit(1);
  }
  const rows = JSON.parse(res.text);
  console.log(`one transaction, rolled back, ${Date.now() - t0} ms; migration file: ${basename(MIGRATION_PATH)}`);

  let passed = 0;
  let failed = 0;
  let injected = false;
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.grp)) groups.set(row.grp, []);
    groups.get(row.grp).push(row);
  }
  for (const [grp, list] of groups) {
    console.log(`\n${grp}`);
    for (const row of list) {
      const outcome = String(row.outcome);
      let mark;
      if (outcome.startsWith('PASS')) { mark = 'v'; passed += 1; }
      else if (outcome.startsWith('INFO') || outcome.startsWith('SKIP')) { mark = '-'; }
      else { mark = 'x'; failed += 1; }
      if (row.check_name === 'migration' && outcome.includes('injected')) injected = true;
      console.log(`  ${mark} ${row.check_name}: ${outcome}`);
    }
  }

  // When the migration was injected, the rollback must have taken it away again.
  if (injected) {
    const after = await query(`
      select to_regclass('public.mentoring_sessions') is null as table_gone,
             not exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'business_profiles' and column_name = 'timezone') as column_gone;`);
    const row = after.ok ? JSON.parse(after.text)[0] : null;
    const ok = row?.table_gone === true && row?.column_gone === true;
    console.log('\nAFTER ROLLBACK');
    console.log(`  ${ok ? 'v' : 'x'} nothing was applied: table gone ${row?.table_gone}, column gone ${row?.column_gone}`);
    if (ok) passed += 1; else failed += 1;
  }

  if (failed === 0) {
    console.log(`\nALL MENTORING SESSIONS AUTHORIZATION CHECKS PASSED (${passed})`);
    process.exit(0);
  }
  console.log(`\n${failed} MENTORING SESSIONS AUTHORIZATION CHECK(S) FAILED (${passed} passed)`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
