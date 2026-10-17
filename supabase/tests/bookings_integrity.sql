-- Bookings integrity — the rules of the scheduling release (20261015160000_services_scheduling_v2.sql),
-- as executable checks on the bookings table. Runs in BEGIN ... ROLLBACK on a DISPOSABLE database
-- (supabase/tests/run_platform_db_tests.sh). The full model is in scheduling_v2.sql; this suite holds
-- the integrity rules that must survive any change to the functions around them.
--
--   WRITES     nobody writes a booking directly: every change goes through an RPC (grants)
--   REQUEST    a request is born pending, through booking_create, for something bookable
--   ONE SLOT   a pending or approved booking holds its slot for its business (exclusion constraint)
--   DECISION   only the business's owner decides; anyone else learns nothing (the same 404)
--   SILENCE    a block reads exactly like any other "not available"
--   PRIVACY    a customer's note is read by the two parties, never through the table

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
create function pg_temp.d(p_name text) returns date language sql as $$ select current_setting('test.' || p_name)::date $$;
create function pg_temp.at_local(p_day date, p_hhmm text) returns timestamptz language sql as $$
  select (p_day + p_hhmm::time) at time zone 'Europe/Lisbon'
$$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
-- The refusal a statement raised: its hint and HTTP status, or null when it succeeded.
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
declare v_detail text; begin
  execute p_sql;
  return null;
exception when sqlstate 'PGRST' then
  get stacked diagnostics v_detail = pg_exception_detail;
  return (sqlerrm::jsonb ->> 'hint') || ' ' || (v_detail::jsonb ->> 'status');
end $$;
create function pg_temp.expect_hint(p_sql text, p_hint text, p_status text) returns void language plpgsql as $$
declare r text; begin
  r := pg_temp.refusal(p_sql);
  if r is distinct from p_hint || ' ' || p_status then
    raise exception 'WRONG REFUSAL "%" wanted "% %" for: %', r, p_hint, p_status, p_sql;
  end if;
end $$;
create function pg_temp.state_of(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return null; exception when others then return sqlstate; end $$;
create function pg_temp.expect_state(p_sql text, p_state text) returns void language plpgsql as $$
declare v text; begin
  v := pg_temp.state_of(p_sql);
  if v is distinct from p_state then raise exception 'STATE % wanted % for: %', v, p_state, p_sql; end if;
end $$;
create function pg_temp.book(p_service text, p_day date, p_hhmm text) returns jsonb language sql as $$
  select public.booking_create(pg_temp.id(p_service), pg_temp.at_local(p_day, p_hhmm), 'standard', null, null)
$$;
create function pg_temp.status_of(p_booking text) returns text language sql as $$
  select status from public.bookings where id = pg_temp.id(p_booking)
$$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- OW owns B (Europe/Lisbon, 09:00–18:00 every day) and its service SA (manual confirmation).
-- C1 and C2 are customers, BL is blocked by OW, OT owns another business, ST is a stranger.
do $$
declare
  n text;
  v uuid;
  d date := (now() at time zone 'Europe/Lisbon')::date + 3;
begin
  perform set_config('test.D', d::text, false);
  foreach n in array array['OW', 'C1', 'C2', 'BL', 'OT', 'ST'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@integrity-test.invalid');
    insert into public.profiles (id, full_name, email) values (v, 'Pessoa ' || n, lower(n) || '@integrity-test.invalid');
  end loop;
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('OW'), 'Integridade', 'Integridade', 'active', 'Europe/Lisbon') returning id into v;
  perform set_config('test.B', v::text, false);
  insert into public.availability_rules (business_id, weekday, start_minute, end_minute) select v, x, 540, 1080 from generate_series(1, 7) x;
  insert into public.services (business_id, title, status, session_minutes) values (v, 'Sessão íntegra', 'active', 60) returning id into v;
  perform set_config('test.SA', v::text, false);
  insert into public.business_profiles (owner_id, name, business_name, status, timezone)
  values (pg_temp.id('OT'), 'Outro', 'Outro', 'active', 'Europe/Lisbon') returning id into v;
  insert into public.user_blocks (blocker_id, blocked_id, kind) values (pg_temp.id('OW'), pg_temp.id('BL'), 'block');
  -- An identifier that exists nowhere: the answer for an unknown service.
  perform set_config('test.NOSUCH', gen_random_uuid()::text, false);
end $$;

-- ── WRITES: a client never writes a booking directly ────────────────────────────────────────
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.expect_state(format($q$insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes)
  values (%L, %L, %L, 'approved', now() + interval '2 days', now() + interval '2 days 1 hour', now() + interval '2 days 1 hour', 'Europe/Lisbon', 60)$q$,
  pg_temp.id('C1'), pg_temp.id('B'), pg_temp.id('SA')), '42501');
select pg_temp.expect_state(format($q$update public.bookings set status = 'approved' where business_id = %L$q$, pg_temp.id('B')), '42501');
select pg_temp.expect_state('delete from public.bookings', '42501');
reset role;
select pg_temp.act_none();

-- ── REQUEST: born pending, through the RPC, for something bookable ─────────────────────────
select pg_temp.act('C1'); set local role authenticated;
select set_config('test.b1', (pg_temp.book('SA', pg_temp.d('D'), '10:00'))->>'id', false);
select pg_temp.check(pg_temp.status_of('b1') = 'pending', 'a request made through the RPC is pending');
-- The same request again is the same booking (idempotent replay, A24), not a second one.
select pg_temp.check((pg_temp.book('SA', pg_temp.d('D'), '10:00'))->>'id' = current_setting('test.b1'), 'a repeated request returns the same booking');
reset role;
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.d('D'), '10:30')$q$, 'booking_slot_taken', '409');
reset role;

-- ── ONE SLOT: the exclusion constraint is the last guard, even with the guards out of the way ──
select pg_temp.act_none();
select pg_temp.expect_state(format($q$insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes)
  values (%L, %L, %L, 'pending', %L, %L, %L, 'Europe/Lisbon', 60)$q$,
  pg_temp.id('C2'), pg_temp.id('B'), pg_temp.id('SA'), pg_temp.at_local(pg_temp.d('D'), '10:30'), pg_temp.at_local(pg_temp.d('D'), '11:30'),
  pg_temp.at_local(pg_temp.d('D'), '11:30')), '23P01');
-- A declined request holds nothing: the same slot is free for the next customer.
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((public.booking_decide(pg_temp.id('b1'), 'reject', 'Sem vaga'))->>'status' = 'rejected', 'the owner declines the request');
reset role;
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.check((pg_temp.book('SA', pg_temp.d('D'), '10:00'))->>'status' = 'pending', 'a declined slot is free again');
reset role;

-- ── DECISION: only the owner decides; a stranger, another owner or the customer sees a 404 ──
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.expect_hint($q$select public.booking_decide(pg_temp.id('b1'), 'approve', null)$q$, 'booking_unavailable', '404');
reset role;
select pg_temp.act('OT'); set local role authenticated;
select pg_temp.expect_hint($q$select public.booking_decide(pg_temp.id('b1'), 'approve', null)$q$, 'booking_unavailable', '404');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.expect_hint($q$select public.booking_decide(gen_random_uuid(), 'approve', null)$q$, 'booking_unavailable', '404');
reset role;

-- ── SILENCE: a block reads exactly like any other "not available" ──────────────────────────
select pg_temp.act('BL'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.d('D'), '12:00')$q$, 'booking_unavailable', '404');
reset role;
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.book('NOSUCH', pg_temp.d('D'), '12:00')$q$, 'booking_unavailable', '404');
reset role;

-- ── PRIVACY: a note reaches the two parties through the RPC, never through the table ───────
select pg_temp.act_none();
insert into public.booking_notes (booking_id, customer_note) values (pg_temp.id('b1'), 'Preciso de ajuda com o visto');
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.expect_state('select customer_note from public.booking_notes', '42501');
select pg_temp.check((select (public.booking_list('customer', 'past', 30, null, null))->'items'->0->>'customer_note') = 'Preciso de ajuda com o visto',
  'the customer reads the note through booking_list');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.check(jsonb_array_length((public.booking_list('customer', 'upcoming', 30, null, null))->'items') = 0,
  'a stranger reads no booking at all');
reset role;

-- ── TRANSITIONS: a decided booking does not go back to pending ──────────────────────────────
select pg_temp.act_none();
select pg_temp.check(pg_temp.state_of($q$update public.bookings set status = 'pending' where id = pg_temp.id('b1')$q$) is not null,
  'a rejected booking cannot go back to pending (the transition trigger refuses it)');

-- ── RATE: the insert limit is on the table (20 an hour per customer, §1.0.4) ────────────────
select pg_temp.check(exists (select 1 from pg_trigger where tgname = 'rate_limit_booking_insert' and tgrelid = 'public.bookings'::regclass),
  'the booking insert rate limit is attached');

do $$ begin raise notice 'ALL BOOKINGS INTEGRITY TESTS PASSED'; end $$;
rollback;
