-- Mentoring sessions — the rules of 20261015120000_mentoring_video_sessions.sql, as executable checks.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh).
--
--   NOBODY       No client role reads or writes the table; the job functions answer only service_role.
--   ONE ANSWER   A stranger, a missing booking, a self-booking, a blocked pair, a banned party and a
--                business without a zone all get {"state":"unavailable"} and nothing else.
--   OWN TOKEN    The ticket releases the caller's own sealed token, inside the window, when ready.
--   THE CLOCK    starts_at is the booking's own instant and duration (A18, A32); every decision uses now().
--   VIDEO ONLY   Only a booking made in video mode gets a room (mentoring_booking_facts, A32).
--   LEASES       Scanners claim under a lease; a wrong lease changes nothing; failures back off.
--   ONE LIVE ROW A closed row never blocks a fresh one; every lookup reads the scheduled row.
--   NULL REFUSES The gates do not lean on the table's NOT NULLs: a NULL operand is refused.
--   NEVER STRANDED (20261017160000) A failed row is claimed again; a retry never outlives the opening
--                of the join; the ticket carries the call screen's header to the parties alone; the
--                provider's health is written on change only, kept from members, shown to the console,
--                and every admin hears of a refusal once.
--
-- now() is the transaction's start for the whole file, so every instant is T ± an offset.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;
-- Video is on, as production has it since 2026-10-17 (20261017140000 makes this key the switch).
update public.platform_settings set bool_value = true where key = 'mentoring_video_bookings';

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
-- No JWT at all: the trusted server-side path, where the booking guards step aside.
create function pg_temp.act_none() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.t(p_offset interval default interval '0') returns timestamptz language sql as $$
  select current_setting('test.T')::timestamptz + p_offset
$$;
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
-- A booking as the business left it after deciding, written by the server (no JWT). The slot is the
-- instant p_at (bookings are absolute, A18), offered in the zone p_tz. Video is the mode the
-- mentoring path serves, so a booking is a video one unless the test says otherwise. A null p_user
-- or p_status is written as NULL (the NULL REFUSES block).
create function pg_temp.book(p_name text, p_user text, p_business text, p_service text, p_at timestamptz, p_status text,
                             p_tz text default 'UTC', p_mode text default 'video', p_minutes integer default 60)
returns void language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, mode)
  values (case when p_user is null then null else pg_temp.id(p_user) end, pg_temp.id(p_business), pg_temp.id(p_service), p_status,
          p_at, p_at + make_interval(mins => p_minutes), p_at + make_interval(mins => p_minutes), p_tz, p_minutes, p_mode)
  returning id into v_id;
  perform set_config('test.' || p_name, v_id::text, false);
end $$;
-- A session row the scanner would have left behind, for the closing tests and the ended cases.
create function pg_temp.session_row(p_booking text, p_business text, p_mentor text, p_client text, p_starts timestamptz, p_minutes integer,
                                    p_meeting text, p_mentor_joined boolean, p_client_joined boolean)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into public.mentoring_sessions
    (booking_id, business_id, mentor_id, client_id, starts_at, ends_at, time_zone, duration_minutes,
     provision_state, provider_meeting_id, mentor_participant_id, mentor_token_sealed, client_participant_id, client_token_sealed,
     tokens_issued_at, mentor_joined_at, client_joined_at)
  values
    (case when p_booking is null then null else pg_temp.id(p_booking) end, pg_temp.id(p_business), pg_temp.id(p_mentor), pg_temp.id(p_client),
     p_starts, p_starts + make_interval(mins => p_minutes), 'UTC', p_minutes,
     case when p_meeting is null then 'pending' else 'ready' end, p_meeting,
     case when p_meeting is null then null else 'pm_' || p_meeting end,
     case when p_meeting is null then null else convert_to('sealed-mentor-' || p_meeting, 'UTF8') end,
     case when p_meeting is null then null else 'pc_' || p_meeting end,
     case when p_meeting is null then null else convert_to('sealed-client-' || p_meeting, 'UTF8') end,
     case when p_meeting is null then null else p_starts end,
     case when p_mentor_joined then p_starts else null end,
     case when p_client_joined then p_starts else null end)
  returning id into v_id;
  return v_id;
end $$;
create function pg_temp.ticket(p_booking text) returns jsonb language sql as $$
  select public.mentoring_join_ticket(pg_temp.id(p_booking))
$$;
-- One field of the session row of a booking, as text (the suite reads rows as the server). The
-- scheduled row when the booking has one; a booking closed and approved again has two.
create function pg_temp.sf(p_booking text, p_field text) returns text language sql as $$
  select to_jsonb(s) ->> p_field from public.mentoring_sessions s where s.booking_id = pg_temp.id(p_booking)
   order by (s.status = 'scheduled') desc limit 1
$$;
create function pg_temp.sid(p_booking text) returns uuid language sql as $$
  select s.id from public.mentoring_sessions s where s.booking_id = pg_temp.id(p_booking)
   order by (s.status = 'scheduled') desc limit 1
$$;
create function pg_temp.b64(p_text text) returns text language sql as $$
  select replace(encode(convert_to(p_text, 'UTF8'), 'base64'), E'\n', '')
$$;
-- The element of a claim answer that belongs to one booking.
create function pg_temp.claimed(p_claim jsonb, p_booking text) returns jsonb language sql as $$
  select e from jsonb_array_elements(p_claim) e where (e ->> 'booking_id')::uuid = pg_temp.id(p_booking)
$$;
create function pg_temp.lease_of(p_claim jsonb, p_booking text) returns uuid language sql as $$
  select (pg_temp.claimed(p_claim, p_booking) ->> 'lease_token')::uuid
$$;
-- The booking ids of an upcoming() answer, in order.
create function pg_temp.listed(p_list jsonb) returns uuid[] language sql as $$
  select coalesce(array_agg((e ->> 'booking_id')::uuid order by o), '{}'::uuid[]) from jsonb_array_elements(p_list) with ordinality as x(e, o)
$$;
create function pg_temp.ids(variadic p_names text[]) returns uuid[] language sql as $$
  select array_agg(pg_temp.id(n) order by o) from unnest(p_names) with ordinality as x(n, o)
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- MT owns B (zone UTC). CL and C2 are customers. OT owns BO. MN owns BN, which has NO zone.
-- ML owns BL (Europe/Lisbon). MH owns BH (UTC). BK is blocked by MT. ST is a
-- stranger. BU is a banned customer; MB, a deactivated account, owns BB. T is the minute the
-- transaction started.
select pg_temp.act_none();
do $$
declare
  n text;
  v uuid;
begin
  perform set_config('test.T', date_trunc('minute', now())::text, false);
  foreach n in array array['MT', 'CL', 'C2', 'OT', 'ST', 'BK', 'MN', 'ML', 'MH', 'BU', 'MB', 'MX', 'MY'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@mentoring-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'Pessoa ' || initcap(lower(n)));
  end loop;
  -- The two ways an account is out (business_account_blocked reads both).
  update public.profiles set is_banned = true where id = pg_temp.id('BU');
  update public.profiles set status = 'deactivated' where id = pg_temp.id('MB');

  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('MT'), 'Consultoria B', 'Consultoria B', 'active', 'UTC') returning id into v;
  perform set_config('test.B', v::text, false);
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('OT'), 'Outro negocio', 'Outro negocio', 'active', 'UTC') returning id into v;
  perform set_config('test.BO', v::text, false);
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('MN'), 'Sem fuso', 'Sem fuso', 'active', null) returning id into v;
  perform set_config('test.BN', v::text, false);
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('ML'), 'Lisboa', 'Lisboa', 'active', 'Europe/Lisbon') returning id into v;
  perform set_config('test.BL', v::text, false);
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('MH'), 'Hub', 'Hub', 'active', 'UTC') returning id into v;
  perform set_config('test.BH', v::text, false);
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('MB'), 'Dono desativado', 'Dono desativado', 'active', 'UTC') returning id into v;
  perform set_config('test.BB', v::text, false);
  -- Bookings of one business may not overlap (bookings_no_overlap), and two of the in-window fixtures
  -- must overlap now. They sit in businesses of their own, with mentors of their own (one business per owner).
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('MX'), 'Mentora X', 'Mentora X', 'active', 'UTC') returning id into v;
  perform set_config('test.BR2', v::text, false);
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('MY'), 'Mentor Y', 'Mentor Y', 'active', 'UTC') returning id into v;
  perform set_config('test.BR3', v::text, false);
  insert into public.services (business_id, title, status, duration) values (pg_temp.id('BR2'), 'Sessao de X', 'active', '60 minutos') returning id into v;
  perform set_config('test.SR2', v::text, false);

  -- The durations as the service editor writes them (pt/en, and the app's "45 mins" fallback).
  insert into public.services (business_id, title, status, duration) values (pg_temp.id('B'), 'Sessao de 60', 'active', '60 minutos') returning id into v;
  perform set_config('test.S60', v::text, false);
  insert into public.services (business_id, title, status, duration) values (pg_temp.id('B'), 'Sessao de 90', 'active', '90 minutes') returning id into v;
  perform set_config('test.S90', v::text, false);
  insert into public.services (business_id, title, status, duration) values (pg_temp.id('BO'), 'Duas horas', 'active', '2 hours') returning id into v;
  perform set_config('test.S2H', v::text, false);
  insert into public.services (business_id, title, status, duration) values (pg_temp.id('BL'), 'Uma hora', 'active', '1 hora') returning id into v;
  perform set_config('test.SL', v::text, false);
  insert into public.services (business_id, title, status, duration) values (pg_temp.id('BH'), 'Quarenta e cinco', 'active', '45 mins') returning id into v;
  perform set_config('test.SH', v::text, false);
  insert into public.services (business_id, title, status, duration) values (pg_temp.id('BN'), 'Sem fuso', 'active', '60 minutes') returning id into v;
  perform set_config('test.SN', v::text, false);
  insert into public.services (business_id, title, status, duration) values (pg_temp.id('BB'), 'Dono desativado', 'active', '60 minutes') returning id into v;
  perform set_config('test.SB', v::text, false);

  insert into public.user_blocks (blocker_id, blocked_id, kind) values (pg_temp.id('MT'), pg_temp.id('BK'), 'block');
end $$;

-- The bookings. Approved unless said otherwise; the slot is T + offset, in the business's zone.
select pg_temp.book('EARLY', 'CL', 'B', 'S60', pg_temp.t(interval '2 hours'), 'approved');
select pg_temp.book('IN',    'CL', 'B', 'S90', pg_temp.t(interval '-5 minutes'), 'approved', 'UTC', 'video', 90);
select pg_temp.book('OVER',  'CL', 'B', 'S60', pg_temp.t(interval '-4 hours'), 'approved');
select pg_temp.book('PEND',  'CL', 'B', 'S60', pg_temp.t(interval '1500 minutes'), 'pending');
select pg_temp.book('REJ',   'CL', 'B', 'S60', pg_temp.t(interval '70 minutes'), 'rejected');
select pg_temp.book('CANC',  'CL', 'B', 'S60', pg_temp.t(interval '80 minutes'), 'cancelled');
select pg_temp.book('DONE',  'CL', 'B', 'S60', pg_temp.t(interval '-2 hours'), 'completed');
-- The bookings of one business may not overlap (bookings_no_overlap): SELF, BLK, BAN and PEND sit
-- apart from the others, which the refusals below do not depend on.
select pg_temp.book('SELF',  'MT', 'B', 'S60', pg_temp.t(interval '200 minutes'), 'approved');
select pg_temp.book('BLK',   'BK', 'B', 'S60', pg_temp.t(interval '300 minutes'), 'approved');
select pg_temp.book('STD',   'CL', 'B', 'S60', pg_temp.t(interval '600 minutes'), 'approved', 'UTC', 'standard');
select pg_temp.book('NOTZ',  'C2', 'BN', 'SN', pg_temp.t(interval '20 minutes'), 'approved');
select pg_temp.book('OTHER', 'C2', 'BO', 'S2H', pg_temp.t(interval '50 minutes'), 'approved', 'UTC', 'video', 120);
select pg_temp.book('LIS',   'C2', 'BL', 'SL', pg_temp.t(interval '2 hours'), 'approved', 'Europe/Lisbon');
select pg_temp.book('FAR',   'CL', 'B', 'S60', pg_temp.t(interval '80 hours'), 'approved');
select pg_temp.book('HF',    'C2', 'BH', 'SH', pg_temp.t(interval '3 hours'), 'approved', 'UTC', 'video', 45);
select pg_temp.book('HP',    'C2', 'BH', 'SH', pg_temp.t(interval '-2 hours'), 'approved', 'UTC', 'video', 45);
select pg_temp.book('CJ',    'CL', 'B', 'S60', pg_temp.t(interval '-5 hours'), 'approved');
select pg_temp.book('CU1',   'C2', 'B', 'S60', pg_temp.t(interval '-6 hours'), 'approved');
select pg_temp.book('CU2',   'C2', 'B', 'S60', pg_temp.t(interval '-7 hours'), 'approved');
select pg_temp.book('CB',    'C2', 'B', 'S60', pg_temp.t(interval '5 hours'), 'cancelled');
select pg_temp.book('BAN',   'BU', 'B', 'S60', pg_temp.t(interval '400 minutes'), 'approved');
select pg_temp.book('BANO',  'C2', 'BB', 'SB', pg_temp.t(interval '55 minutes'), 'approved');
-- OVER was provisioned and is long over: the ticket must say ended and hand out nothing.
select pg_temp.session_row('OVER', 'B', 'MT', 'CL', pg_temp.t(interval '-4 hours'), 60, 'mtg_over', false, false);

-- ── NOBODY: the table ──────────────────────────────────────────────────────────────────────
select pg_temp.check(not has_table_privilege('authenticated', 'public.mentoring_sessions', 'select'), 'authenticated cannot select sessions');
select pg_temp.check(not has_table_privilege('authenticated', 'public.mentoring_sessions', 'insert'), 'authenticated cannot insert sessions');
select pg_temp.check(not has_table_privilege('authenticated', 'public.mentoring_sessions', 'update'), 'authenticated cannot update sessions');
select pg_temp.check(not has_table_privilege('authenticated', 'public.mentoring_sessions', 'delete'), 'authenticated cannot delete sessions');
select pg_temp.check(not has_table_privilege('anon', 'public.mentoring_sessions', 'select, insert, update, delete'), 'anon holds nothing on sessions');
select pg_temp.check(has_table_privilege('service_role', 'public.mentoring_sessions', 'select, insert, update, delete'), 'service_role reaches the table');
select pg_temp.check((select relrowsecurity from pg_class where oid = 'public.mentoring_sessions'::regclass), 'RLS is on');
select pg_temp.check((select count(*) from pg_policies where schemaname = 'public' and tablename = 'mentoring_sessions') = 0, 'and no policy opens it');

select pg_temp.act('CL'); set local role authenticated;
select pg_temp.expect_error('select count(*) from public.mentoring_sessions', 'permission denied');
select pg_temp.expect_error($q$insert into public.mentoring_sessions (starts_at, ends_at, time_zone, duration_minutes) values (now(), now() + interval '1 hour', 'UTC', 60)$q$, 'permission denied');
select pg_temp.expect_error($q$update public.mentoring_sessions set status = 'closed'$q$, 'permission denied');
select pg_temp.expect_error('delete from public.mentoring_sessions', 'permission denied');
reset role;
set local role anon;
select pg_temp.expect_error('select count(*) from public.mentoring_sessions', 'permission denied');
select pg_temp.expect_error('delete from public.mentoring_sessions', 'permission denied');
reset role;

-- ── NOBODY: the job functions answer only service_role ─────────────────────────────────────
do $$
declare
  f text;
  service_only text[] := array[
    'public.mentoring_materialize_due(integer, uuid[], integer)',
    'public.mentoring_provision_claim(integer, integer)',
    'public.mentoring_on_demand_claim(uuid, uuid, integer)',
    'public.mentoring_provision_record(uuid, uuid, text, text, text, text, boolean)',
    'public.mentoring_provision_fail(uuid, uuid, integer, text, boolean)',
    'public.mentoring_close_claim(integer, integer)',
    'public.mentoring_close_record(uuid, uuid, boolean)',
    'public.mentoring_provider_health_record(boolean, text)'];
  -- admin_mentoring_video_state answers admins only, by its own check: the grant is authenticated's.
  signed_in text[] := array[
    'public.mentoring_join_ticket(uuid)', 'public.mentoring_mark_joined(uuid)', 'public.mentoring_upcoming()',
    'public.admin_mentoring_video_state()'];
  internal text[] := array[
    'public.mentoring_booking_facts(uuid)',
    'public.mentoring_claim_fields(uuid)', 'public.mentoring_refuse(integer, text, text)', 'public.validate_business_timezone()'];
begin
  foreach f in array service_only loop
    perform pg_temp.check(not has_function_privilege('authenticated', f, 'execute'), f || ' is not for authenticated');
    perform pg_temp.check(not has_function_privilege('anon', f, 'execute'), f || ' is not for anon');
    perform pg_temp.check(has_function_privilege('service_role', f, 'execute'), f || ' is for service_role');
  end loop;
  foreach f in array signed_in loop
    perform pg_temp.check(has_function_privilege('authenticated', f, 'execute'), f || ' is for authenticated');
    perform pg_temp.check(not has_function_privilege('anon', f, 'execute'), f || ' is not for anon');
  end loop;
  foreach f in array internal loop
    perform pg_temp.check(not has_function_privilege('authenticated', f, 'execute'), f || ' is internal');
    perform pg_temp.check(not has_function_privilege('anon', f, 'execute'), f || ' is internal (anon)');
  end loop;
  -- One provision_record only: the six-argument draft would keep the project's default grants.
  perform pg_temp.check((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname = 'public' and p.proname = 'mentoring_provision_record') = 1,
                        'exactly one overload of mentoring_provision_record');
end $$;

-- ── THE SHAPE: one live row per booking, the booking key SET NULL on delete ─────────────────
select pg_temp.check((select indexdef from pg_indexes where schemaname = 'public' and indexname = 'mentoring_sessions_booking_scheduled_uidx')
                     ~* 'unique.*\(booking_id\).*where.*status = ''scheduled''', 'the uniqueness is on the scheduled row alone');
select pg_temp.check(not exists (select 1 from pg_constraint c
                                  where c.conrelid = 'public.mentoring_sessions'::regclass and c.contype = 'u'
                                    and c.conkey = array[(select a.attnum from pg_attribute a where a.attrelid = c.conrelid and a.attname = 'booking_id')]),
                     'and no plain UNIQUE remains on booking_id');
select pg_temp.check((select c.confdeltype from pg_constraint c
                       where c.conrelid = 'public.mentoring_sessions'::regclass and c.contype = 'f' and c.confrelid = 'public.bookings'::regclass) = 'n',
                     'booking_id is ON DELETE SET NULL');

select pg_temp.act('CL'); set local role authenticated;
select pg_temp.expect_error('select public.mentoring_materialize_due(48, null, 10)', 'permission denied');
select pg_temp.expect_error('select public.mentoring_provision_claim(10, 60)', 'permission denied');
select pg_temp.expect_error(format('select public.mentoring_on_demand_claim(%L, %L, 60)', pg_temp.id('CL'), pg_temp.id('IN')), 'permission denied');
select pg_temp.expect_error(format('select public.mentoring_provision_record(%L, %L, %L, null, null, null)', gen_random_uuid(), gen_random_uuid(), 'x'), 'permission denied');
select pg_temp.expect_error(format('select public.mentoring_provision_record(%L, %L, %L, null, null, null, true)', gen_random_uuid(), gen_random_uuid(), 'x'), 'permission denied');
select pg_temp.expect_error(format('select public.mentoring_provision_fail(%L, %L, 60, %L, false)', gen_random_uuid(), gen_random_uuid(), 'x'), 'permission denied');
select pg_temp.expect_error('select public.mentoring_close_claim(10, 60)', 'permission denied');
select pg_temp.expect_error(format('select public.mentoring_close_record(%L, %L, true)', gen_random_uuid(), gen_random_uuid()), 'permission denied');
select pg_temp.expect_error(format('select public.mentoring_booking_facts(%L)', pg_temp.id('IN')), 'permission denied');
reset role;
set local role anon;
select pg_temp.expect_error('select public.mentoring_provision_claim(10, 60)', 'permission denied');
select pg_temp.expect_error(format('select public.mentoring_join_ticket(%L)', pg_temp.id('IN')), 'permission denied');
select pg_temp.expect_error('select public.mentoring_upcoming()', 'permission denied');
reset role;

-- ── THE CLOCK: the instant is the booking's own (A18), the zone is validated, the duration is stored ──
-- The wall clock is converted once, when the slot is booked (scheduling_v2): the mentor's scanner
-- reads starts_at and never converts, so a session row can only carry what the booking carries.
select pg_temp.expect_error(format($q$update public.business_profiles set timezone = 'Mars/Olympus' where id = %L$q$, pg_temp.id('B')), 'Fuso hor');
select pg_temp.run(format($q$update public.business_profiles set timezone = '  UTC  ' where id = %L$q$, pg_temp.id('B')));
select pg_temp.check((select timezone from public.business_profiles where id = pg_temp.id('B')) = 'UTC', 'the zone is stored trimmed');
select pg_temp.run(format($q$update public.business_profiles set timezone = '' where id = %L$q$, pg_temp.id('B')));
select pg_temp.check((select timezone from public.business_profiles where id = pg_temp.id('B')) is null, 'an empty zone is no zone');
select pg_temp.run(format($q$update public.business_profiles set timezone = 'UTC' where id = %L$q$, pg_temp.id('B')));

-- The duration is the booking's own: no text parser is left behind (scheduling_v2 owns the columns).
select pg_temp.check(to_regproc('public.mentoring_duration_minutes') is null and to_regproc('public.mentoring_starts_at') is null,
  'the text parsers of the old model are gone');

-- ── ONE ANSWER: the ticket before anything is provisioned ──────────────────────────────────
select pg_temp.act('CL'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('EARLY') ->> 'state' = 'too_early', 'two hours ahead is too early');
select pg_temp.check(pg_temp.ticket('EARLY') ->> 'role' = 'client', 'the customer is the client');
select pg_temp.check((pg_temp.ticket('EARLY') ->> 'starts_at')::timestamptz = pg_temp.t(interval '2 hours'), 'starts_at is the slot');
select pg_temp.check((pg_temp.ticket('EARLY') ->> 'ends_at')::timestamptz = pg_temp.t(interval '3 hours'), 'ends_at is the slot plus 60 minutos');
select pg_temp.check((pg_temp.ticket('EARLY') ->> 'join_opens_at')::timestamptz = pg_temp.t(interval '110 minutes'), 'the door opens ten minutes before');
select pg_temp.check(pg_temp.ticket('EARLY') -> 'session_id' = 'null'::jsonb, 'no session row yet');
select pg_temp.check((pg_temp.ticket('EARLY') ->> 'business_id')::uuid = pg_temp.id('B'), 'the business is named');
select pg_temp.check(pg_temp.ticket('EARLY') ? 'provider_meeting_id' and pg_temp.ticket('EARLY') -> 'provider_meeting_id' = 'null'::jsonb, 'too early: the meeting id key is there, null');
select pg_temp.check(not (pg_temp.ticket('EARLY') ? 'token_sealed'), 'too early: no token');
select pg_temp.check(pg_temp.ticket('IN') ->> 'state' = 'not_provisioned', 'inside the window without a room is not_provisioned');
select pg_temp.check(pg_temp.ticket('IN') -> 'provider_meeting_id' = 'null'::jsonb, 'not_provisioned: no meeting id yet');
select pg_temp.check((pg_temp.ticket('IN') ->> 'ends_at')::timestamptz = pg_temp.t(interval '85 minutes'), 'a 90 minutes service ends 90 minutes later');
select pg_temp.check(pg_temp.ticket('OVER') ->> 'state' = 'ended', 'over for hours is ended');
select pg_temp.check(pg_temp.ticket('OVER') ->> 'provider_meeting_id' = 'mtg_over', 'ended: the meeting id is carried (the Worker closes by it)');
select pg_temp.check(not (pg_temp.ticket('OVER') ? 'token_sealed'), 'ended: the stored token is not released');
select pg_temp.check(pg_temp.ticket('PEND') ->> 'state' = 'not_approved', 'pending is not approved');
select pg_temp.check(pg_temp.ticket('REJ') ->> 'state' = 'not_approved', 'rejected is not approved');
select pg_temp.check(pg_temp.ticket('CANC') ->> 'state' = 'not_approved', 'cancelled is not approved');
select pg_temp.check(pg_temp.ticket('DONE') ->> 'state' = 'ended', 'completed is ended');
select pg_temp.check(public.mentoring_join_ticket(gen_random_uuid()) = '{"state": "unavailable"}'::jsonb, 'a missing booking: unavailable and nothing else');
select pg_temp.check(public.mentoring_join_ticket(null) = '{"state": "unavailable"}'::jsonb, 'no booking id: unavailable');
select pg_temp.check(pg_temp.ticket('OTHER') = '{"state": "unavailable"}'::jsonb, 'somebody else''s booking reads like a missing one');
select pg_temp.check(pg_temp.ticket('NOTZ') = '{"state": "unavailable"}'::jsonb, 'no party, no answer');
reset role;

select pg_temp.act('C2'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('NOTZ') = '{"state": "unavailable"}'::jsonb, 'the customer of a business without a zone: unavailable');
select pg_temp.check(pg_temp.ticket('OTHER') ->> 'state' = 'too_early', 'the customer of the other business sees their own booking');
select pg_temp.check(pg_temp.ticket('LIS') ->> 'state' = 'too_early', 'the Lisbon booking is ahead');
select pg_temp.check((pg_temp.ticket('LIS') ->> 'starts_at')::timestamptz = pg_temp.t(interval '2 hours'), 'a Lisbon wall clock becomes the right instant');
reset role;

select pg_temp.act('MN'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('NOTZ') = '{"state": "unavailable"}'::jsonb, 'the owner of a business without a zone: unavailable');
reset role;

select pg_temp.act('MT'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('IN') ->> 'state' = 'not_provisioned', 'the owner sees the same state');
select pg_temp.check(pg_temp.ticket('IN') ->> 'role' = 'mentor', 'the owner is the mentor');
select pg_temp.check(pg_temp.ticket('EARLY') ->> 'role' = 'mentor', 'the owner is the mentor of every booking of the business');
select pg_temp.check(pg_temp.ticket('SELF') = '{"state": "unavailable"}'::jsonb, 'a self-booking: unavailable');
select pg_temp.check(pg_temp.ticket('STD') = '{"state": "unavailable"}'::jsonb, 'a standard-mode booking is no video session: unavailable (eligibility needs mode video)');
select pg_temp.check(pg_temp.ticket('BLK') = '{"state": "unavailable"}'::jsonb, 'a blocked pair: unavailable for the mentor');
select pg_temp.check(pg_temp.ticket('OTHER') = '{"state": "unavailable"}'::jsonb, 'another business''s booking: unavailable');
reset role;

select pg_temp.act('BK'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('BLK') = '{"state": "unavailable"}'::jsonb, 'a blocked pair: unavailable for the client');
reset role;

-- A banned customer, a deactivated owner: unavailable to both sides, and the gate reads the
-- account (lift the ban and the same booking is a booking again).
select pg_temp.act('BU'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('BAN') = '{"state": "unavailable"}'::jsonb, 'a banned customer: unavailable to themselves');
reset role;
select pg_temp.act('MT'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('BAN') = '{"state": "unavailable"}'::jsonb, 'a banned customer: unavailable to the mentor');
reset role;
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('BANO') = '{"state": "unavailable"}'::jsonb, 'a deactivated owner: unavailable to the customer');
reset role;
select pg_temp.act('MB'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('BANO') = '{"state": "unavailable"}'::jsonb, 'a deactivated owner: unavailable to themselves');
reset role;
update public.profiles set is_banned = false where id = pg_temp.id('BU');
select pg_temp.act('BU'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('BAN') ->> 'state' = 'too_early' and pg_temp.ticket('BAN') ->> 'role' = 'client', 'the ban lifted: the same booking is too_early');
reset role;
update public.profiles set is_banned = true where id = pg_temp.id('BU');

select pg_temp.act('OT'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('IN') = '{"state": "unavailable"}'::jsonb, 'another business owner: unavailable');
select pg_temp.check(pg_temp.ticket('OTHER') ->> 'state' = 'too_early' and pg_temp.ticket('OTHER') ->> 'role' = 'mentor', 'the other owner sees their own');
reset role;

select pg_temp.act('ST'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('IN') = public.mentoring_join_ticket(gen_random_uuid()), 'a stranger gets exactly the missing-booking answer');
select pg_temp.check(pg_temp.ticket('OVER') = '{"state": "unavailable"}'::jsonb, 'a stranger learns nothing from a provisioned session either');
reset role;

-- Signed out: the ticket is not callable, and the server path (no JWT) gets no ticket either.
select pg_temp.act_none();
select pg_temp.check(pg_temp.ticket('IN') = '{"state": "unavailable"}'::jsonb, 'no JWT, no ticket');

-- ── Materialize: idempotent, honours the business filter, the horizon and the limit ────────
set local role service_role;
select pg_temp.check(public.mentoring_materialize_due(48, pg_temp.ids('B'), 100) = 2, 'B alone: EARLY and IN (not SELF, BLK, OVER, FAR, the undecided ones)');
reset role;
select pg_temp.check(pg_temp.sid('EARLY') is not null and pg_temp.sid('IN') is not null, 'rows for EARLY and IN');
select pg_temp.check(pg_temp.sid('SELF') is null and pg_temp.sid('BLK') is null and pg_temp.sid('FAR') is null and pg_temp.sid('PEND') is null
                     and pg_temp.sid('OTHER') is null and pg_temp.sid('LIS') is null and pg_temp.sid('HF') is null and pg_temp.sid('NOTZ') is null
                     and pg_temp.sid('BAN') is null,
                     'nothing else got a row (the banned customer''s booking included)');
select pg_temp.check(pg_temp.sf('IN', 'duration_minutes') = '90' and pg_temp.sf('IN', 'time_zone') = 'UTC'
                     and pg_temp.sf('IN', 'starts_at')::timestamptz = pg_temp.t(interval '-5 minutes')
                     and pg_temp.sf('IN', 'ends_at')::timestamptz = pg_temp.t(interval '85 minutes'), 'the row carries the clock and the booking''s duration');
select pg_temp.check(pg_temp.sf('IN', 'provision_state') = 'pending' and pg_temp.sf('IN', 'status') = 'scheduled' and pg_temp.sf('IN', 'close_state') = 'none', 'born pending, scheduled, open');
-- The duration CHECK of the session row is 15 to 240 minutes (the widened limit, A-table of §1.9).
reset role;
select pg_temp.expect_error(format($q$update public.mentoring_sessions set duration_minutes = 241 where id = %L$q$, pg_temp.sid('IN')), 'check constraint');
select pg_temp.expect_error(format($q$update public.mentoring_sessions set duration_minutes = 14 where id = %L$q$, pg_temp.sid('IN')), 'check constraint');
select pg_temp.run(format($q$update public.mentoring_sessions set duration_minutes = 240 where id = %L$q$, pg_temp.sid('IN')));
select pg_temp.check(pg_temp.sf('IN', 'duration_minutes') = '240', 'the session accepts a four hour duration');
select pg_temp.run(format($q$update public.mentoring_sessions set duration_minutes = 90 where id = %L$q$, pg_temp.sid('IN')));
set local role service_role;
select pg_temp.check(public.mentoring_materialize_due(1, null, 100) = 1, 'one hour ahead: OTHER only (not BAN, not BANO, whose owner is deactivated)');
reset role;
select pg_temp.check(pg_temp.sid('OTHER') is not null and pg_temp.sid('LIS') is null and pg_temp.sid('HF') is null
                     and pg_temp.sid('BAN') is null and pg_temp.sid('BANO') is null, 'the horizon holds, the banned stay out');
set local role service_role;
select pg_temp.check(public.mentoring_materialize_due(48, null, 1) = 1, 'a limit of one');
reset role;
select pg_temp.check(pg_temp.sid('LIS') is not null and pg_temp.sid('HF') is null, 'the earliest first');
select pg_temp.check(pg_temp.sf('LIS', 'time_zone') = 'Europe/Lisbon' and pg_temp.sf('LIS', 'starts_at')::timestamptz = pg_temp.t(interval '2 hours'), 'the Lisbon row carries its zone and instant');
set local role service_role;
select pg_temp.check(public.mentoring_materialize_due(48, null, 100) = 1, 'then HF');
select pg_temp.check(public.mentoring_materialize_due(48, null, 100) = 0, 'a second pass inserts nothing');
select pg_temp.check(public.mentoring_materialize_due(168, null, 100) = 1, 'a week ahead reaches FAR');
reset role;
select pg_temp.check((select count(*) from public.mentoring_sessions) = 7, 'seven rows: OVER (fixture), EARLY, IN, OTHER, LIS, HF, FAR');
select pg_temp.check(pg_temp.sid('NOTZ') is null and pg_temp.sid('SELF') is null and pg_temp.sid('BLK') is null and pg_temp.sid('CB') is null
                     and pg_temp.sid('BAN') is null and pg_temp.sid('BANO') is null, 'never: no zone, self, blocked, cancelled, banned');

-- ── LEASES: provision claim, record, fail ──────────────────────────────────────────────────
-- Three pending rows the scanner must step over, each for its own reason: POV is pending AND
-- over (its booking still approved — the clock alone excludes it); WD's booking was withdrawn
-- after the row was born; ORPH's booking is gone. The closing scanner takes them later.
select pg_temp.act_none();
select pg_temp.book('POV', 'CL', 'BR2', 'SR2', pg_temp.t(interval '-190 minutes'), 'approved');
select pg_temp.session_row('POV', 'BR2', 'MX', 'CL', pg_temp.t(interval '-190 minutes'), 60, null, false, false);
select pg_temp.book('WD', 'C2', 'B', 'S60', pg_temp.t(interval '1000 minutes'), 'approved');
select pg_temp.session_row('WD', 'B', 'MT', 'C2', pg_temp.t(interval '1000 minutes'), 60, null, false, false);
update public.bookings set status = 'cancelled' where id = pg_temp.id('WD');
select set_config('test.ORPH', pg_temp.session_row(null, 'B', 'MT', 'C2', pg_temp.t(interval '10 minutes'), 60, null, false, false)::text, false);
select pg_temp.check(pg_temp.sf('POV', 'provision_state') = 'pending' and pg_temp.sf('POV', 'next_attempt_at')::timestamptz <= now()
                     and pg_temp.sf('POV', 'ends_at')::timestamptz + interval '15 minutes' <= now(), 'POV: pending, due, and over');
set local role service_role;
select set_config('test.claim1', public.mentoring_provision_claim(10, 120)::text, false);
reset role;
select pg_temp.check(jsonb_array_length(current_setting('test.claim1')::jsonb) = 6,
                     'six pending rows are due: EARLY, IN, OTHER, LIS, HF, FAR (OVER is ready; POV, WD and ORPH are stepped over)');
select pg_temp.check(pg_temp.claimed(current_setting('test.claim1')::jsonb, 'POV') is null
                     and pg_temp.sf('POV', 'attempts') = '0' and pg_temp.sf('POV', 'lease_token') is null, 'pending and over: not claimed (the clock)');
select pg_temp.check(pg_temp.claimed(current_setting('test.claim1')::jsonb, 'WD') is null
                     and pg_temp.sf('WD', 'attempts') = '0' and pg_temp.sf('WD', 'lease_token') is null, 'booking withdrawn: not claimed');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(current_setting('test.claim1')::jsonb) e where (e ->> 'session_id')::uuid = pg_temp.id('ORPH'))
                     and (select s.attempts = 0 and s.lease_token is null from public.mentoring_sessions s where s.id = pg_temp.id('ORPH')), 'booking deleted: not claimed');
select pg_temp.check(current_setting('test.claim1')::jsonb -> 0 ->> 'booking_id' = pg_temp.id('IN')::text, 'the earliest first');
select pg_temp.check(pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'IN') is not null, 'a lease token');
select pg_temp.check(pg_temp.claimed(current_setting('test.claim1')::jsonb, 'IN') ->> 'mentor_name' = (select full_name from public.profiles where id = pg_temp.id('MT'))
                     and pg_temp.claimed(current_setting('test.claim1')::jsonb, 'IN') ->> 'client_name' = (select full_name from public.profiles where id = pg_temp.id('CL')),
                     'the names the participants will be created with');
select pg_temp.check(pg_temp.claimed(current_setting('test.claim1')::jsonb, 'IN') ->> 'service_title' = 'Sessao de 90'
                     and pg_temp.claimed(current_setting('test.claim1')::jsonb, 'LIS') ->> 'service_title' = 'Uma hora',
                     'and the title the meeting will be created with: the booking''s service (20261017160000)');
select pg_temp.check((pg_temp.claimed(current_setting('test.claim1')::jsonb, 'IN') ->> 'has_mentor_token')::boolean = false
                     and (pg_temp.claimed(current_setting('test.claim1')::jsonb, 'IN') ->> 'has_client_token')::boolean = false
                     and pg_temp.claimed(current_setting('test.claim1')::jsonb, 'IN') -> 'provider_meeting_id' = 'null'::jsonb, 'nothing provisioned yet');
select pg_temp.check((pg_temp.claimed(current_setting('test.claim1')::jsonb, 'IN') ->> 'mentor_id')::uuid = pg_temp.id('MT')
                     and (pg_temp.claimed(current_setting('test.claim1')::jsonb, 'IN') ->> 'client_id')::uuid = pg_temp.id('CL')
                     and (pg_temp.claimed(current_setting('test.claim1')::jsonb, 'IN') ->> 'session_id')::uuid = pg_temp.sid('IN'), 'the ids');
select pg_temp.check(not (current_setting('test.claim1') ~* 'token_sealed|sealed-'), 'a claim never carries a token');
select pg_temp.check(pg_temp.sf('IN', 'attempts') = '1' and pg_temp.sf('IN', 'lease_until')::timestamptz = now() + interval '120 seconds', 'the row is leased for 120 seconds');
set local role service_role;
select pg_temp.check(public.mentoring_provision_claim(10, 120) = '[]'::jsonb, 'claimed twice: nothing while the leases live');
select pg_temp.check(not public.mentoring_provision_record(pg_temp.sid('IN'), gen_random_uuid(), 'mtg_in', null, null, null), 'a wrong lease is refused');
select pg_temp.check(not public.mentoring_provision_record(pg_temp.sid('IN'), null, 'mtg_in', null, null, null), 'no lease is refused');
select pg_temp.check(not public.mentoring_provision_record(gen_random_uuid(), pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'IN'), 'mtg_in', null, null, null), 'a wrong session is refused');
reset role;
select pg_temp.check(pg_temp.sf('IN', 'provider_meeting_id') is null and pg_temp.sf('IN', 'provision_state') = 'pending', 'and nothing was written');
set local role service_role;
select pg_temp.check(public.mentoring_provision_record(pg_temp.sid('IN'), pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'IN'), 'mtg_in', null, null, null), 'the meeting id is recorded');
reset role;
select pg_temp.check(pg_temp.sf('IN', 'provider_meeting_id') = 'mtg_in' and pg_temp.sf('IN', 'provision_state') = 'pending', 'a meeting without tokens is still pending');
set local role service_role;
select pg_temp.check(not public.mentoring_provision_record(pg_temp.sid('IN'), pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'IN'), 'mtg_other', 'mentor', 'pm_in', pg_temp.b64('sealed-mentor-token-IN')), 'a different meeting id is refused');
reset role;
select pg_temp.check(pg_temp.sf('IN', 'provider_meeting_id') = 'mtg_in' and pg_temp.sf('IN', 'mentor_participant_id') is null, 'and nothing of that call was kept');
set local role service_role;
select pg_temp.expect_error(format('select public.mentoring_provision_record(%L, %L, %L, %L, %L, %L)', pg_temp.sid('IN'), pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'IN'), 'mtg_in', 'host', 'pm_in', pg_temp.b64('x')), 'unknown role');
select pg_temp.expect_error(format('select public.mentoring_provision_record(%L, %L, %L, %L, %L, %L)', pg_temp.sid('IN'), pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'IN'), 'mtg_in', 'mentor', 'pm_in', ''), 'sealed token');
select pg_temp.check(public.mentoring_provision_record(pg_temp.sid('IN'), pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'IN'), 'mtg_in', 'mentor', 'pm_in', pg_temp.b64('sealed-mentor-token-IN')), 'the mentor participant is recorded');
reset role;
select pg_temp.check(pg_temp.sf('IN', 'provision_state') = 'pending' and pg_temp.sf('IN', 'lease_token') is not null, 'one token: still pending, still leased');
select pg_temp.check((select s.mentor_token_sealed = convert_to('sealed-mentor-token-IN', 'UTF8') and s.client_token_sealed is null
                        from public.mentoring_sessions s where s.id = pg_temp.sid('IN')), 'the sealed bytes are stored as sent');
set local role service_role;
select pg_temp.check(public.mentoring_provision_record(pg_temp.sid('IN'), pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'IN'), null, 'client', 'pc_in', pg_temp.b64('sealed-client-token-IN')), 'the client participant is recorded');
reset role;
select pg_temp.check(pg_temp.sf('IN', 'provision_state') = 'ready' and pg_temp.sf('IN', 'lease_token') is null and pg_temp.sf('IN', 'lease_until') is null
                     and pg_temp.sf('IN', 'tokens_issued_at') is not null and pg_temp.sf('IN', 'client_participant_id') = 'pc_in', 'both tokens: ready, lease released');

-- A failure backs off and releases the lease; the row is not due again until then.
set local role service_role;
select public.mentoring_provision_fail(pg_temp.sid('OTHER'), pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'OTHER'), 300, 'provider_429', false);
reset role;
select pg_temp.check(pg_temp.sf('OTHER', 'provision_state') = 'pending' and pg_temp.sf('OTHER', 'lease_token') is null and pg_temp.sf('OTHER', 'last_error') = 'provider_429'
                     and pg_temp.sf('OTHER', 'next_attempt_at')::timestamptz = now() + interval '300 seconds' and pg_temp.sf('OTHER', 'attempts') = '1', 'backed off 300 seconds');
set local role service_role;
select public.mentoring_provision_fail(pg_temp.sid('EARLY'), gen_random_uuid(), 300, 'provider_500', true);
reset role;
select pg_temp.check(pg_temp.sf('EARLY', 'provision_state') = 'pending' and pg_temp.sf('EARLY', 'lease_token') is not null and pg_temp.sf('EARLY', 'last_error') is null, 'a wrong lease fails nothing');
set local role service_role;
select pg_temp.check(public.mentoring_provision_claim(10, 120) = '[]'::jsonb, 'OTHER is backing off and the rest are leased: nothing to claim');
reset role;
-- The leases expire: the rows are claimable again, under new tokens.
update public.mentoring_sessions set lease_until = now() - interval '1 second' where booking_id in (pg_temp.id('EARLY'), pg_temp.id('LIS'), pg_temp.id('HF'), pg_temp.id('FAR'));
set local role service_role;
select set_config('test.claim2', public.mentoring_provision_claim(10, 120)::text, false);
reset role;
select pg_temp.check(jsonb_array_length(current_setting('test.claim2')::jsonb) = 4, 'the four expired leases are claimed again');
select pg_temp.check(pg_temp.lease_of(current_setting('test.claim2')::jsonb, 'EARLY') <> pg_temp.lease_of(current_setting('test.claim1')::jsonb, 'EARLY'), 'under a new token');
select pg_temp.check(pg_temp.sf('EARLY', 'attempts') = '2', 'the second attempt is counted');
set local role service_role;
select public.mentoring_provision_fail(pg_temp.sid('HF'), pg_temp.lease_of(current_setting('test.claim2')::jsonb, 'HF'), 60, 'provider_403', true);
reset role;
select pg_temp.check(pg_temp.sf('HF', 'provision_state') = 'failed' and pg_temp.sf('HF', 'lease_token') is null, 'a terminal failure parks the row');
update public.mentoring_sessions set attempts = 8 where booking_id = pg_temp.id('LIS');
set local role service_role;
select public.mentoring_provision_fail(pg_temp.sid('LIS'), pg_temp.lease_of(current_setting('test.claim2')::jsonb, 'LIS'), 60, 'provider_503 <with junk>', false);
reset role;
select pg_temp.check(pg_temp.sf('LIS', 'provision_state') = 'failed' and pg_temp.sf('LIS', 'last_error') = 'provider_503withjunk', 'attempts at 8: this (the eighth) failure parks the row; the code is kept plain');

-- ── OWN TOKEN: the ticket once the room is ready ───────────────────────────────────────────
select set_config('test.sid_in', pg_temp.sid('IN')::text, false);
select pg_temp.act('CL'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('IN') ->> 'state' = 'ready', 'ready for the client');
select pg_temp.check(pg_temp.ticket('IN') ->> 'provider_meeting_id' = 'mtg_in', 'ready: with the meeting id');
select pg_temp.check(pg_temp.ticket('IN') ->> 'token_sealed' = pg_temp.b64('sealed-client-token-IN'), 'the client gets the client token, base64, unwrapped');
select pg_temp.check(decode(pg_temp.ticket('IN') ->> 'token_sealed', 'base64') = convert_to('sealed-client-token-IN', 'UTF8'), 'which decodes to the stored bytes');
select pg_temp.check(pg_temp.ticket('IN')::text not like '%' || pg_temp.b64('sealed-mentor-token-IN') || '%', 'and never the mentor token');
select pg_temp.check((pg_temp.ticket('IN') ->> 'session_id')::uuid = pg_temp.id('sid_in') and (pg_temp.ticket('IN') ->> 'joined_recorded')::boolean = false, 'session id, not joined yet');
select pg_temp.check(pg_temp.ticket('EARLY') ->> 'state' = 'too_early' and not (pg_temp.ticket('EARLY') ? 'token_sealed'), 'still too early for EARLY');
reset role;
select pg_temp.act('MT'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('IN') ->> 'state' = 'ready' and pg_temp.ticket('IN') ->> 'role' = 'mentor', 'ready for the mentor');
select pg_temp.check(pg_temp.ticket('IN') ->> 'token_sealed' = pg_temp.b64('sealed-mentor-token-IN'), 'the mentor gets the mentor token');
select pg_temp.check(pg_temp.ticket('IN')::text not like '%' || pg_temp.b64('sealed-client-token-IN') || '%', 'and never the client token');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('IN') = '{"state": "unavailable"}'::jsonb, 'a ready room is still nothing to a stranger');
reset role;

-- ── On demand: a person at the door ────────────────────────────────────────────────────────
set local role service_role;
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('CL'), pg_temp.id('IN'), 60) = '{"state": "ready"}'::jsonb, 'a ready room: ready');
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('ST'), pg_temp.id('OTHER'), 60) = '{"state": "unavailable"}'::jsonb, 'a stranger: unavailable');
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('CL'), pg_temp.id('EARLY'), 60) = '{"state": "unavailable"}'::jsonb, 'outside the window: unavailable');
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('C2'), pg_temp.id('NOTZ'), 60) = '{"state": "unavailable"}'::jsonb, 'no zone: unavailable');
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('MT'), pg_temp.id('SELF'), 60) = '{"state": "unavailable"}'::jsonb, 'self: unavailable');
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('BK'), pg_temp.id('BLK'), 60) = '{"state": "unavailable"}'::jsonb, 'blocked: unavailable');
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('CL'), pg_temp.id('PEND'), 60) = '{"state": "unavailable"}'::jsonb, 'not approved: unavailable');
reset role;
select pg_temp.check(pg_temp.sid('NOTZ') is null and pg_temp.sid('SELF') is null and pg_temp.sid('PEND') is null, 'and no row was created for them');
-- OTHER: inside its window? Not yet (T+50). A booking inside the window with no row: NEW.
select pg_temp.act_none();
select pg_temp.book('NEW', 'C2', 'BR3', 'S2H', pg_temp.t(interval '-10 minutes'), 'approved', 'UTC', 'video', 120);
set local role service_role;
select set_config('test.od1', public.mentoring_on_demand_claim(pg_temp.id('C2'), pg_temp.id('NEW'), 60)::text, false);
reset role;
select pg_temp.check(current_setting('test.od1')::jsonb ->> 'state' = 'claimed' and current_setting('test.od1')::jsonb ->> 'role' = 'client', 'claimed by the customer');
select pg_temp.check(pg_temp.sid('NEW') is not null and (current_setting('test.od1')::jsonb ->> 'session_id')::uuid = pg_temp.sid('NEW'), 'the row was created on demand');
select pg_temp.check(current_setting('test.od1')::jsonb ->> 'service_title' = 'Duas horas', 'the claim at the door carries the service''s title too');
select pg_temp.check(pg_temp.sf('NEW', 'attempts') = '1' and (current_setting('test.od1')::jsonb ->> 'lease_token')::uuid = pg_temp.sf('NEW', 'lease_token')::uuid, 'under a lease');
select pg_temp.check(pg_temp.sf('NEW', 'duration_minutes') = '120' and pg_temp.sf('NEW', 'ends_at')::timestamptz = pg_temp.t(interval '110 minutes'), 'with the service''s 2 hours');
select pg_temp.check(current_setting('test.od1')::jsonb ->> 'client_name' = (select full_name from public.profiles where id = pg_temp.id('C2')), 'and the names');
set local role service_role;
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('MY'), pg_temp.id('NEW'), 60) = '{"state": "busy"}'::jsonb, 'the mentor at the same door: busy while the lease lives');
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('C2'), pg_temp.id('NEW'), 60) = '{"state": "busy"}'::jsonb, 'the same person again: busy');
-- The attempt fails for good; the next person at the door still gets one more try.
select public.mentoring_provision_fail(pg_temp.sid('NEW'), (current_setting('test.od1')::jsonb ->> 'lease_token')::uuid, 60, 'provider_500', true);
reset role;
select pg_temp.check(pg_temp.sf('NEW', 'provision_state') = 'failed', 'parked');
set local role service_role;
select set_config('test.od2', public.mentoring_on_demand_claim(pg_temp.id('MY'), pg_temp.id('NEW'), 60)::text, false);
reset role;
select pg_temp.check(current_setting('test.od2')::jsonb ->> 'state' = 'claimed' and current_setting('test.od2')::jsonb ->> 'role' = 'mentor', 'claimed by the mentor');
select pg_temp.check(pg_temp.sf('NEW', 'provision_state') = 'pending' and pg_temp.sf('NEW', 'attempts') = '2', 'back in the queue, counted');
select pg_temp.check(not (current_setting('test.od2') ~* 'token_sealed|sealed-'), 'no token in a claim');
-- The on-demand path mints ONE role and releases the lease (p_release_lease), so the other party
-- at the door mints the missing role at once instead of waiting the lease out.
set local role service_role;
select pg_temp.check(public.mentoring_provision_record(pg_temp.sid('NEW'), (current_setting('test.od2')::jsonb ->> 'lease_token')::uuid, 'mtg_new', null, null, null), 'the meeting is recorded under the on-demand lease');
reset role;
select pg_temp.check(pg_temp.sf('NEW', 'provider_meeting_id') = 'mtg_new' and pg_temp.sf('NEW', 'lease_token') is not null, 'the default keeps the lease');
set local role service_role;
select pg_temp.check(public.mentoring_provision_record(pg_temp.sid('NEW'), (current_setting('test.od2')::jsonb ->> 'lease_token')::uuid, null, 'mentor', 'pm_new', pg_temp.b64('sealed-mentor-token-NEW'), true), 'the mentor token is recorded and the lease released');
reset role;
select pg_temp.check(pg_temp.sf('NEW', 'provision_state') = 'pending' and pg_temp.sf('NEW', 'lease_token') is null and pg_temp.sf('NEW', 'lease_until') is null
                     and pg_temp.sf('NEW', 'mentor_participant_id') = 'pm_new' and pg_temp.sf('NEW', 'client_participant_id') is null, 'released: one token, still pending, no lease');
set local role service_role;
select pg_temp.check(not public.mentoring_provision_record(pg_temp.sid('NEW'), (current_setting('test.od2')::jsonb ->> 'lease_token')::uuid, null, 'client', 'pc_new', pg_temp.b64('x'), true), 'the released lease is spent');
-- A give-back: the Worker claimed for the customer, then its mint limit (or the platform budget)
-- refused before any provider call, and it hands the lease back with a record that records
-- nothing (every field null, p_release_lease). True; the lease gone; the attempt the claim
-- counted refunded; nothing else touched — and the next person at the door claims at once.
select set_config('test.od_gb', public.mentoring_on_demand_claim(pg_temp.id('C2'), pg_temp.id('NEW'), 60)::text, false);
reset role;
select pg_temp.check(current_setting('test.od_gb')::jsonb ->> 'state' = 'claimed' and pg_temp.sf('NEW', 'attempts') = '3', 'claimed for the give-back: the claim counted an attempt');
set local role service_role;
select pg_temp.check(public.mentoring_provision_record(pg_temp.sid('NEW'), (current_setting('test.od_gb')::jsonb ->> 'lease_token')::uuid, null, null, null, null, true), 'a give-back answers true');
reset role;
select pg_temp.check(pg_temp.sf('NEW', 'lease_token') is null and pg_temp.sf('NEW', 'lease_until') is null and pg_temp.sf('NEW', 'attempts') = '2'
                     and pg_temp.sf('NEW', 'provision_state') = 'pending' and pg_temp.sf('NEW', 'provider_meeting_id') = 'mtg_new'
                     and pg_temp.sf('NEW', 'mentor_participant_id') = 'pm_new' and pg_temp.sf('NEW', 'client_participant_id') is null
                     and pg_temp.sf('NEW', 'last_error') = 'provider_500' and pg_temp.sf('NEW', 'next_attempt_at')::timestamptz = now() + interval '60 seconds',
                     'given back: no lease, the attempt refunded, the row otherwise as the claim found it');
set local role service_role;
select pg_temp.check(not public.mentoring_provision_record(pg_temp.sid('NEW'), (current_setting('test.od_gb')::jsonb ->> 'lease_token')::uuid, null, null, null, null, true), 'a give-back is final: that lease is spent');
-- The same empty record WITHOUT p_release_lease (the scanner's default) is a no-op that keeps
-- the lease and the attempt.
select set_config('test.od_gb2', public.mentoring_on_demand_claim(pg_temp.id('C2'), pg_temp.id('NEW'), 60)::text, false);
select pg_temp.check(public.mentoring_provision_record(pg_temp.sid('NEW'), (current_setting('test.od_gb2')::jsonb ->> 'lease_token')::uuid, null, null, null, null), 'an empty record without a release answers true');
reset role;
select pg_temp.check(pg_temp.sf('NEW', 'lease_token')::uuid = (current_setting('test.od_gb2')::jsonb ->> 'lease_token')::uuid and pg_temp.sf('NEW', 'attempts') = '3', 'and keeps the lease and the attempt');
set local role service_role;
select pg_temp.check(public.mentoring_provision_record(pg_temp.sid('NEW'), (current_setting('test.od_gb2')::jsonb ->> 'lease_token')::uuid, null, null, null, null, true), 'then given back');
reset role;
select pg_temp.check(pg_temp.sf('NEW', 'lease_token') is null and pg_temp.sf('NEW', 'attempts') = '2', 'released, refunded');
set local role service_role;
select set_config('test.od3', public.mentoring_on_demand_claim(pg_temp.id('C2'), pg_temp.id('NEW'), 60)::text, false);
reset role;
select pg_temp.check(current_setting('test.od3')::jsonb ->> 'state' = 'claimed' and current_setting('test.od3')::jsonb ->> 'role' = 'client'
                     and current_setting('test.od3')::jsonb ->> 'provider_meeting_id' = 'mtg_new'
                     and (current_setting('test.od3')::jsonb ->> 'has_mentor_token')::boolean
                     and not (current_setting('test.od3')::jsonb ->> 'has_client_token')::boolean, 'the customer claims at once and sees what is missing');
select pg_temp.check(pg_temp.sf('NEW', 'attempts') = '3' and pg_temp.sf('NEW', 'lease_token')::uuid = (current_setting('test.od3')::jsonb ->> 'lease_token')::uuid, 'under a new lease, counted');

-- ── The caller says they came in ───────────────────────────────────────────────────────────
select pg_temp.act('CL'); set local role authenticated;
select pg_temp.check(public.mentoring_mark_joined(pg_temp.id('IN')), 'the client records joining');
select pg_temp.check((pg_temp.ticket('IN') ->> 'joined_recorded')::boolean, 'and the ticket says so');
select pg_temp.check(public.mentoring_mark_joined(pg_temp.id('IN')), 'twice is fine');
select pg_temp.check(not public.mentoring_mark_joined(pg_temp.id('EARLY')), 'not before the window');
select pg_temp.check(not public.mentoring_mark_joined(pg_temp.id('OVER')), 'not after it');
select pg_temp.check(not public.mentoring_mark_joined(pg_temp.id('OTHER')), 'not somebody else''s');
reset role;
select pg_temp.check(pg_temp.sf('IN', 'client_joined_at')::timestamptz = now() and pg_temp.sf('IN', 'mentor_joined_at') is null, 'the client''s own column only');
select pg_temp.act('MT'); set local role authenticated;
select pg_temp.check((pg_temp.ticket('IN') ->> 'joined_recorded')::boolean = false, 'the mentor''s ticket speaks of the mentor');
select pg_temp.check(public.mentoring_mark_joined(pg_temp.id('IN')), 'the mentor records joining');
reset role;
select pg_temp.check(pg_temp.sf('IN', 'mentor_joined_at')::timestamptz = now(), 'the mentor''s column');
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.check(not public.mentoring_mark_joined(pg_temp.id('IN')), 'a stranger records nothing');
reset role;
-- A token of one's own is what counts, not provision_state = 'ready': NEW is half provisioned
-- (the mentor's token only), and the mentor did enter the room.
select pg_temp.act('MY'); set local role authenticated;
select pg_temp.check(public.mentoring_mark_joined(pg_temp.id('NEW')), 'the mentor of a half-provisioned room records joining with their own token');
select pg_temp.check(pg_temp.ticket('NEW') ->> 'state' = 'not_provisioned' and (pg_temp.ticket('NEW') ->> 'joined_recorded')::boolean
                     and pg_temp.ticket('NEW') ->> 'provider_meeting_id' = 'mtg_new', 'while the ticket still says not_provisioned (and names the meeting)');
reset role;
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.check(not public.mentoring_mark_joined(pg_temp.id('NEW')), 'the customer, whose token does not exist yet, records nothing');
reset role;
select pg_temp.check(pg_temp.sf('NEW', 'mentor_joined_at')::timestamptz = now() and pg_temp.sf('NEW', 'client_joined_at') is null
                     and pg_temp.sf('OVER', 'client_joined_at') is null, 'the mentor''s column only; nothing for OVER');
-- The customer's token arrives (minted at the door under the new lease): now the customer too.
set local role service_role;
select pg_temp.check(public.mentoring_provision_record(pg_temp.sid('NEW'), (current_setting('test.od3')::jsonb ->> 'lease_token')::uuid, null, 'client', 'pc_new', pg_temp.b64('sealed-client-token-NEW'), true), 'the client token completes the room');
reset role;
select pg_temp.check(pg_temp.sf('NEW', 'provision_state') = 'ready' and pg_temp.sf('NEW', 'lease_token') is null, 'ready');
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('NEW') ->> 'state' = 'ready' and pg_temp.ticket('NEW') ->> 'provider_meeting_id' = 'mtg_new'
                     and pg_temp.ticket('NEW') ->> 'token_sealed' = pg_temp.b64('sealed-client-token-NEW'), 'ready for the customer, with the meeting id');
select pg_temp.check(public.mentoring_mark_joined(pg_temp.id('NEW')), 'and now the customer records joining');
reset role;
select pg_temp.check(pg_temp.sf('NEW', 'client_joined_at')::timestamptz = now(), 'the customer''s column');

-- ── The zone of a business moves no booking: an instant is absolute (A18). The zone is set by the
-- owner's schedule (availability_save, scheduling_v2), and the session rows keep what they were booked with.
select pg_temp.act_none();
select pg_temp.session_row('HP', 'BH', 'MH', 'C2', pg_temp.t(interval '-2 hours'), 45, 'mtg_hp', true, true);
update public.business_profiles set timezone = 'Asia/Tokyo' where id = pg_temp.id('BH');
select pg_temp.check(pg_temp.sf('HF', 'time_zone') = 'UTC' and pg_temp.sf('HF', 'starts_at')::timestamptz = pg_temp.t(interval '3 hours'),
                     'a zone change leaves the future row where it was');
select pg_temp.check(pg_temp.sf('HP', 'time_zone') = 'UTC' and pg_temp.sf('HP', 'starts_at')::timestamptz = pg_temp.t(interval '-2 hours'), 'the past row keeps its instant');
update public.business_profiles set timezone = 'UTC' where id = pg_temp.id('BH');

-- ── Upcoming: both roles, the window, never a token ────────────────────────────────────────
select pg_temp.book('NOROW', 'CL', 'B', 'S60', pg_temp.t(interval '1100 minutes'), 'approved');
select pg_temp.book('CX', 'CL', 'BR2', 'SR2', pg_temp.t(interval '-20 minutes'), 'approved');
select pg_temp.session_row('CX', 'BR2', 'MX', 'CL', pg_temp.t(interval '-20 minutes'), 60, 'mtg_cx', true, true);
update public.mentoring_sessions set status = 'closed', close_state = 'done', close_reason = 'ended', closed_at = now() where booking_id = pg_temp.id('CX');
select pg_temp.act('CL'); set local role authenticated;
-- CX was closed early and its booking is approved again: the closed row no longer speaks for
-- the booking, which is judged afresh (inside its window, no live row: not_provisioned).
select pg_temp.check(pg_temp.ticket('CX') ->> 'state' = 'not_provisioned' and pg_temp.ticket('CX') -> 'session_id' = 'null'::jsonb
                     and not (pg_temp.ticket('CX') ? 'token_sealed'), 'closed early, approved again: judged afresh, the closed row''s token never released');
select set_config('test.up_cl', public.mentoring_upcoming()::text, false);
reset role;
select pg_temp.check(pg_temp.listed(current_setting('test.up_cl')::jsonb) = pg_temp.ids('CX', 'IN', 'EARLY', 'NOROW'), 'the customer: from three hours ago to three days ahead, in order (video only: STD is standard)');
select pg_temp.check((select bool_and(e ->> 'role' = 'client' and (
                          (e ->> 'business_id')::uuid = pg_temp.id('B') and e ->> 'counterpart_name' = 'Consultoria B')
                        or ((e ->> 'business_id')::uuid = pg_temp.id('BR2') and e ->> 'counterpart_name' = 'Mentora X'))
                        from jsonb_array_elements(current_setting('test.up_cl')::jsonb) e), 'as client, facing the business of each booking');
-- The status of each row, by booking: the scheduled row's status, or null without one. CX's closed row does not count.
select pg_temp.check((select e -> 'status' = 'null'::jsonb from jsonb_array_elements(current_setting('test.up_cl')::jsonb) e where e ->> 'booking_id' = pg_temp.id('CX')::text)
                     and (select e ->> 'status' = 'scheduled' from jsonb_array_elements(current_setting('test.up_cl')::jsonb) e where e ->> 'booking_id' = pg_temp.id('IN')::text),
                     'CX, whose row is closed, shows no status; IN, with its scheduled row, shows scheduled');
select pg_temp.check((current_setting('test.up_cl')::jsonb -> 1 ->> 'starts_at')::timestamptz = pg_temp.t(interval '-5 minutes')
                     and (current_setting('test.up_cl')::jsonb -> 1 ->> 'join_opens_at')::timestamptz = pg_temp.t(interval '-15 minutes')
                     and (current_setting('test.up_cl')::jsonb -> 1 ->> 'ends_at')::timestamptz = pg_temp.t(interval '85 minutes'), 'the clock of IN');
select pg_temp.check(not (current_setting('test.up_cl') ~* 'token|participant|lease|meeting'), 'never a token, a participant id, a lease or a meeting id');
select pg_temp.act('MT'); set local role authenticated;
select set_config('test.up_mt', public.mentoring_upcoming()::text, false);
reset role;
select pg_temp.check(pg_temp.listed(current_setting('test.up_mt')::jsonb) = pg_temp.ids('IN', 'EARLY', 'NOROW'), 'the owner: the same three of B, video only (not SELF, not the blocked pair, not the old ones, not CX, whose mentor is another)');
select pg_temp.check((select bool_and(e ->> 'role' = 'mentor' and e ->> 'counterpart_name' = (select full_name from public.profiles where id = pg_temp.id('CL')))
                        from jsonb_array_elements(current_setting('test.up_mt')::jsonb) e), 'as mentor, facing the customer');
select pg_temp.act('C2'); set local role authenticated;
select set_config('test.up_c2', public.mentoring_upcoming()::text, false);
reset role;
select pg_temp.check(pg_temp.listed(current_setting('test.up_c2')::jsonb) = pg_temp.ids('HP', 'NEW', 'OTHER', 'LIS', 'HF'), 'C2: HP, NEW, OTHER, LIS, HF (not NOTZ, not the cancelled or old ones)');
select pg_temp.act('MH'); set local role authenticated;
select pg_temp.check(pg_temp.listed(public.mentoring_upcoming()) = pg_temp.ids('HP', 'HF'), 'the Hub owner: HP and HF (the video bookings of BH in the window)');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.check(public.mentoring_upcoming() = '[]'::jsonb, 'a stranger: nothing');
reset role;
select pg_temp.act('BU'); set local role authenticated;
select pg_temp.check(public.mentoring_upcoming() = '[]'::jsonb, 'a banned customer: nothing');
reset role;
select pg_temp.act_none();
select pg_temp.check(public.mentoring_upcoming() = '[]'::jsonb, 'no JWT: nothing');

-- ── ONE LIVE ROW: a booking closed early and approved again gets a fresh scheduled row ─────
set local role service_role;
select pg_temp.check(public.mentoring_materialize_due(48, pg_temp.ids('B', 'BR2'), 100) = 2, 'B and BR2 again: NOROW and CX (closed early) get rows');
select pg_temp.check(public.mentoring_materialize_due(48, pg_temp.ids('B'), 100) = 0, 'and only once');
reset role;
select pg_temp.check((select count(*) from public.mentoring_sessions s where s.booking_id = pg_temp.id('CX')) = 2
                     and (select count(*) from public.mentoring_sessions s where s.booking_id = pg_temp.id('CX') and s.status = 'closed' and s.close_reason = 'ended' and s.provider_meeting_id = 'mtg_cx') = 1
                     and pg_temp.sf('CX', 'status') = 'scheduled' and pg_temp.sf('CX', 'provision_state') = 'pending' and pg_temp.sf('CX', 'provider_meeting_id') is null,
                     'CX: the closed row stays for the record, a fresh pending row is the live one');
select pg_temp.expect_error(format($q$insert into public.mentoring_sessions (booking_id, starts_at, ends_at, time_zone, duration_minutes) values (%L, now(), now() + interval '1 hour', 'UTC', 60)$q$, pg_temp.id('CX')),
                            'duplicate key');
select set_config('test.sid_cx', pg_temp.sid('CX')::text, false);
select pg_temp.act('CL'); set local role authenticated;
select pg_temp.check((pg_temp.ticket('CX') ->> 'session_id')::uuid = pg_temp.id('sid_cx') and pg_temp.ticket('CX') ->> 'state' = 'not_provisioned', 'the ticket reads the fresh row');
reset role;
-- The same at the door: RB's room was closed, the booking approved again, the customer arrives.
select pg_temp.act_none();
select pg_temp.book('RB', 'CL', 'BH', 'SH', pg_temp.t(interval '-8 minutes'), 'approved', 'UTC', 'video', 45);
select set_config('test.RB_closed', pg_temp.session_row('RB', 'BH', 'MH', 'CL', pg_temp.t(interval '-8 minutes'), 45, 'mtg_rb', true, true)::text, false);
update public.mentoring_sessions set status = 'closed', close_state = 'done', close_reason = 'ended', closed_at = now() where id = pg_temp.id('RB_closed');
set local role service_role;
select set_config('test.od_rb', public.mentoring_on_demand_claim(pg_temp.id('CL'), pg_temp.id('RB'), 60)::text, false);
reset role;
select pg_temp.check(current_setting('test.od_rb')::jsonb ->> 'state' = 'claimed' and (current_setting('test.od_rb')::jsonb ->> 'session_id')::uuid <> pg_temp.id('RB_closed')
                     and current_setting('test.od_rb')::jsonb -> 'provider_meeting_id' = 'null'::jsonb
                     and (select count(*) from public.mentoring_sessions s where s.booking_id = pg_temp.id('RB') and s.status = 'scheduled') = 1,
                     'RB: a fresh row is created and claimed; the closed room is not reused');

-- ── Closing: rooms without a meeting close here; EVERY meeting goes to the provider under a lease
select pg_temp.act_none();
select pg_temp.session_row('CJ', 'B', 'MT', 'CL', pg_temp.t(interval '-5 hours'), 60, 'mtg_cj', true, false);
select pg_temp.session_row('CU1', 'B', 'MT', 'C2', pg_temp.t(interval '-6 hours'), 60, null, false, false);
select pg_temp.session_row('CU2', 'B', 'MT', 'C2', pg_temp.t(interval '-7 hours'), 60, 'mtg_cu2', false, false);
select pg_temp.session_row('CB', 'B', 'MT', 'C2', pg_temp.t(interval '5 hours'), 60, 'mtg_cb', false, true);
select set_config('test.CD', pg_temp.session_row(null, 'B', 'MT', 'C2', pg_temp.t(interval '-3 hours'), 60, 'mtg_cd', true, true)::text, false);
set local role service_role;
select set_config('test.close1', public.mentoring_close_claim(10, 120)::text, false);
reset role;
-- HP (45 minutes, two hours ago) is over by more than 30 minutes too, and was used. CU2 and OVER
-- have a meeting nobody came to: a stored token must never open that room later, so the
-- provider hears of them too.
select pg_temp.check((select array_agg((e ->> 'session_id')::uuid order by (e ->> 'session_id')::uuid) from jsonb_array_elements(current_setting('test.close1')::jsonb) e)
                     = (select array_agg(x order by x) from unnest(array[pg_temp.sid('CJ'), pg_temp.sid('CB'), pg_temp.id('CD'), pg_temp.sid('HP'), pg_temp.sid('CU2'), pg_temp.sid('OVER')]) x),
                     'returned: every room with a meeting — over (CJ, HP, CU2, OVER), withdrawn (CB), booking deleted (CD)');
select pg_temp.check((select bool_and(e ->> 'provider_meeting_id' in ('mtg_cj', 'mtg_cb', 'mtg_cd', 'mtg_hp', 'mtg_cu2', 'mtg_over') and (e ->> 'lease_token') is not null)
                        from jsonb_array_elements(current_setting('test.close1')::jsonb) e), 'with the meeting id and a lease');
select pg_temp.check(pg_temp.sf('CU1', 'close_state') = 'done' and pg_temp.sf('CU1', 'status') = 'closed' and pg_temp.sf('CU1', 'close_reason') = 'unused', 'never provisioned: closed as unused');
select pg_temp.check(pg_temp.sf('CU2', 'close_state') = 'pending' and pg_temp.sf('CU2', 'status') = 'scheduled' and pg_temp.sf('CU2', 'lease_token') is not null, 'a meeting nobody came to still goes to the provider');
select pg_temp.check(pg_temp.sf('OVER', 'close_state') = 'pending' and pg_temp.sf('OVER', 'status') = 'scheduled' and pg_temp.sf('OVER', 'lease_token') is not null, 'the ready room nobody used too');
select pg_temp.check(pg_temp.sf('HF', 'close_state') = 'none' and pg_temp.sf('HF', 'status') = 'scheduled', 'HF is still ahead (its instant did not move with the zone): not closed');
select pg_temp.check(pg_temp.sf('POV', 'close_state') = 'done' and pg_temp.sf('POV', 'close_reason') = 'unused', 'pending and over, never provisioned: unused');
select pg_temp.check(pg_temp.sf('WD', 'close_state') = 'done' and pg_temp.sf('WD', 'close_reason') = 'unused', 'withdrawn before provisioning: unused');
select pg_temp.check((select s.close_state = 'done' and s.close_reason = 'unused' from public.mentoring_sessions s where s.id = pg_temp.id('ORPH')), 'booking gone before provisioning: unused');
select pg_temp.check(pg_temp.sf('CJ', 'close_state') = 'pending' and pg_temp.sf('CJ', 'status') = 'scheduled', 'a used room waits for the provider');
select pg_temp.check(pg_temp.sf('IN', 'close_state') = 'none' and pg_temp.sf('NEW', 'close_state') = 'none' and pg_temp.sf('EARLY', 'close_state') = 'none'
                     and pg_temp.sf('CX', 'close_state') = 'none' and pg_temp.sf('RB', 'close_state') = 'none', 'running and future sessions are left alone');
select pg_temp.check((select s.close_state = 'done' and s.close_reason = 'ended' and s.lease_token is null from public.mentoring_sessions s where s.booking_id = pg_temp.id('CX') and s.status = 'closed'), 'an already closed row is untouched');
set local role service_role;
select pg_temp.check(public.mentoring_close_claim(10, 120) = '[]'::jsonb, 'claimed twice: nothing while the leases live');
select public.mentoring_close_record(pg_temp.sid('CJ'), (select (e ->> 'lease_token')::uuid from jsonb_array_elements(current_setting('test.close1')::jsonb) e where (e ->> 'session_id')::uuid = pg_temp.sid('CJ')), true);
select public.mentoring_close_record(pg_temp.sid('CB'), (select (e ->> 'lease_token')::uuid from jsonb_array_elements(current_setting('test.close1')::jsonb) e where (e ->> 'session_id')::uuid = pg_temp.sid('CB')), false);
select public.mentoring_close_record(pg_temp.id('CD'), gen_random_uuid(), true);
reset role;
select pg_temp.check(pg_temp.sf('CJ', 'close_state') = 'done' and pg_temp.sf('CJ', 'status') = 'closed' and pg_temp.sf('CJ', 'close_reason') = 'ended'
                     and pg_temp.sf('CJ', 'closed_at')::timestamptz = now() and pg_temp.sf('CJ', 'lease_token') is null, 'confirmed: closed as ended');
select pg_temp.check(pg_temp.sf('CB', 'close_state') = 'pending' and pg_temp.sf('CB', 'status') = 'scheduled' and pg_temp.sf('CB', 'lease_token') is null, 'failed: still pending, lease released');
select pg_temp.check((select s.close_state = 'pending' and s.lease_token is not null from public.mentoring_sessions s where s.id = pg_temp.id('CD')), 'a wrong lease closes nothing');
set local role service_role;
select pg_temp.check((select array_agg((e ->> 'session_id')::uuid) from jsonb_array_elements(public.mentoring_close_claim(10, 120)) e) = array[pg_temp.sid('CB')], 'the next tick retries the failed one');
reset role;
-- The ticket of a closed-after-use session: no live row, and the clock says over.
select pg_temp.act('CL'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('CJ') ->> 'state' = 'ended' and pg_temp.ticket('CJ') -> 'session_id' = 'null'::jsonb and not (pg_temp.ticket('CJ') ? 'token_sealed'), 'a closed session is ended');
reset role;

-- ── NULL REFUSES: the gates do not lean on the bookings NOT NULLs ──────────────────────────
-- bookings_integrity made status and user_id NOT NULL; the functions must refuse a NULL on
-- their own (a later migration, a direct service-role write, a record a no-row SELECT INTO
-- left empty). The constraints are lifted inside this transaction only, which is rolled back.
select pg_temp.act_none();
alter table public.bookings alter column status drop not null;
alter table public.bookings alter column user_id drop not null;
-- A booking with NO status, a ready room inside its window: `status <> 'approved'` would be
-- NULL and let the clock hand out the token; IS DISTINCT FROM refuses.
select pg_temp.book('NULLST', 'CL', 'B', 'S60', pg_temp.t(interval '-7 minutes'), null);
select pg_temp.session_row('NULLST', 'B', 'MT', 'CL', pg_temp.t(interval '-7 minutes'), 60, 'mtg_nullst', false, false);
select pg_temp.check((select b.status is null from public.bookings b where b.id = pg_temp.id('NULLST')), 'the fixture: a booking whose status is NULL');
select pg_temp.act('CL'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('NULLST') = '{"state": "unavailable"}'::jsonb, 'a NULL status: unavailable to the customer, token or no token');
select pg_temp.check(not public.mentoring_mark_joined(pg_temp.id('NULLST')), 'and nothing is recorded');
reset role;
select pg_temp.act('MT'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('NULLST') = '{"state": "unavailable"}'::jsonb, 'a NULL status: unavailable to the mentor');
reset role;
set local role service_role;
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('CL'), pg_temp.id('NULLST'), 60) = '{"state": "unavailable"}'::jsonb, 'a NULL status at the door: unavailable');
reset role;
-- A booking with NO customer: `eligible` reads NULL (owner <> NULL), and `if not eligible` would
-- let the owner through to a state; IS DISTINCT FROM TRUE refuses.
select pg_temp.act_none();
select pg_temp.book('NOCL', null, 'B', 'S60', pg_temp.t(interval '1400 minutes'), 'approved');
select pg_temp.check((select f.eligible is null from public.mentoring_booking_facts(pg_temp.id('NOCL')) f), 'the fixture: eligible is NULL, not false');
select pg_temp.act('MT'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('NOCL') = '{"state": "unavailable"}'::jsonb, 'a NULL eligibility: unavailable to the owner');
select pg_temp.check(not public.mentoring_mark_joined(pg_temp.id('NOCL')), 'and nothing is recorded');
reset role;
set local role service_role;
select pg_temp.check(public.mentoring_on_demand_claim(pg_temp.id('MT'), pg_temp.id('NOCL'), 60) = '{"state": "unavailable"}'::jsonb, 'a NULL eligibility at the door: unavailable');
select pg_temp.check(public.mentoring_materialize_due(48, pg_temp.ids('B'), 100) = 0 and pg_temp.sid('NOCL') is null, 'and the scanner gives it no row');
reset role;

-- The console's switch (20261017140000): off, nothing video goes on — not the ticket, not the list,
-- not the scanner, not a room — for a booking that is otherwise eligible; on again, it is back.
select pg_temp.act_none();
update public.platform_settings set bool_value = false where key = 'mentoring_video_bookings';
select pg_temp.check((select f.eligible is false from public.mentoring_booking_facts(pg_temp.id('EARLY')) f), 'off: an eligible video booking is not eligible');
select pg_temp.act('MT'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('EARLY') = '{"state": "unavailable"}'::jsonb, 'off: the ticket answers unavailable');
select pg_temp.check(public.mentoring_upcoming() = '[]'::jsonb, 'off: the Entrar list is empty');
reset role;
set local role service_role;
select pg_temp.check(public.mentoring_materialize_due(168, null, 1000) = 0, 'off: the scanner prepares nothing');
select pg_temp.check(public.mentoring_provision_claim(500, 60) = '[]'::jsonb, 'off: no room is provisioned');
reset role;
update public.platform_settings set bool_value = true where key = 'mentoring_video_bookings';
select pg_temp.check((select f.eligible from public.mentoring_booking_facts(pg_temp.id('EARLY')) f), 'on again: the booking is eligible');

-- ── NEVER STRANDED (20261017160000) ────────────────────────────────────────────────────────
-- MF owns BF (no logo yet), whose service title is written with padding. AD1 (Portuguese) and AD2
-- (English) are admins (user_roles, as is_admin() reads it; profiles.role for this shim's is_admin);
-- NA holds another role. FAILD is CL's booking with BF at T+25 min: its window opens at T+15.
select pg_temp.act_none();
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['MF', 'AD1', 'AD2', 'NA'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@mentoring-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'Pessoa ' || initcap(lower(n)));
  end loop;
  update public.profiles set avatar_url = '/media/avatars/mf.png' where id = pg_temp.id('MF');
  update public.profiles set avatar_url = '/media/avatars/cl.png' where id = pg_temp.id('CL');
  update public.profiles set preferred_language = 'pt', role = 'admin' where id = pg_temp.id('AD1');
  update public.profiles set preferred_language = 'en', role = 'admin' where id = pg_temp.id('AD2');
  insert into public.user_roles (user_id, role) values (pg_temp.id('AD1'), 'admin'), (pg_temp.id('AD2'), 'admin'), (pg_temp.id('NA'), 'user');
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('MF'), 'Mentoria F', 'Mentoria F', 'active', 'UTC') returning id into v;
  perform set_config('test.BF', v::text, false);
  insert into public.services (business_id, title, status, duration) values (pg_temp.id('BF'), '  Mentoria de vistos  ', 'active', '60 minutos') returning id into v;
  perform set_config('test.SF', v::text, false);
end $$;
select pg_temp.book('FAILD', 'CL', 'BF', 'SF', pg_temp.t(interval '25 minutes'), 'approved');
select set_config('test.sid_failed', pg_temp.session_row('FAILD', 'BF', 'MF', 'CL', pg_temp.t(interval '25 minutes'), 60, null, false, false)::text, false);
-- Parked the way the old Worker parked a refused token: failed, eight attempts, due.
update public.mentoring_sessions
   set provision_state = 'failed', attempts = 8, last_error = 'provider_client_error', next_attempt_at = now() - interval '1 minute'
 where id = pg_temp.id('sid_failed');

-- A failed row is claimed again, with the service's title (trimmed) for its meeting; the label stays.
set local role service_role;
select set_config('test.nc1', public.mentoring_provision_claim(500, 120)::text, false);
reset role;
select pg_temp.check(pg_temp.claimed(current_setting('test.nc1')::jsonb, 'FAILD') is not null
                     and (pg_temp.claimed(current_setting('test.nc1')::jsonb, 'FAILD') ->> 'attempts')::integer = 9
                     and pg_temp.sf('FAILD', 'lease_token')::uuid = pg_temp.lease_of(current_setting('test.nc1')::jsonb, 'FAILD'),
                     'a failed row is claimed again, under a lease, the attempt counted');
select pg_temp.check(pg_temp.claimed(current_setting('test.nc1')::jsonb, 'FAILD') ->> 'service_title' = 'Mentoria de vistos', 'its meeting will carry the service''s title, trimmed');
select pg_temp.check(pg_temp.sf('FAILD', 'provision_state') = 'failed', 'failed stays a label for the operator, not a dead end');

-- Near the window: even a terminal report and a half-hour back-off come back when the join opens.
set local role service_role;
select public.mentoring_provision_fail(pg_temp.id('sid_failed'), pg_temp.lease_of(current_setting('test.nc1')::jsonb, 'FAILD'), 1800, 'provider_auth_error', true);
reset role;
select pg_temp.check(pg_temp.sf('FAILD', 'next_attempt_at')::timestamptz = pg_temp.t(interval '15 minutes')
                     and pg_temp.sf('FAILD', 'lease_token') is null and pg_temp.sf('FAILD', 'last_error') = 'provider_auth_error'
                     and pg_temp.sf('FAILD', 'provision_state') = 'failed',
                     'retry capped at the opening of the join (T+15), not T+30; lease released');
set local role service_role;
select pg_temp.check(pg_temp.claimed(public.mentoring_provision_claim(500, 120), 'FAILD') is null, 'not due yet: not claimed');
reset role;
-- Due again: claimed again. Inside the window a retry is a minute at the most.
update public.mentoring_sessions set next_attempt_at = now() - interval '1 second', starts_at = pg_temp.t(interval '-5 minutes'), ends_at = pg_temp.t(interval '55 minutes')
 where id = pg_temp.id('sid_failed');
set local role service_role;
select set_config('test.nc2', public.mentoring_provision_claim(500, 120)::text, false);
select public.mentoring_provision_fail(pg_temp.id('sid_failed'), pg_temp.lease_of(current_setting('test.nc2')::jsonb, 'FAILD'), 1800, 'provider_server_error', false);
reset role;
select pg_temp.check(pg_temp.lease_of(current_setting('test.nc2')::jsonb, 'FAILD') is not null
                     and pg_temp.sf('FAILD', 'next_attempt_at')::timestamptz = now() + interval '60 seconds' and pg_temp.sf('FAILD', 'attempts') = '10',
                     'inside the window: claimed again, and retried within a minute');
-- A shorter retry than the cap is kept as asked.
update public.mentoring_sessions set next_attempt_at = now() - interval '1 second' where id = pg_temp.id('sid_failed');
set local role service_role;
select set_config('test.nc3', public.mentoring_provision_claim(500, 120)::text, false);
select public.mentoring_provision_fail(pg_temp.id('sid_failed'), pg_temp.lease_of(current_setting('test.nc3')::jsonb, 'FAILD'), 30, 'provider_rate_limited', false);
reset role;
select pg_temp.check(pg_temp.sf('FAILD', 'next_attempt_at')::timestamptz = now() + interval '30 seconds', 'a retry sooner than the window is kept');
-- Days ahead, the back-off is the Worker's as asked.
update public.mentoring_sessions set next_attempt_at = now() - interval '1 second', starts_at = pg_temp.t(interval '3 days'), ends_at = pg_temp.t(interval '3 days 1 hour')
 where id = pg_temp.id('sid_failed');
set local role service_role;
select set_config('test.nc4', public.mentoring_provision_claim(500, 120)::text, false);
select public.mentoring_provision_fail(pg_temp.id('sid_failed'), pg_temp.lease_of(current_setting('test.nc4')::jsonb, 'FAILD'), 1800, 'provider_server_error', false);
reset role;
select pg_temp.check(pg_temp.sf('FAILD', 'next_attempt_at')::timestamptz = now() + interval '1800 seconds', 'three days ahead: the back-off as asked');
update public.mentoring_sessions set starts_at = pg_temp.t(interval '25 minutes'), ends_at = pg_temp.t(interval '85 minutes') where id = pg_temp.id('sid_failed');

-- The ticket carries the call screen's header to the parties, in every state that names a role,
-- and to nobody else. The client faces the business (its logo, else its owner's avatar).
select pg_temp.act('CL'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('FAILD') ->> 'state' = 'too_early'
                     and pg_temp.ticket('FAILD') ->> 'service_title' = 'Mentoria de vistos'
                     and pg_temp.ticket('FAILD') ->> 'counterpart_name' = 'Mentoria F'
                     and pg_temp.ticket('FAILD') ->> 'counterpart_avatar_url' = '/media/avatars/mf.png',
                     'the client: the service, the business by name, the owner''s avatar while the business has no logo');
select pg_temp.check(pg_temp.ticket('IN') ->> 'service_title' = 'Sessao de 90' and pg_temp.ticket('IN') ->> 'counterpart_name' = 'Consultoria B'
                     and pg_temp.ticket('PEND') ->> 'state' = 'not_approved' and pg_temp.ticket('PEND') ->> 'service_title' = 'Sessao de 60',
                     'every state with a role carries it (ready, not_approved)');
reset role;
-- A page's logo is its owner's photo since 20261023100000: a logo of its own reaches the page only on
-- the trusted path (no session), as a migration writes it.
select pg_temp.act_none();
update public.business_profiles set logo_url = '/media/business_profile_images/bf.png' where id = pg_temp.id('BF');
select pg_temp.act('CL'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('FAILD') ->> 'counterpart_avatar_url' = '/media/business_profile_images/bf.png', 'the business''s logo once it has one');
reset role;
select pg_temp.act('MF'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('FAILD') ->> 'role' = 'mentor'
                     and pg_temp.ticket('FAILD') ->> 'counterpart_name' = (select full_name from public.profiles where id = pg_temp.id('CL'))
                     and pg_temp.ticket('FAILD') ->> 'counterpart_avatar_url' = '/media/avatars/cl.png'
                     and pg_temp.ticket('FAILD') ->> 'service_title' = 'Mentoria de vistos',
                     'the mentor faces the client, as the upcoming list names them');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('FAILD') = '{"state": "unavailable"}'::jsonb, 'a stranger: unavailable and nothing else, no header');
reset role;
select pg_temp.act('OT'); set local role authenticated;
select pg_temp.check(pg_temp.ticket('OTHER') ->> 'counterpart_name' = (select full_name from public.profiles where id = pg_temp.id('C2'))
                     and pg_temp.ticket('OTHER') -> 'counterpart_avatar_url' = 'null'::jsonb, 'a counterpart without a picture: null');
reset role;

-- The provider's health: the first verdict is written, an unchanged one is not.
select pg_temp.act_none();
set local role service_role;
select pg_temp.check(public.mentoring_provider_health_record(true, 'ok'), 'the first verdict is written');
reset role;
select pg_temp.check((select ps.bool_value and ps.jsonb_value ->> 'code' = 'ok' and (ps.jsonb_value ->> 'ok')::boolean
                             and (ps.jsonb_value ->> 'since')::timestamptz = now() and (ps.jsonb_value ->> 'checked_at')::timestamptz = now()
                        from public.platform_settings ps where ps.key = 'mentoring_provider_health'),
                     'stored as {ok, code, since, checked_at}');
select pg_temp.check(not exists (select 1 from public.notifications n where n.type = 'mentoring_provider_rejected'), 'healthy: nobody is told anything');
update public.platform_settings set jsonb_value = jsonb_set(jsonb_value, '{checked_at}', '"2001-01-01T00:00:00+00:00"') where key = 'mentoring_provider_health';
set local role service_role;
select pg_temp.check(not public.mentoring_provider_health_record(true, 'ok'), 'the same verdict again: false');
reset role;
select pg_temp.check((select ps.jsonb_value ->> 'checked_at' from public.platform_settings ps where ps.key = 'mentoring_provider_health') = '2001-01-01T00:00:00+00:00',
                     'and nothing was written');

-- Healthy -> failing: written; every admin told once, in their own language; nobody else.
set local role service_role;
select pg_temp.check(public.mentoring_provider_health_record(false, 'auth_error'), 'a refusal is written');
reset role;
select pg_temp.check((select not ps.bool_value and ps.jsonb_value ->> 'code' = 'auth_error' and not (ps.jsonb_value ->> 'ok')::boolean
                             and (ps.jsonb_value ->> 'since')::timestamptz = now()
                        from public.platform_settings ps where ps.key = 'mentoring_provider_health'), 'failing since now');
select pg_temp.check((select count(*) from public.notifications n where n.type = 'mentoring_provider_rejected')
                     = (select count(*) from public.user_roles ur join public.profiles p on p.id = ur.user_id where ur.role = 'admin')
                     and (select count(*) from public.notifications n where n.type = 'mentoring_provider_rejected' and n.user_id = pg_temp.id('AD1')) = 1
                     and (select count(*) from public.notifications n where n.type = 'mentoring_provider_rejected' and n.user_id = pg_temp.id('AD2')) = 1,
                     'one notification for every admin');
select pg_temp.check(not exists (select 1 from public.notifications n where n.type = 'mentoring_provider_rejected' and n.user_id in (pg_temp.id('NA'), pg_temp.id('CL'))),
                     'nobody else is told');
select pg_temp.check((select n.title = 'Videochamadas em risco' and n.content like '%credenciais da plataforma (token da API)%'
                        from public.notifications n where n.type = 'mentoring_provider_rejected' and n.user_id = pg_temp.id('AD1'))
                     and (select n.title = 'Video calls at risk' and n.content like '%credentials (API token)%'
                        from public.notifications n where n.type = 'mentoring_provider_rejected' and n.user_id = pg_temp.id('AD2')),
                     'in each admin''s language, naming the credentials');
select pg_temp.check((select bool_and(n.status = 'sent' and not n.is_read and n.link_path is null and n.scheduled_for is null
                                      and n.dedupe_key = 'mentoring_provider:auth_error:' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD') || ':' || n.user_id)
                        from public.notifications n where n.type = 'mentoring_provider_rejected'),
                     'sent now, unread, with no link (the console has no public address), one key per admin, code and day');

-- Members never read the health row (they still read the switches) nor call the recorder.
select pg_temp.act('CL'); set local role authenticated;
select pg_temp.check((select count(*) from public.platform_settings ps where ps.key = 'mentoring_provider_health') = 0, 'a member does not read the provider''s health');
select pg_temp.check((select count(*) from public.platform_settings ps where ps.key = 'mentoring_video_bookings') = 1, 'but still reads the switches');
select pg_temp.expect_error($q$select public.mentoring_provider_health_record(true, 'ok')$q$, 'permission denied');
select pg_temp.expect_error('select public.admin_mentoring_video_state()', 'Admin only');
reset role;
set local role anon;
select pg_temp.expect_error($q$select public.mentoring_provider_health_record(true, 'ok')$q$, 'permission denied');
reset role;

-- Failing -> failing: the same code writes nothing; another code is written as the same outage and
-- tells nobody again.
update public.platform_settings set jsonb_value = jsonb_set(jsonb_value, '{since}', '"2001-01-01T00:00:00+00:00"') where key = 'mentoring_provider_health';
set local role service_role;
select pg_temp.check(not public.mentoring_provider_health_record(false, 'auth_error'), 'the same refusal again: false');
select pg_temp.check(public.mentoring_provider_health_record(false, 'config_error'), 'another refusal is written');
reset role;
select pg_temp.check((select ps.jsonb_value ->> 'code' = 'config_error' and ps.jsonb_value ->> 'since' = '2001-01-01T00:00:00+00:00'
                        from public.platform_settings ps where ps.key = 'mentoring_provider_health'), 'the same outage: since is kept');
select pg_temp.check((select count(*) from public.notifications n where n.type = 'mentoring_provider_rejected' and n.user_id = pg_temp.id('AD1')) = 1,
                     'failing to failing: nobody is told again');

-- Failing -> healthy: written, healthy since now. Failing again the same day with the same code (a
-- provider that flaps): written, and the admins already told today are not told again.
set local role service_role;
select pg_temp.check(public.mentoring_provider_health_record(true, 'ok'), 'the recovery is written');
reset role;
select pg_temp.check((select ps.bool_value and (ps.jsonb_value ->> 'since')::timestamptz = now()
                        from public.platform_settings ps where ps.key = 'mentoring_provider_health'), 'healthy since now');
set local role service_role;
select pg_temp.check(public.mentoring_provider_health_record(false, 'auth_error'), 'failing again is written');
reset role;
select pg_temp.check((select count(*) from public.notifications n where n.type = 'mentoring_provider_rejected' and n.user_id = pg_temp.id('AD1')) = 1,
                     'a flapping provider cannot flood the admins: one per admin, code and day');
set local role service_role;
select public.mentoring_provider_health_record(true, 'ok');
select pg_temp.check(public.mentoring_provider_health_record(false, 'config_error'), 'healthy -> config_error is written');
reset role;
select pg_temp.check((select count(*) from public.notifications n where n.type = 'mentoring_provider_rejected' and n.user_id = pg_temp.id('AD1')) = 2
                     and (select n.content like '%configuração da plataforma (aplicação ou presets)%' from public.notifications n
                           where n.type = 'mentoring_provider_rejected' and n.user_id = pg_temp.id('AD1') and n.dedupe_key like 'mentoring_provider:config_error:%'),
                     'another kind of refusal is told once too, naming the configuration');

-- Only the Worker's verdicts, and only consistent ones.
set local role service_role;
select pg_temp.expect_error($q$select public.mentoring_provider_health_record(true, 'auth_error')$q$, 'provider verdict');
select pg_temp.expect_error($q$select public.mentoring_provider_health_record(false, 'ok')$q$, 'provider verdict');
select pg_temp.expect_error($q$select public.mentoring_provider_health_record(null, 'ok')$q$, 'provider verdict');
select pg_temp.expect_error($q$select public.mentoring_provider_health_record(false, 'timeout')$q$, 'provider verdict');
select pg_temp.expect_error($q$select public.mentoring_provider_health_record(false, null)$q$, 'provider verdict');
reset role;

-- The console sees it. (The security-code table of 20260731180000, which the console's state reads,
-- is not part of this disposable database: it stands here with production's shape.)
create table if not exists public.platform_security_codes (key text primary key, code_hash text not null, updated_at timestamptz not null default now());
alter table public.platform_security_codes enable row level security;
revoke all on public.platform_security_codes from anon, authenticated;
select pg_temp.act('AD1'); set local role authenticated;
select pg_temp.check(public.admin_mentoring_video_state() -> 'provider_health' ->> 'code' = 'config_error'
                     and (public.admin_mentoring_video_state() -> 'provider_health' ->> 'ok')::boolean = false
                     and public.admin_mentoring_video_state() -> 'provider_health' ? 'since'
                     and public.admin_mentoring_video_state() -> 'provider_health' ? 'checked_at'
                     and (public.admin_mentoring_video_state() ->> 'enabled')::boolean,
                     'the console reads the provider''s health beside the switch');
reset role;
select pg_temp.act_none();
delete from public.platform_settings where key = 'mentoring_provider_health';
select pg_temp.act('AD1'); set local role authenticated;
select pg_temp.check(public.admin_mentoring_video_state() -> 'provider_health' = 'null'::jsonb, 'null until the Worker first records it');
reset role;
select pg_temp.act_none();

do $$ begin raise notice 'ALL MENTORING SESSIONS TESTS PASSED'; end $$;
rollback;
