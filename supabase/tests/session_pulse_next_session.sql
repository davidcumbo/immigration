-- The session pulse's next session — 20261022150000_session_pulse_next_session.sql, as executable checks.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh).
--
--   WHICH      the soonest approved booking that has not ended and starts within a day; a session in
--              progress before one still to come; pending, cancelled, ended and far bookings never
--   WHO        the client sees the specialist (the business's owner) as the other party, the specialist
--              sees the client; a stranger and a caller without an account see nothing
--   PULSE      session_pulse() keeps its three flags and adds next_session beside them
--   GRANTS     anon executes neither function; both stay STABLE SECURITY INVOKER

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
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
-- A booking written as the server (no JWT): the business, the client, its state and its times.
create function pg_temp.mk(p_key text, p_business text, p_user text, p_status text, p_starts timestamptz,
                           p_minutes integer default 60, p_mode text default 'video')
returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, mode, decided_at, cancelled_by)
  values (pg_temp.id(p_user), pg_temp.id(p_business), pg_temp.id('SV_' || p_business), p_status, p_starts, p_starts + make_interval(mins => p_minutes),
          p_starts + make_interval(mins => p_minutes), 'Europe/Lisbon', p_minutes, p_mode,
          case when p_status in ('approved', 'rejected', 'completed', 'cancelled') then now() - interval '3 days' else null end,
          case when p_status = 'cancelled' then 'system' else null end)
  returning id into v;
  perform set_config('test.' || p_key, v::text, false);
end $$;
-- What the caller reads, as the caller: their own row-level security, as the pulse runs.
create function pg_temp.next_as(p_user text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act(p_user);
  set local role authenticated;
  v := public.session_next_session();
  reset role;
  perform pg_temp.act_none();
  return v;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- OW owns BN; OW2 owns BN2. C1 and C2 are clients; OX is a stranger to every booking.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['OW', 'OW2', 'C1', 'C2', 'OX'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@pulse-test.invalid');
  end loop;
  insert into public.profiles (id, full_name, email, preferred_language, language) values
    (pg_temp.id('OW'), 'Dona do Negócio', 'ow@pulse-test.invalid', 'pt', 'pt'),
    (pg_temp.id('OW2'), 'Dono Dois', 'ow2@pulse-test.invalid', 'pt', 'pt'),
    (pg_temp.id('C1'), 'Cliente Um', 'c1@pulse-test.invalid', 'pt', 'pt'),
    (pg_temp.id('C2'), 'Cliente Dois', 'c2@pulse-test.invalid', 'pt', 'pt'),
    (pg_temp.id('OX'), 'Outra Pessoa', 'ox@pulse-test.invalid', 'pt', 'pt');
  foreach n in array array['BN', 'BN2'] loop
    insert into public.business_profiles (owner_id, name, business_name, status, timezone)
    values (pg_temp.id(case n when 'BN' then 'OW' else 'OW2' end), 'Negócio ' || n, 'Negócio ' || n, 'active', 'Europe/Lisbon') returning id into v;
    perform set_config('test.' || n, v::text, false);
    insert into public.availability_rules (business_id, weekday, start_minute, end_minute) select v, d, 0, 1440 from generate_series(1, 7) d;
    insert into public.services (business_id, title, status, session_minutes) values (v, 'Agendamento na VFS', 'active', 60) returning id into v;
    perform set_config('test.SV_' || n, v::text, false);
  end loop;
end $$;

-- C1 at BN: the approved video session in 30 min (the next one), an approved chat session in 3 h
-- (after it), a pending one, one two days away, one that ended, and one cancelled before all of them.
select pg_temp.mk('B_NEXT', 'BN', 'C1', 'approved', now() + interval '30 minutes', 60, 'video');
select pg_temp.mk('B_LATER', 'BN', 'C1', 'approved', now() + interval '3 hours', 60, 'standard');
select pg_temp.mk('B_PENDING', 'BN', 'C1', 'pending', now() + interval '5 hours', 60, 'video');
select pg_temp.mk('B_FAR', 'BN', 'C1', 'approved', now() + interval '2 days', 60, 'video');
select pg_temp.mk('B_ENDED', 'BN', 'C1', 'approved', now() - interval '3 hours', 60, 'video');
select pg_temp.mk('B_CANCELLED', 'BN', 'C1', 'cancelled', now() + interval '10 minutes', 15, 'video');
-- C2 at BN2: a session in progress (started 10 min ago, ends in 50) and one in an hour and a half.
select pg_temp.mk('B_RUNNING', 'BN2', 'C2', 'approved', now() - interval '10 minutes', 60, 'standard');
select pg_temp.mk('B_AFTER', 'BN2', 'C2', 'approved', now() + interval '90 minutes', 60, 'video');

-- ── WHICH, as the client ──────────────────────────────────────────────────────────────────────
select pg_temp.check((pg_temp.next_as('C1') ->> 'booking_id')::uuid = pg_temp.id('B_NEXT'),
  'the client''s next session is the soonest approved one that has not ended: ' || coalesce(pg_temp.next_as('C1')::text, 'null'));
select pg_temp.check((select n ->> 'role' = 'client' and (n ->> 'counterpart_id')::uuid = pg_temp.id('OW')
                             and (n ->> 'business_id')::uuid = pg_temp.id('BN') and n ->> 'mode' = 'video'
                             and n ->> 'counterpart_name' = 'Negócio BN' and n ->> 'service_title' = 'Agendamento na VFS'
                             and (n ->> 'starts_at')::timestamptz < (n ->> 'ends_at')::timestamptz
                        from pg_temp.next_as('C1') n),
  'as the client: the role, the specialist as the other party by the business''s name, the mode and the service');
-- ── WHO, as the specialist ────────────────────────────────────────────────────────────────────
select pg_temp.check((select (n ->> 'booking_id')::uuid = pg_temp.id('B_NEXT') and n ->> 'role' = 'mentor'
                             and (n ->> 'counterpart_id')::uuid = pg_temp.id('C1') and n ->> 'counterpart_name' = 'Cliente Um'
                        from pg_temp.next_as('OW') n),
  'as the specialist: the same session, the client as the other party by their name');
-- A session in progress comes before one still to come.
select pg_temp.check((pg_temp.next_as('C2') ->> 'booking_id')::uuid = pg_temp.id('B_RUNNING'), 'a session in progress is the next one');
select pg_temp.check((select (n ->> 'booking_id')::uuid = pg_temp.id('B_RUNNING') and n ->> 'mode' = 'standard' and n ->> 'role' = 'mentor'
                        from pg_temp.next_as('OW2') n), 'and the specialist of that session sees it too');
-- Nobody else sees anything, and nothing without an account.
select pg_temp.check(pg_temp.next_as('OX') is null, 'a stranger to every booking has no next session');
select pg_temp.check(public.session_next_session() is null, 'no account in the token: no next session');
-- When the next one is cancelled, the one after it takes its place; past a day, nothing.
update public.bookings set status = 'cancelled', cancelled_by = 'system' where id = pg_temp.id('B_NEXT');
select pg_temp.check((pg_temp.next_as('C1') ->> 'booking_id')::uuid = pg_temp.id('B_LATER'), 'cancelled, the next session is the one after it');
update public.bookings set status = 'cancelled', cancelled_by = 'system' where id = pg_temp.id('B_LATER');
select pg_temp.check(pg_temp.next_as('C1') is null, 'pending, two days away and ended sessions never count: nothing left');

-- ── PULSE ─────────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('C2');
set local role authenticated;
select pg_temp.check((select array(select jsonb_object_keys(p) order by 1) = array['next_session', 'pending_compliance', 'unread_messages', 'unread_notifications']
                             and p ->> 'unread_messages' = 'false' and p ->> 'pending_compliance' = 'false'
                             and (p -> 'next_session' ->> 'booking_id')::uuid = pg_temp.id('B_RUNNING')
                        from public.session_pulse() p),
  'session_pulse keeps its three flags and carries the next session beside them');
reset role;
select pg_temp.act('OX');
set local role authenticated;
select pg_temp.check((select p -> 'next_session' = 'null'::jsonb from public.session_pulse() p), 'with no session, next_session is null');
reset role;
select pg_temp.act_none();

-- ── GRANTS ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check(not has_function_privilege('anon', 'public.session_next_session()', 'execute')
                     and not has_function_privilege('anon', 'public.session_pulse()', 'execute'), 'anon executes neither function');
select pg_temp.check(has_function_privilege('authenticated', 'public.session_next_session()', 'execute'), 'authenticated may ask for its own');
select pg_temp.check((select bool_and(not p.prosecdef and p.provolatile = 's') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.proname in ('session_next_session', 'session_pulse')),
  'both stay STABLE SECURITY INVOKER: the caller''s own row-level security decides');

do $$ begin raise notice 'ALL SESSION PULSE NEXT SESSION TESTS PASSED'; end $$;
rollback;
