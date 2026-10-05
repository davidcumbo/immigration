-- Bookings integrity — the rules of 20261005300000_bookings_integrity.sql, as executable checks.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh).
--
--   REQUEST     A booking is born pending, by the person it is for, for something bookable.
--   DECISION    Only the business confirms or declines; the customer can only withdraw.
--   ONE SLOT    One confirmed booking per service, day and hour — also when the guard is absent.
--   SILENCE     A refusal caused by a block reads exactly like any other "not available".
--   VISIBILITY  Everyone can learn which hours are taken; nobody learns by whom.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
-- No JWT at all: the trusted server-side path, where the guards step aside.
create function pg_temp.act_none() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.day(p_name text) returns date language sql as $$ select current_setting('test.' || p_name)::date $$;
create function pg_temp.run(p_sql text) returns void language plpgsql as $$ begin execute p_sql; end $$;
create function pg_temp.error_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlerrm;
end $$;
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
-- The insert the booking screen sends. A NULL status leaves the column to its default.
create function pg_temp.booking_sql(p_user text, p_business text, p_service text, p_day date, p_time text, p_status text default 'pending')
returns text language sql as $$
  select format(
    'insert into public.bookings (user_id, business_id, service_id, booking_date, booking_time, status) values (%L, %L, %L, %L, %L, %s)',
    pg_temp.id(p_user), pg_temp.id(p_business), pg_temp.id(p_service), p_day, p_time,
    case when p_status is null then 'default' else quote_literal(p_status) end)
$$;
-- The booking a customer holds for one slot.
create function pg_temp.slot_sql(p_set text, p_user text, p_service text, p_day date, p_time text)
returns text language sql as $$
  select format(
    'update public.bookings set %s where user_id = %L and service_id = %L and booking_date = %L and booking_time = %L',
    p_set, pg_temp.id(p_user), pg_temp.id(p_service), p_day, p_time)
$$;
create function pg_temp.status_of(p_user text, p_service text, p_day date, p_time text) returns text language sql as $$
  select status from public.bookings
   where user_id = pg_temp.id(p_user) and service_id = pg_temp.id(p_service)
     and booking_date = p_day and booking_time = p_time::time
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- C1, C2: customers. OW: owns the business. OT: owns another business. BL: blocked by the
-- owner. BM: has blocked the owner. ST: a stranger. R: the customer who asks too often.
do $$
declare
  n text;
  v uuid;
  all_days text[] := array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
begin
  foreach n in array array['C1', 'C2', 'OW', 'OT', 'BL', 'BM', 'ST', 'R'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@bookings-test.invalid');
    insert into public.profiles (id, full_name) values (v, 'User ' || n);
  end loop;

  insert into public.business_profiles (owner_id, name, status) values (pg_temp.id('OW'), 'Consultoria', 'active') returning id into v;
  perform set_config('test.B', v::text, false);
  insert into public.business_profiles (owner_id, name, status) values (pg_temp.id('OW'), 'Ainda em analise', 'pending') returning id into v;
  perform set_config('test.BI', v::text, false);
  insert into public.business_profiles (owner_id, name, status) values (pg_temp.id('OT'), 'Outro negocio', 'active') returning id into v;
  perform set_config('test.BO', v::text, false);

  -- S1: written by the business page editor (full English day names, listed hours).
  insert into public.services (business_id, title, status, available_days, available_hours)
  values (pg_temp.id('B'), 'Consulta', 'active', array['Monday', 'Wednesday'], array['09:00', '10:00', '11:00']) returning id into v;
  perform set_config('test.S1', v::text, false);
  -- S2: written by the Professional Hub editor (short day keys, no hours).
  insert into public.services (business_id, title, status, available_days, available_hours)
  values (pg_temp.id('B'), 'Sessao', 'active', all_days, null) returning id into v;
  perform set_config('test.S2', v::text, false);
  -- SP: not approved by moderation yet.
  insert into public.services (business_id, title, status, available_days, available_hours)
  values (pg_temp.id('B'), 'Por aprovar', 'pending', all_days, null) returning id into v;
  perform set_config('test.SP', v::text, false);
  -- SI: an active service of a business that is not public.
  insert into public.services (business_id, title, status, available_days, available_hours)
  values (pg_temp.id('BI'), 'De negocio fechado', 'active', all_days, null) returning id into v;
  perform set_config('test.SI', v::text, false);
  -- SR: every hour of every day, for the customer who asks too often.
  insert into public.services (business_id, title, status, available_days, available_hours)
  values (pg_temp.id('B'), 'Todas as horas', 'active', all_days,
          (select array_agg(lpad(h::text, 2, '0') || ':00' order by h) from generate_series(0, 23) h)) returning id into v;
  perform set_config('test.SR', v::text, false);

  -- The next Monday, Tuesday and Wednesday that are not today.
  foreach n in array array['mon', 'tue', 'wed'] loop
    perform set_config('test.' || upper(n), (
      select d::date::text from generate_series(current_date + 1, current_date + 7, interval '1 day') d
       where lower(to_char(d, 'Dy')) = n limit 1), false);
  end loop;

  insert into public.user_blocks (blocker_id, blocked_id, kind)
  values (pg_temp.id('OW'), pg_temp.id('BL'), 'block'), (pg_temp.id('BM'), pg_temp.id('OW'), 'block');
end $$;

-- ── REQUEST: born pending, by the person it is for ─────────────────────────────────────────
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.run(pg_temp.booking_sql('C1', 'B', 'S1', pg_temp.day('MON'), '09:00', null));
select pg_temp.check(pg_temp.status_of('C1', 'S1', pg_temp.day('MON'), '09:00') = 'pending', 'a request without a status is pending');
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'B', 'S1', pg_temp.day('MON'), '10:00', 'approved'), 'booking_forbidden');
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'B', 'S1', pg_temp.day('MON'), '10:00', 'completed'), 'booking_forbidden');
select pg_temp.expect_error(pg_temp.booking_sql('C2', 'B', 'S1', pg_temp.day('MON'), '10:00'), 'booking_forbidden');

-- ── REQUEST: only for something bookable ───────────────────────────────────────────────────
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'BO', 'S1', pg_temp.day('MON'), '10:00'), 'booking_unavailable');
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'B', 'SP', pg_temp.day('MON'), '10:00'), 'booking_unavailable');
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'BI', 'SI', pg_temp.day('MON'), '10:00'), 'booking_unavailable');
-- S1 is offered on Mondays and Wednesdays, at 09:00, 10:00 and 11:00.
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'B', 'S1', pg_temp.day('TUE'), '09:00'), 'booking_invalid_slot');
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'B', 'S1', pg_temp.day('MON'), '12:00'), 'booking_invalid_slot');
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'B', 'S1', pg_temp.day('MON') - 14, '09:00'), 'booking_invalid_slot');
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'B', 'S1', pg_temp.day('MON') + 371, '09:00'), 'booking_invalid_slot');
-- The Hub's short day keys are understood, and a service without listed hours takes whole hours.
select pg_temp.run(pg_temp.booking_sql('C1', 'B', 'S2', pg_temp.day('TUE'), '14:00'));
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'B', 'S2', pg_temp.day('TUE'), '14:30'), 'booking_invalid_slot');
-- Seconds cannot be used to step around the one-per-slot rule.
select pg_temp.run(pg_temp.booking_sql('C1', 'B', 'S1', pg_temp.day('WED'), '10:00:30'));
select pg_temp.check(pg_temp.status_of('C1', 'S1', pg_temp.day('WED'), '10:00:00') = 'pending', 'seconds are dropped from the hour');
-- A double tap is one request.
select pg_temp.expect_error(pg_temp.booking_sql('C1', 'B', 'S1', pg_temp.day('MON'), '09:00'), 'booking_already_requested');
select pg_temp.check((select count(*) from public.bookings where user_id = pg_temp.id('C1')) = 3, 'refused requests left no rows');
reset role;

-- Another customer may ask for the same hour while nobody holds it.
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.run(pg_temp.booking_sql('C2', 'B', 'S1', pg_temp.day('MON'), '09:00'));
reset role;

-- ── SILENCE: a block reads like any other "not available" ──────────────────────────────────
select pg_temp.act('BL'); set local role authenticated;
select pg_temp.expect_error(pg_temp.booking_sql('BL', 'B', 'S1', pg_temp.day('MON'), '10:00'), 'booking_unavailable');
select set_config('test.blocked_error', pg_temp.error_of(pg_temp.booking_sql('BL', 'B', 'S1', pg_temp.day('MON'), '10:00')), false);
reset role;
select pg_temp.act('BM'); set local role authenticated;
select pg_temp.expect_error(pg_temp.booking_sql('BM', 'B', 'S1', pg_temp.day('MON'), '10:00'), 'booking_unavailable');
reset role;
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.check(
  pg_temp.error_of(pg_temp.booking_sql('C1', 'B', 'SP', pg_temp.day('MON'), '10:00')) = current_setting('test.blocked_error'),
  'a blocked customer gets the same answer as for a service that is not open');

-- ── DECISION: the customer cannot decide, only withdraw ────────────────────────────────────
select pg_temp.expect_error(pg_temp.slot_sql($q$status = 'approved'$q$, 'C1', 'S1', pg_temp.day('MON'), '09:00'), 'booking_forbidden');
select pg_temp.expect_error(pg_temp.slot_sql($q$status = 'completed'$q$, 'C1', 'S1', pg_temp.day('MON'), '09:00'), 'booking_forbidden');
select pg_temp.expect_error(pg_temp.slot_sql($q$booking_time = '11:00'$q$, 'C1', 'S1', pg_temp.day('MON'), '09:00'), 'booking_forbidden');
select pg_temp.expect_error(pg_temp.slot_sql('booking_date = booking_date + 7', 'C1', 'S1', pg_temp.day('MON'), '09:00'), 'booking_forbidden');
select pg_temp.expect_error(pg_temp.slot_sql(format('service_id = %L', pg_temp.id('S2')), 'C1', 'S1', pg_temp.day('MON'), '09:00'), 'booking_forbidden');
select pg_temp.expect_error(pg_temp.slot_sql(format('user_id = %L', pg_temp.id('C2')), 'C1', 'S1', pg_temp.day('MON'), '09:00'), 'booking_forbidden');
select pg_temp.run(pg_temp.slot_sql($q$status = 'cancelled'$q$, 'C1', 'S2', pg_temp.day('TUE'), '14:00'));
select pg_temp.check(pg_temp.status_of('C1', 'S2', pg_temp.day('TUE'), '14:00') = 'cancelled', 'the customer may withdraw');
reset role;

-- ── DECISION and ONE SLOT: the business confirms one booking per hour ──────────────────────
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.run(pg_temp.slot_sql($q$status = 'approved'$q$, 'C1', 'S1', pg_temp.day('MON'), '09:00'));
select pg_temp.check(pg_temp.status_of('C1', 'S1', pg_temp.day('MON'), '09:00') = 'approved', 'the business confirms a request');
select pg_temp.expect_error(pg_temp.slot_sql($q$status = 'approved'$q$, 'C2', 'S1', pg_temp.day('MON'), '09:00'), 'booking_slot_taken');
select pg_temp.expect_error(pg_temp.slot_sql($q$status = 'completed'$q$, 'C2', 'S1', pg_temp.day('MON'), '09:00'), 'booking_slot_taken');
select pg_temp.expect_error(pg_temp.slot_sql($q$status = 'pending'$q$, 'C1', 'S1', pg_temp.day('MON'), '09:00'), 'booking_forbidden');
select pg_temp.expect_error(pg_temp.slot_sql('booking_date = booking_date + 7', 'C1', 'S1', pg_temp.day('MON'), '09:00'), 'booking_forbidden');
select pg_temp.expect_error(pg_temp.slot_sql('service_id = null', 'C1', 'S1', pg_temp.day('MON'), '09:00'), 'booking_forbidden');
reset role;

-- The same rule with the guard out of the way (no JWT): the index and the constraint hold.
select pg_temp.act_none();
select pg_temp.expect_error(pg_temp.slot_sql($q$status = 'approved'$q$, 'C2', 'S1', pg_temp.day('MON'), '09:00'), 'bookings_one_confirmed_per_slot');
select pg_temp.expect_error(pg_temp.slot_sql($q$status = 'maybe'$q$, 'C2', 'S1', pg_temp.day('MON'), '09:00'), 'bookings_status_known');
select pg_temp.expect_error(pg_temp.booking_sql('C2', 'B', 'S1', pg_temp.day('MON'), '09:00'), 'bookings_one_open_request_per_customer');

-- ── VISIBILITY: which hours are taken, never by whom ───────────────────────────────────────
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.check(public.booking_taken_slots(pg_temp.id('S1'), pg_temp.day('MON')) = array['09:00'], 'a confirmed hour is reported to anyone signed in');
select pg_temp.check(public.booking_taken_slots(pg_temp.id('S1'), pg_temp.day('WED')) = '{}'::text[], 'a pending request is not reported');
select pg_temp.check((select count(*) from public.bookings) = 0, 'a stranger still reads no booking');
select pg_temp.expect_error(pg_temp.booking_sql('ST', 'B', 'S1', pg_temp.day('MON'), '09:00'), 'booking_slot_taken');
reset role;
set local role anon;
select pg_temp.expect_error(format('select public.booking_taken_slots(%L, %L)', pg_temp.id('S1'), pg_temp.day('MON')), 'permission denied');
reset role;

-- A completed appointment keeps its hour; a declined one gives it back.
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.run(pg_temp.slot_sql($q$status = 'completed'$q$, 'C1', 'S1', pg_temp.day('MON'), '09:00'));
select pg_temp.check(public.booking_taken_slots(pg_temp.id('S1'), pg_temp.day('MON')) = array['09:00'], 'a completed appointment keeps its hour');
select pg_temp.expect_error(pg_temp.slot_sql($q$status = 'approved'$q$, 'C2', 'S1', pg_temp.day('MON'), '09:00'), 'booking_slot_taken');
select pg_temp.run(pg_temp.slot_sql($q$status = 'rejected'$q$, 'C1', 'S1', pg_temp.day('MON'), '09:00'));
select pg_temp.run(pg_temp.slot_sql($q$status = 'approved'$q$, 'C2', 'S1', pg_temp.day('MON'), '09:00'));
select pg_temp.check(pg_temp.status_of('C2', 'S1', pg_temp.day('MON'), '09:00') = 'approved', 'a declined booking frees the hour for another');
reset role;

-- ── Isolation: another business neither reads nor decides ──────────────────────────────────
select pg_temp.act('OT'); set local role authenticated;
with touched as (update public.bookings set status = 'rejected' where business_id = pg_temp.id('B') returning 1)
select pg_temp.check((select count(*) from touched) = 0, 'another business cannot decide these bookings');
select pg_temp.check((select count(*) from public.bookings where business_id = pg_temp.id('B')) = 0, 'another business cannot read them');
reset role;

-- ── Deleting a service keeps its bookings (the foreign key's own update passes the guard) ──
select pg_temp.act('OW'); set local role authenticated;
delete from public.services where id = pg_temp.id('S2');
reset role;
select pg_temp.check((select count(*) from public.bookings where user_id = pg_temp.id('C1') and service_id is null and status = 'cancelled') = 1,
  'deleting a service keeps its bookings, without the service');

-- ── How often: the twenty-first request in an hour is refused ──────────────────────────────
select pg_temp.act('R'); set local role authenticated;
do $$
begin
  for h in 0..19 loop
    perform pg_temp.run(pg_temp.booking_sql('R', 'B', 'SR', pg_temp.day('MON'), lpad(h::text, 2, '0') || ':00'));
  end loop;
end $$;
select pg_temp.expect_error(pg_temp.booking_sql('R', 'B', 'SR', pg_temp.day('MON'), '20:00'), 'rate_limited');
reset role;

-- ── Privileges ─────────────────────────────────────────────────────────────────────────────
select pg_temp.check(not has_table_privilege('anon', 'public.bookings', 'select, insert, update, delete'), 'anon holds nothing on bookings');
select pg_temp.check(not has_function_privilege('authenticated', 'public.bookings_guard_insert()', 'execute'), 'the insert guard is not callable');
select pg_temp.check(not has_function_privilege('authenticated', 'public.bookings_guard_update()', 'execute'), 'the update guard is not callable');
select pg_temp.check(not has_function_privilege('authenticated', 'public.booking_refuse(integer, text, text)', 'execute'), 'the refusal helper is not callable');
select pg_temp.check(has_function_privilege('authenticated', 'public.booking_taken_slots(uuid, date)', 'execute'), 'signed-in users can ask which hours are taken');
select pg_temp.check(not has_function_privilege('anon', 'public.booking_taken_slots(uuid, date)', 'execute'), 'anon cannot');

do $$ begin raise notice 'ALL BOOKINGS INTEGRITY TESTS PASSED'; end $$;
rollback;
