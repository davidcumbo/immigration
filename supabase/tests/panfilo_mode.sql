-- Modo PANFILO.ai, phase 1 — the rules of 20261029100000_panfilo_mode.sql as executable checks.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh),
-- after the migration was applied twice.
--
--   ACL        the four functions (definer, pinned search_path, exact callers); the three tables
--              closed to every client role; the platform switch hidden from members
--   STATE      the defaults of a page never saved; the owner reads only their own page; no page,
--              no session, no execute for anon
--   SET        each key typed and bounded; a pause from today to 90 days; one format while on;
--              a change that changes nothing writes nothing; one event per change
--   OFF        switching off works throttled, blocked or with compliance pending; nothing else does
--   READINESS  unavailable, unverified (the mode is for verified specialists), off, paused (only
--              while it lasts), no_schedule, ready
--   OPEN       closed by default; an empty pilot is closed; the pilot's pages; "all"
--   NOTICE     the one-time in-app notice (20261029101000): postgres alone queues it; one row per
--              active page whose owner is not blocked, in the owner's language, never e-mailed,
--              visible at once; a second run adds nothing
--   LEDGER     events are append-only (update, delete, truncate); deleting a page keeps them

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

-- ── helpers ────────────────────────────────────────────────────────────────────────────────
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
create function pg_temp.reg(p_name text, p_id uuid) returns void language plpgsql as $$
begin perform set_config('test.' || p_name, p_id::text, false); end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.expect_state(p_sql text, p_state text) returns void language plpgsql as $$
declare v text;
begin
  begin
    execute p_sql;
  exception when others then
    v := sqlstate;
  end;
  if v is null then raise exception 'EXPECTED STATE % for: %', p_state, p_sql; end if;
  if v <> p_state then raise exception 'WRONG STATE % wanted % for: %', v, p_state, p_sql; end if;
end $$;
-- The hint of a booking_refuse() refusal ("auth_required", "panfilo_settings_invalid", …), or null.
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when sqlstate 'PGRST' then
  return sqlerrm::jsonb ->> 'hint';
end $$;
-- The caller's own page, set with a payload (as the caller), answering the new state.
create function pg_temp.set_mode(p jsonb) returns jsonb language sql as $$ select public.panfilo_mode_set(p) $$;
-- The test's own eyes on the closed tables, from inside a member's turn (definer: the member has none).
create function pg_temp.events(p_page text) returns integer language sql security definer as $$
  select count(*)::integer from public.panfilo_mode_events where business_id = pg_temp.id(p_page)
$$;
create function pg_temp.has_row(p_page text) returns boolean language sql security definer as $$
  select exists (select 1 from public.panfilo_mode_settings where business_id = pg_temp.id(p_page))
$$;
create function pg_temp.grantees(p_oid oid) returns text[] language sql stable as $$
  select array_agg(distinct coalesce(r.rolname, 'public') order by coalesce(r.rolname, 'public'))
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    left join pg_roles r on r.oid = a.grantee
   where p.oid = p_oid and a.privilege_type = 'EXECUTE'
$$;
create function pg_temp.fn_is(p_sig text, p_grantees text[], p_vol text) returns void language plpgsql as $$
declare v_oid oid; v_def boolean; v_vol text; v_acl text[]; v_path boolean;
begin
  v_oid := to_regprocedure(p_sig)::oid;
  if v_oid is null then raise exception 'MISSING FUNCTION %', p_sig; end if;
  select p.prosecdef, p.provolatile::text, pg_temp.grantees(p.oid),
         exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=pg_catalog%')
    into v_def, v_vol, v_acl, v_path
    from pg_proc p where p.oid = v_oid;
  if v_def is not true then raise exception '% is not security definer', p_sig; end if;
  if v_vol is distinct from p_vol then raise exception 'VOLATILITY of % is % wanted %', p_sig, v_vol, p_vol; end if;
  if v_acl is distinct from p_grantees then raise exception 'ACL of % is % wanted %', p_sig, v_acl, p_grantees; end if;
  if v_path is not true then raise exception 'SEARCH_PATH of % is not pinned', p_sig; end if;
end $$;

-- Fixture makers, run as postgres with no JWT (the trusted path).
create function pg_temp.usr(p_key text, p_name text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, full_name) values (v, p_name);
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
-- A page; with a zone and one weekly interval it has a schedule.
create function pg_temp.page(p_key text, p_owner text, p_status text default 'active', p_scheduled boolean default true, p_verified boolean default true) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.business_profiles (owner_id, business_name, name, status, timezone, is_verified)
  values (pg_temp.id(p_owner), 'Pagina ' || p_key, 'Pagina ' || p_key, p_status, case when p_scheduled then 'Europe/Lisbon' end, p_verified)
  returning id into v;
  if p_scheduled then
    insert into public.availability_rules (business_id, weekday, start_minute, end_minute) values (v, 1, 540, 1020);
  end if;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- OW owns P (active, with a schedule). O2 owns P2 (active, no schedule), O3 owns P3 (pending),
-- OB owns PB and is banned, OC owns PC (compliance tests), RL owns PR (the limiter), OX owns PX
-- (deleted at the end), OU owns PU, the one page NOT verified (the mode is for verified specialists).
-- NP has no page.
select pg_temp.act_none();
do $$
begin
  perform pg_temp.usr('OW', 'Olivia Wanga');
  perform pg_temp.usr('O2', 'Oscar Dois');
  perform pg_temp.usr('O3', 'Otavio Tres');
  perform pg_temp.usr('OB', 'Olga Banida');
  perform pg_temp.usr('OC', 'Osvaldo Conforme');
  perform pg_temp.usr('RL', 'Rui Limite');
  perform pg_temp.usr('OX', 'Otilia Apagada');
  perform pg_temp.usr('OU', 'Ursula Por Verificar');
  perform pg_temp.usr('NP', 'Nuno Sem Pagina');
  perform pg_temp.page('P', 'OW');
  perform pg_temp.page('P2', 'O2', 'active', false);
  perform pg_temp.page('P3', 'O3', 'pending');
  perform pg_temp.page('PB', 'OB');
  perform pg_temp.page('PC', 'OC');
  perform pg_temp.page('PR', 'RL');
  perform pg_temp.page('PX', 'OX');
  perform pg_temp.page('PU', 'OU', 'active', true, false);
end $$;

-- ── ACL ────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  g_client text[] := array['authenticated', 'postgres', 'service_role'];
  g_server text[] := array['postgres', 'service_role'];
  t text;
begin
  perform pg_temp.fn_is('public.panfilo_mode_state()', g_client, 's');
  perform pg_temp.fn_is('public.panfilo_mode_set(jsonb)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_mode_state_of(uuid)', g_server, 's');
  perform pg_temp.fn_is('public.panfilo_negotiation_open(uuid)', g_server, 's');
  foreach t in array array['panfilo_mode_settings', 'panfilo_mode_events', 'panfilo_pilot'] loop
    perform pg_temp.check((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), t || ' has row security on');
    perform pg_temp.check(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t), t || ' has no policy');
    perform pg_temp.check(not has_table_privilege('anon', 'public.' || t, 'select,insert,update,delete,truncate,references,trigger')
                      and not has_table_privilege('authenticated', 'public.' || t, 'select,insert,update,delete,truncate,references,trigger'),
      t || ' grants nothing to the client roles');
  end loop;
  perform pg_temp.check(not has_table_privilege('service_role', 'public.panfilo_mode_events', 'update')
                    and not has_table_privilege('service_role', 'public.panfilo_mode_events', 'delete')
                    and not has_table_privilege('service_role', 'public.panfilo_mode_settings', 'delete'),
    'the service role neither rewrites the ledger nor deletes settings (a page''s deletion cascades)');
  perform pg_temp.check((select qual from pg_policies where schemaname = 'public' and tablename = 'platform_settings' and policyname = 'platform_settings_select')
                        = '(key <> ALL (ARRAY[''mentoring_provider_health''::text, ''panfilo_negotiation''::text]))',
    'the platform settings policy hides exactly the two server-only keys');
  perform pg_temp.check((select bool_value = false and jsonb_value = '{"audience": "pilot"}'::jsonb from public.platform_settings where key = 'panfilo_negotiation'),
    'the platform switch starts closed, for a pilot');
end $$;

select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((select count(*) from public.platform_settings where key = 'panfilo_negotiation') = 0, 'members cannot read the platform switch');
select pg_temp.check((select count(*) from public.platform_settings where key = 'post_moderation_enabled') = 1, 'members still read the public switches');
select pg_temp.expect_state('select count(*) from public.panfilo_mode_settings', '42501');
select pg_temp.expect_state($q$insert into public.panfilo_mode_settings (business_id) values (pg_temp.id('P'))$q$, '42501');
select pg_temp.expect_state('select count(*) from public.panfilo_mode_events', '42501');
select pg_temp.expect_state($q$insert into public.panfilo_pilot (business_id) values (pg_temp.id('P'))$q$, '42501');
select pg_temp.expect_state($q$select public.panfilo_mode_state_of(pg_temp.id('P2'))$q$, '42501');
select pg_temp.expect_state($q$select public.panfilo_negotiation_open(pg_temp.id('P2'))$q$, '42501');
reset role;
select pg_temp.act_none(); set local role anon;
select pg_temp.expect_state('select public.panfilo_mode_state()', '42501');
select pg_temp.expect_state($q$select public.panfilo_mode_set('{"enabled": false}')$q$, '42501');
reset role;

-- ── STATE ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check(public.panfilo_mode_state() = jsonb_build_object(
  'enabled', true, 'accepts_consultations', true, 'accepts_document_reviews', true, 'weekly_capacity', 5,
  'paused_through', null, 'today', (now() at time zone 'Europe/Lisbon')::date, 'updated_at', null,
  'readiness', 'ready', 'verified', true, 'requests_open', false,
  'limits', jsonb_build_object('weekly_capacity_min', 1, 'weekly_capacity_max', 20, 'pause_max_days', 90)),
  'a page never saved has the defaults: on, both formats, 5 a week, ready, closed, its own day');
reset role;
select pg_temp.act('NP'); set local role authenticated;
select pg_temp.check(pg_temp.refusal('select public.panfilo_mode_state()') = 'business_required', 'no page: 404 business_required');
select pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"enabled": false}')$q$) = 'business_required', 'no page, nothing to switch');
reset role;
-- A JWT with no subject: the function's own check, not only the grant.
select pg_temp.act_none(); set local role authenticated;
select pg_temp.check(pg_temp.refusal('select public.panfilo_mode_state()') = 'auth_required', 'no session: 401 auth_required');
reset role;

-- ── SET ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('OW'); set local role authenticated;
do $$
declare v_today date := (now() at time zone 'Europe/Lisbon')::date;
begin
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{}')$q$) = 'panfilo_settings_invalid', 'an empty payload is refused');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('[]')$q$) = 'panfilo_settings_invalid', 'a payload that is not an object is refused');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"weekly_capacity": 6, "business_id": "x"}')$q$) = 'panfilo_settings_invalid', 'an unknown key is refused, whatever else comes with it');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"enabled": "yes"}')$q$) = 'panfilo_settings_invalid', 'a switch is a JSON boolean');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"accepts_document_reviews": 1}')$q$) = 'panfilo_settings_invalid', 'a format is a JSON boolean');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"weekly_capacity": 0}')$q$) = 'panfilo_settings_invalid', 'capacity 0 is refused');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"weekly_capacity": 21}')$q$) = 'panfilo_settings_invalid', 'capacity 21 is refused');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"weekly_capacity": 5.5}')$q$) = 'panfilo_settings_invalid', 'a fractional capacity is refused');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"weekly_capacity": "5"}')$q$) = 'panfilo_settings_invalid', 'a capacity in a string is refused');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"weekly_capacity": 300}')$q$) = 'panfilo_settings_invalid', 'a capacity of three digits is refused');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"paused_through": "2030-02-30"}')$q$) = 'panfilo_settings_invalid', 'a day not on the calendar is refused');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"paused_through": "next week"}')$q$) = 'panfilo_settings_invalid', 'a pause is a YYYY-MM-DD day');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"paused_through": 20301120}')$q$) = 'panfilo_settings_invalid', 'a pause is a string');
  perform pg_temp.check(pg_temp.refusal(format($q$select public.panfilo_mode_set('{"paused_through": "%s"}')$q$, v_today - 1)) = 'panfilo_pause_invalid', 'a pause that ended yesterday is refused');
  perform pg_temp.check(pg_temp.refusal(format($q$select public.panfilo_mode_set('{"paused_through": "%s"}')$q$, v_today + 91)) = 'panfilo_pause_invalid', 'a pause longer than 90 days is refused');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"accepts_consultations": false, "accepts_document_reviews": false}')$q$) = 'panfilo_format_required', 'while on, at least one format');
  perform pg_temp.check(pg_temp.events('P') = 0, 'nothing refused was written');
  perform pg_temp.check(not pg_temp.has_row('P'), 'nothing refused created a row');
end $$;
reset role;
select pg_temp.check(not exists (select 1 from public.panfilo_mode_settings where business_id = pg_temp.id('P')), 'still no row after the refusals');

select pg_temp.act('OW'); set local role authenticated;
do $$
declare v jsonb; v_today date := (now() at time zone 'Europe/Lisbon')::date;
begin
  v := pg_temp.set_mode('{"enabled": true}');
  perform pg_temp.check(pg_temp.events('P') = 0 and v ->> 'updated_at' is null, 'setting what is already so writes nothing');
  v := pg_temp.set_mode('{"weekly_capacity": 8, "accepts_document_reviews": false}');
  perform pg_temp.check((v ->> 'weekly_capacity')::integer = 8 and (v ->> 'accepts_document_reviews')::boolean = false
                        and (v ->> 'accepts_consultations')::boolean and v ->> 'updated_at' is not null,
    'a change answers the new state');
  perform pg_temp.check(pg_temp.events('P') = 1, 'one event per change');
  v := pg_temp.set_mode('{"weekly_capacity": 8}');
  perform pg_temp.check(pg_temp.events('P') = 1, 'the same value again writes nothing');
  v := pg_temp.set_mode(jsonb_build_object('paused_through', v_today + 90));
  perform pg_temp.check(v ->> 'paused_through' = (v_today + 90)::text and v ->> 'readiness' = 'paused', 'a pause of 90 days is the longest, and the page is paused');
  v := pg_temp.set_mode(jsonb_build_object('paused_through', v_today));
  perform pg_temp.check(v ->> 'paused_through' = v_today::text and v ->> 'readiness' = 'paused', 'a pause may end today');
  v := pg_temp.set_mode('{"paused_through": null}');
  perform pg_temp.check(v -> 'paused_through' = 'null'::jsonb and v ->> 'readiness' = 'ready', 'a null ends the pause');
  v := pg_temp.set_mode('{"enabled": false}');
  perform pg_temp.check(v ->> 'readiness' = 'off' and (v ->> 'enabled')::boolean = false, 'switched off');
  v := pg_temp.set_mode('{"accepts_consultations": false}');
  perform pg_temp.check((v ->> 'accepts_consultations')::boolean = false, 'while off, both formats may be off');
  perform pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"enabled": true}')$q$) = 'panfilo_format_required',
    'it cannot come back on with no format');
  v := pg_temp.set_mode('{"enabled": true, "accepts_consultations": true}');
  perform pg_temp.check((v ->> 'enabled')::boolean and v ->> 'readiness' = 'ready', 'on again with a format');
  perform pg_temp.check(pg_temp.events('P') = 7, 'every change, and only those, is in the ledger');
end $$;
reset role;
select pg_temp.check((select updated_by = pg_temp.id('OW') from public.panfilo_mode_settings where business_id = pg_temp.id('P')), 'the row says who changed it');
select pg_temp.check((select actor_id = pg_temp.id('OW') and actor_kind = 'specialist' and action = 'settings_changed'
                             and before ->> 'enabled' = 'false' and after ->> 'enabled' = 'true'
                        from public.panfilo_mode_events where business_id = pg_temp.id('P') order by id desc limit 1),
  'the ledger keeps the actor, the action, before and after');
-- O2 cannot see or change P: the caller's page is the only one, whatever the payload says.
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.check((public.panfilo_mode_state() ->> 'weekly_capacity')::integer = 5, 'another owner reads their own page, not P');
select pg_temp.set_mode('{"weekly_capacity": 3}');
reset role;
select pg_temp.check((select weekly_capacity from public.panfilo_mode_settings where business_id = pg_temp.id('P')) = 8
                 and (select weekly_capacity from public.panfilo_mode_settings where business_id = pg_temp.id('P2')) = 3,
  'each owner changes only their own page');

-- ── OFF ────────────────────────────────────────────────────────────────────────────────────
-- Compliance pending: switching off works, nothing else does.
select pg_temp.act('OC'); set local role authenticated;
set local test.pending_compliance = 'true';
select pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"weekly_capacity": 9}')$q$) = 'compliance_pending', 'compliance pending: no change');
select pg_temp.check((pg_temp.set_mode('{"enabled": false}') ->> 'readiness') = 'off', 'compliance pending: switching off works');
select pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"enabled": true}')$q$) = 'compliance_pending', 'compliance pending: not back on');
set local test.pending_compliance = 'false';
reset role;
-- A banned owner: switching off works, nothing else does; the page is unavailable.
select pg_temp.act_none();
update public.profiles set is_banned = true where id = pg_temp.id('OB');
select pg_temp.act('OB'); set local role authenticated;
select pg_temp.check(public.panfilo_mode_state() ->> 'readiness' = 'unavailable', 'a banned owner''s page is unavailable');
select pg_temp.check(pg_temp.refusal($q$select public.panfilo_mode_set('{"weekly_capacity": 9}')$q$) = 'account_blocked', 'blocked: no change');
select pg_temp.check((pg_temp.set_mode('{"enabled": false}') ->> 'enabled')::boolean = false, 'blocked: switching off works');
reset role;
-- The limiter: 30 changes an hour; past it, switching off still works.
select pg_temp.act('RL'); set local role authenticated;
do $$
declare i integer;
begin
  for i in 1..30 loop
    perform pg_temp.set_mode(jsonb_build_object('weekly_capacity', 1 + i % 20));
  end loop;
end $$;
select pg_temp.expect_state($q$select public.panfilo_mode_set('{"weekly_capacity": 2}')$q$, '53400');
select pg_temp.check((pg_temp.set_mode('{"enabled": false}') ->> 'readiness') = 'off', 'throttled: switching off still works');
select pg_temp.expect_state($q$select public.panfilo_mode_set('{"enabled": true}')$q$, '53400');
reset role;

-- ── READINESS ──────────────────────────────────────────────────────────────────────────────
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.check(public.panfilo_mode_state() ->> 'readiness' = 'no_schedule', 'no schedule yet: no_schedule');
select pg_temp.check(public.panfilo_mode_state() ->> 'today' = (now() at time zone 'UTC')::date::text, 'a page with no zone counts its days in UTC');
reset role;
-- The day is the page's own: two zones 25 hours apart never share a calendar day, whatever the hour.
update public.business_profiles set timezone = 'Pacific/Kiritimati' where id = pg_temp.id('PR');
update public.business_profiles set timezone = 'Pacific/Pago_Pago' where id = pg_temp.id('PX');
select pg_temp.check(public.panfilo_mode_state_of(pg_temp.id('PR')) ->> 'today' <> public.panfilo_mode_state_of(pg_temp.id('PX')) ->> 'today',
  'today is counted in the page''s own zone');
select pg_temp.act('O3'); set local role authenticated;
select pg_temp.check(public.panfilo_mode_state() ->> 'readiness' = 'unavailable', 'a pending page is unavailable');
reset role;
-- A pause that ended is no pause: the stored day stays, the state does not show it.
select pg_temp.act_none();
update public.panfilo_mode_settings set paused_through = (now() at time zone 'Europe/Lisbon')::date - 1 where business_id = pg_temp.id('P');
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check(public.panfilo_mode_state() -> 'paused_through' = 'null'::jsonb and public.panfilo_mode_state() ->> 'readiness' = 'ready',
  'a pause that ended yesterday is over');
reset role;
-- The whole mode is for verified specialists: an unverified page is 'unverified' whatever its switch
-- says — and keeps its choices for the day it is verified.
select pg_temp.act('OU'); set local role authenticated;
select pg_temp.check(public.panfilo_mode_state() ->> 'readiness' = 'unverified' and (public.panfilo_mode_state() ->> 'verified')::boolean = false,
  'an unverified page: unverified');
select pg_temp.set_mode('{"enabled": false, "weekly_capacity": 2}');
select pg_temp.check(public.panfilo_mode_state() ->> 'readiness' = 'unverified', 'switched off and unverified: unverified comes first');
select pg_temp.set_mode('{"enabled": true}');
reset role;
select pg_temp.act_none();
update public.business_profiles set is_verified = true where id = pg_temp.id('PU');
select pg_temp.act('OU'); set local role authenticated;
select pg_temp.check(public.panfilo_mode_state() ->> 'readiness' = 'ready' and (public.panfilo_mode_state() ->> 'weekly_capacity')::integer = 2,
  'once verified: ready, with the choices it kept');
reset role;

-- ── OPEN ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_none();
select pg_temp.check(not public.panfilo_negotiation_open(pg_temp.id('P')), 'closed by default');
update public.platform_settings set bool_value = true where key = 'panfilo_negotiation';
select pg_temp.check(not public.panfilo_negotiation_open(pg_temp.id('P')), 'switched on with an empty pilot: still closed');
insert into public.panfilo_pilot (business_id) values (pg_temp.id('P'));
select pg_temp.check(public.panfilo_negotiation_open(pg_temp.id('P')) and not public.panfilo_negotiation_open(pg_temp.id('P2')), 'the pilot''s pages only');
update public.platform_settings set jsonb_value = '{"audience": "everyone"}' where key = 'panfilo_negotiation';
select pg_temp.check(not public.panfilo_negotiation_open(pg_temp.id('P2')), 'an unknown audience is a pilot');
update public.platform_settings set jsonb_value = null where key = 'panfilo_negotiation';
select pg_temp.check(not public.panfilo_negotiation_open(pg_temp.id('P2')), 'no audience is a pilot');
update public.platform_settings set jsonb_value = '{"audience": "all"}' where key = 'panfilo_negotiation';
select pg_temp.check(public.panfilo_negotiation_open(pg_temp.id('P2')), '"all" opens every page');
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((public.panfilo_mode_state() ->> 'requests_open')::boolean, 'the owner reads that requests can reach the page');
reset role;
select pg_temp.act_none();
update public.platform_settings set bool_value = false where key = 'panfilo_negotiation';
select pg_temp.check(not public.panfilo_negotiation_open(pg_temp.id('P')), 'the switch off closes it whatever the audience');

-- ── NOTICE ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_none();
do $$
declare n integer; expected integer;
begin
  perform pg_temp.fn_is('public.panfilo_mode_intro_queue(timestamp with time zone)', array['postgres'], 'v');
  perform pg_temp.check(not has_function_privilege('service_role', 'public.panfilo_mode_intro_queue(timestamp with time zone)', 'execute'),
    'the service role cannot queue the notice');
  -- Other fixtures leave committed pages in this database: the count is whatever is active and not blocked.
  select count(*) into expected from public.business_profiles bp
   where bp.status = 'active' and bp.owner_id is not null and not public.business_account_blocked(bp.owner_id);
  perform pg_temp.check(expected >= 6, 'at least this suite''s six active pages whose owner is not blocked');
  update public.profiles set preferred_language = 'fr' where id = pg_temp.id('OW');
  update public.profiles set preferred_language = null, language = 'es' where id = pg_temp.id('O2');
  update public.profiles set preferred_language = 'de' where id = pg_temp.id('OU');
  perform pg_temp.expect_state($q$select public.panfilo_mode_intro_queue(now() - interval '1 day')$q$, '22023');
  n := public.panfilo_mode_intro_queue(now());
  perform pg_temp.check(n = expected, 'one notice per page: ' || n || ' of ' || expected);
  perform pg_temp.check((select count(*) from public.notifications where type = 'panfilo_mode_intro') = expected, 'the rows are there');
  perform pg_temp.check((select count(*) from public.notifications where type = 'panfilo_mode_intro'
                           and business_id in (pg_temp.id('P'), pg_temp.id('P2'), pg_temp.id('PC'), pg_temp.id('PR'), pg_temp.id('PX'), pg_temp.id('PU'))) = 6,
    'each of this suite''s six pages got exactly one');
  perform pg_temp.check((select bool_and(email_status = 'skip' and status = 'pending' and scheduled_for <= now()
                                         and link_path = '/dashboard?section=panfilo' and dedupe_key = 'panfilo_mode_intro:' || business_id::text)
                           from public.notifications where type = 'panfilo_mode_intro'),
    'never e-mailed, visible at once, linking the section');
  perform pg_temp.check((select title from public.notifications where type = 'panfilo_mode_intro' and user_id = pg_temp.id('OW')) like 'Modo Panfilo.ai : %',
    'OW reads it in French');
  perform pg_temp.check((select title from public.notifications where type = 'panfilo_mode_intro' and user_id = pg_temp.id('O2')) like '%su página'
                    and (select content from public.notifications where type = 'panfilo_mode_intro' and user_id = pg_temp.id('O2')) like '%especialistas verificados%',
    'O2 reads it in Spanish, from the second language column');
  perform pg_temp.check((select title from public.notifications where type = 'panfilo_mode_intro' and user_id = pg_temp.id('OU')) like '%na sua página',
    'a language the app does not speak falls back to Portuguese');
  perform pg_temp.check(not exists (select 1 from public.notifications where type = 'panfilo_mode_intro' and user_id in (pg_temp.id('OB'), pg_temp.id('O3'))),
    'a blocked owner and a pending page get none');
  perform pg_temp.check((select count(*) from public.panfilo_mode_events where action = 'intro_notice_queued' and actor_kind = 'system') = expected,
    'each notice is in the ledger');
  perform pg_temp.check(public.panfilo_mode_intro_queue(now()) = 0, 'a second run adds nothing');
end $$;
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((select count(*) from public.notifications where type = 'panfilo_mode_intro') = 1, 'the owner sees their own notice, and only theirs');
select pg_temp.expect_state('select public.panfilo_mode_intro_queue(now())', '42501');
reset role;

-- ── LEDGER ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.expect_state('update public.panfilo_mode_events set action = action', '42501');
select pg_temp.expect_state('delete from public.panfilo_mode_events', '42501');
select pg_temp.expect_state('truncate public.panfilo_mode_events', '42501');
select pg_temp.act('OX'); set local role authenticated;
select pg_temp.set_mode('{"weekly_capacity": 4}');
reset role;
select pg_temp.act_none();
delete from public.availability_rules where business_id = pg_temp.id('PX');
delete from public.business_profiles where id = pg_temp.id('PX');
-- PX's ledger: its one settings change, and its notice.
select pg_temp.check(not exists (select 1 from public.panfilo_mode_settings where business_id = pg_temp.id('PX'))
                 and pg_temp.events('PX') = 2,
  'deleting a page deletes its settings and keeps its ledger');

select 'ALL PANFILO MODE TESTS PASSED';
do $$ begin raise notice 'ALL PANFILO MODE TESTS PASSED'; end $$;
rollback;
