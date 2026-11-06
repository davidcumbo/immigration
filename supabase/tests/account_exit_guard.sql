-- A specialist with a confirmed service still to be performed cannot delete or deactivate the account (the owner's rule, 2026-11-06;
-- supabase/migrations/20261106090000_account_exit_guard.sql). A confirmed service is a booking in status 'approved' whose end is still
-- ahead, on the business the person owns; the hold lasts until the LAST of them ends. Seven questions:
--   1. HOLD     what holds an account and what does not (pending, cancelled, rejected, completed, already over, a customer's own bookings).
--   2. GRANTS   the internal answer is executable by no client role; the member's own is executable by the signed in only.
--   3. DELETE   the member's account_delete_self is refused with HTTP 409 'confirmed_services' (how many, until when) and NOTHING changes.
--   4. STAFF    worker_manage_user refuses 'deactivate' and 'delete' the same way; 'ban' and 'activate' are free; a member who owns no business
--               is not affected.
--   5. CUSTOMER a customer with a confirmed booking can delete the account (the rule is about the specialist).
--   6. TIME     when the last confirmed service has ended the hold is gone: the staff can deactivate, the member can delete.
--   7. NOTHING  a specialist who has nothing confirmed ahead deletes at once.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_relocation_db_tests.sh), on the production functions.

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
create function pg_temp.j(p_key text) returns jsonb language sql as $$ select current_setting('test.' || p_key)::jsonb $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
-- The SQLSTATE a statement raised, or null when it succeeded.
create function pg_temp.state_of(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return null;
exception when others then
  return sqlstate;
end $$;
-- A booking of the business that p_owner owns, for p_customer, in p_status, starting p_start from now and lasting an hour.
create function pg_temp.book(p_name text, p_owner text, p_customer text, p_status text, p_start interval) returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.bookings (user_id, business_id, status, starts_at, ends_at)
  select pg_temp.id(p_customer), bp.id, p_status, now() + p_start, now() + p_start + interval '60 minutes'
    from public.business_profiles bp where bp.owner_id = pg_temp.id(p_owner)
  returning id into v;
  perform set_config('test.' || p_name, v::text, false);
end $$;
-- The member deletes the account: the production function, as the signed-in member. What comes back is the function's answer, or the
-- refusal (hint, HTTP status, details) when it refuses the way the bookings feature does.
create function pg_temp.delete_as(p_user text) returns jsonb language plpgsql as $$
declare r jsonb; v_detail text;
begin
  perform pg_temp.act(p_user);
  execute 'set local role authenticated';
  begin
    r := public.account_delete_self();
    execute 'reset role';
    return r;
  exception when sqlstate 'PGRST' then
    execute 'reset role';
    get stacked diagnostics v_detail = pg_exception_detail;
    return jsonb_build_object('refused', true, 'hint', sqlerrm::jsonb ->> 'hint', 'status', (v_detail::jsonb ->> 'status')::integer,
                              'message', sqlerrm::jsonb ->> 'message', 'details', (sqlerrm::jsonb ->> 'details')::jsonb);
  end;
end $$;
-- The staff acts on a member through worker_manage_user, as the signed-in staff member.
create function pg_temp.manage(p_staff text, p_target text, p_action text) returns jsonb language plpgsql as $$
declare r jsonb; v_detail text;
begin
  perform pg_temp.act(p_staff);
  execute 'set local role authenticated';
  begin
    r := public.worker_manage_user(pg_temp.id(p_target), p_action, 'exit guard test', 1);
    execute 'reset role';
    return r;
  exception when sqlstate 'PGRST' then
    execute 'reset role';
    get stacked diagnostics v_detail = pg_exception_detail;
    return jsonb_build_object('refused', true, 'hint', sqlerrm::jsonb ->> 'hint', 'status', (v_detail::jsonb ->> 'status')::integer,
                              'message', sqlerrm::jsonb ->> 'message', 'details', (sqlerrm::jsonb ->> 'details')::jsonb);
  end;
end $$;
-- manage() and the check on what it changed are two statements: one statement reads the snapshot it started with, not what the function did.
create function pg_temp.manage_to(p_key text, p_staff text, p_target text, p_action text) returns void language plpgsql as $$
begin
  perform set_config('test.' || p_key, pg_temp.manage(p_staff, p_target, p_action)::text, false);
end $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- Members. S has two confirmed services ahead (and every kind of booking that holds nothing); S2 has only bookings that hold nothing;
-- S3 has two confirmed services for two different customers; N owns no business; C1 and C3 are customers; K is a customer who never
-- leaves; X is the staff member.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['S', 'S2', 'S3', 'N', 'C1', 'C3', 'K', 'X'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@exit.invalid');
    insert into public.profiles (id, full_name, role, created_at)
    values (v, 'Exit ' || n, case when n = 'X' then 'admin' else 'user' end, now());
  end loop;
  insert into public.business_profiles (owner_id, name)
  select pg_temp.id(o), 'Exit business of ' || o from unnest(array['S', 'S2', 'S3']) as o;
end $$;

-- S: two confirmed ahead (the last ends the hold), and five that hold nothing.
select pg_temp.book('b1', 'S', 'K', 'approved', interval '1 day');
select pg_temp.book('b2', 'S', 'K', 'approved', interval '4 days');
select pg_temp.book('b3', 'S', 'K', 'pending', interval '2 days');
select pg_temp.book('b4', 'S', 'K', 'cancelled', interval '3 days');
select pg_temp.book('b5', 'S', 'K', 'rejected', interval '3 days 2 hours');
select pg_temp.book('b6', 'S', 'K', 'completed', interval '-3 days');
select pg_temp.book('b7', 'S', 'K', 'approved', interval '-2 hours');
-- S2: nothing that holds.
select pg_temp.book('s2a', 'S2', 'K', 'pending', interval '1 day');
select pg_temp.book('s2b', 'S2', 'K', 'cancelled', interval '2 days');
select pg_temp.book('s2c', 'S2', 'K', 'completed', interval '-1 day');
select pg_temp.book('s2d', 'S2', 'K', 'approved', interval '-3 hours');
-- S3: two confirmed ahead, for two customers.
select pg_temp.book('b8', 'S3', 'C1', 'approved', interval '3 days');
select pg_temp.book('b9', 'S3', 'C3', 'approved', interval '5 days');

-- 1. HOLD ------------------------------------------------------------------------------------------------------------------------
select pg_temp.check((public.account_exit_hold(pg_temp.id('S')) ->> 'count')::integer = 2, 'S holds exactly the two confirmed services still ahead');
select pg_temp.check((public.account_exit_hold(pg_temp.id('S')) ->> 'until')::timestamptz = (select ends_at from public.bookings where id = pg_temp.id('b2')),
  'the hold lasts until the LAST confirmed service ends');
select pg_temp.check((public.account_exit_hold(pg_temp.id('S2')) ->> 'count')::integer = 0 and public.account_exit_hold(pg_temp.id('S2')) -> 'until' = 'null'::jsonb,
  'pending, cancelled, rejected, completed and already-over bookings hold nothing');
select pg_temp.check((public.account_exit_hold(pg_temp.id('N')) ->> 'count')::integer = 0, 'someone who owns no business holds nothing');
select pg_temp.check((public.account_exit_hold(pg_temp.id('C1')) ->> 'count')::integer = 0, 'a customer with a confirmed booking holds nothing: the rule is about the specialist');
select pg_temp.check((public.account_exit_hold(null::uuid) ->> 'count')::integer = 0, 'nobody holds nothing');
select pg_temp.check((public.account_exit_hold(pg_temp.id('S3')) ->> 'count')::integer = 2, 'S3 holds its two confirmed services');

-- 2. GRANTS ----------------------------------------------------------------------------------------------------------------------
select pg_temp.check(not has_function_privilege('anon', 'public.account_exit_hold(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.account_exit_hold(uuid)', 'execute')
  and not has_function_privilege('service_role', 'public.account_exit_hold(uuid)', 'execute'),
  'no client role may execute the internal hold: it answers about ANY person');
select pg_temp.check(has_function_privilege('authenticated', 'public.account_exit_hold_self()', 'execute')
  and not has_function_privilege('anon', 'public.account_exit_hold_self()', 'execute'),
  'only the signed in may ask about themself');
select pg_temp.act_none();
select pg_temp.check(pg_temp.state_of('select public.account_exit_hold_self()') = '42501', 'signed out, the member''s own answer is refused');
select pg_temp.act('S');
select pg_temp.check(public.account_exit_hold_self() = public.account_exit_hold(pg_temp.id('S')), 'S is told what the rule holds of S');
select pg_temp.act('N');
select pg_temp.check((public.account_exit_hold_self() ->> 'count')::integer = 0, 'N is told nothing is held, and never anything about anyone else');
select pg_temp.act_none();

-- 3. DELETE ----------------------------------------------------------------------------------------------------------------------
select set_config('test.d1', pg_temp.delete_as('S')::text, false);
select pg_temp.check(pg_temp.j('d1') ->> 'refused' = 'true' and pg_temp.j('d1') ->> 'hint' = 'confirmed_services' and (pg_temp.j('d1') ->> 'status')::integer = 409,
  'S cannot delete the account: HTTP 409 confirmed_services');
select pg_temp.check(pg_temp.j('d1') ->> 'message' = 'Confirmed services must finish first.', 'the refusal says why');
select pg_temp.check((pg_temp.j('d1') -> 'details' ->> 'count')::integer = 2
  and (pg_temp.j('d1') -> 'details' ->> 'until')::timestamptz = (select ends_at from public.bookings where id = pg_temp.id('b2')),
  'and says how many and until when');
select pg_temp.check(not exists (select 1 from public.account_deletions where user_id = pg_temp.id('S')), 'nothing is recorded as deleted');
select pg_temp.check((select full_name = 'Exit S' and status = 'active' and deactivated_until is null from public.profiles where id = pg_temp.id('S')), 'the profile is untouched');
select pg_temp.check((select email like 's-%@exit.invalid' and banned_until is null from auth.users where id = pg_temp.id('S')), 'the sign-in identity is untouched');
select pg_temp.check((select owner_id = pg_temp.id('S') from public.business_profiles where name = 'Exit business of S')
  and (select count(*) from public.bookings where business_id = (select id from public.business_profiles where name = 'Exit business of S')) = 7,
  'the business keeps its owner and every booking is still there');
select pg_temp.check((select count(*) from public.bookings where status = 'cancelled' and id in (pg_temp.id('b1'), pg_temp.id('b2'))) = 0, 'no confirmed service was cancelled');

-- 4. STAFF -----------------------------------------------------------------------------------------------------------------------
select set_config('test.m1', pg_temp.manage('X', 'S3', 'deactivate')::text, false);
select pg_temp.check(pg_temp.j('m1') ->> 'refused' = 'true' and pg_temp.j('m1') ->> 'hint' = 'confirmed_services' and (pg_temp.j('m1') ->> 'status')::integer = 409,
  'the staff cannot deactivate a specialist with confirmed services: HTTP 409 confirmed_services');
select pg_temp.check(pg_temp.j('m1') ->> 'message' ~ '^Este especialista tem serviços confirmados por realizar; o último termina em [0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2} UTC\. ',
  'the console is told in Portuguese, with the date the last one ends');
select pg_temp.check((pg_temp.j('m1') -> 'details' ->> 'count')::integer = 2, 'and how many');
select pg_temp.check((select status = 'active' and deactivated_until is null from public.profiles where id = pg_temp.id('S3')), 'the specialist was not deactivated');
select set_config('test.m2', pg_temp.manage('X', 'S3', 'delete')::text, false);
select pg_temp.check(pg_temp.j('m2') ->> 'refused' = 'true' and pg_temp.j('m2') ->> 'hint' = 'confirmed_services', 'nor deleted');
select pg_temp.check(exists (select 1 from public.profiles where id = pg_temp.id('S3')), 'the profile is still there');
select pg_temp.manage_to('m3', 'X', 'S3', 'ban');
select pg_temp.check(pg_temp.j('m3') ->> 'ok' = 'true' and (select status = 'banned' and is_banned from public.profiles where id = pg_temp.id('S3')),
  'banning stays possible: the staff''s emergency tool');
select pg_temp.manage_to('m4', 'X', 'S3', 'activate');
select pg_temp.check(pg_temp.j('m4') ->> 'ok' = 'true' and (select status = 'active' and not is_banned from public.profiles where id = pg_temp.id('S3')),
  'and so does activating');
select pg_temp.manage_to('m5', 'X', 'N', 'deactivate');
select pg_temp.check(pg_temp.j('m5') ->> 'ok' = 'true' and (select status = 'deactivated' from public.profiles where id = pg_temp.id('N')),
  'a member who owns no business is deactivated as before');
select pg_temp.manage_to('m6', 'X', 'N', 'activate');
select pg_temp.check(pg_temp.j('m6') ->> 'ok' = 'true' and (select status = 'active' from public.profiles where id = pg_temp.id('N')), 'and activated again');
select pg_temp.manage_to('m7', 'X', 'S2', 'deactivate');
select pg_temp.check(pg_temp.j('m7') ->> 'ok' = 'true' and (select status = 'deactivated' from public.profiles where id = pg_temp.id('S2')),
  'a specialist whose bookings hold nothing is deactivated as before');
select pg_temp.manage_to('m8', 'X', 'S2', 'activate');
select pg_temp.check(pg_temp.j('m8') ->> 'ok' = 'true' and (select status = 'active' from public.profiles where id = pg_temp.id('S2')), 'and activated again');

-- 5. CUSTOMER --------------------------------------------------------------------------------------------------------------------
select set_config('test.d2', pg_temp.delete_as('C1')::text, false);
select pg_temp.check(pg_temp.j('d2') ->> 'ok' = 'true' and exists (select 1 from public.account_deletions where user_id = pg_temp.id('C1')),
  'a customer with a confirmed booking can delete the account');
select pg_temp.check((public.account_exit_hold(pg_temp.id('S3')) ->> 'count')::integer = 1, 'the hold follows the data: S3 now has one confirmed service left');

-- 6. TIME ------------------------------------------------------------------------------------------------------------------------
-- S3's last confirmed service ends: the staff can deactivate. (b9 is the last one left.)
update public.bookings set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 second' where id = pg_temp.id('b9');
select pg_temp.check((public.account_exit_hold(pg_temp.id('S3')) ->> 'count')::integer = 0 and public.account_exit_hold(pg_temp.id('S3')) -> 'until' = 'null'::jsonb,
  'when the last confirmed service has ended the hold is gone');
select pg_temp.manage_to('m9', 'X', 'S3', 'deactivate');
select pg_temp.check(pg_temp.j('m9') ->> 'ok' = 'true' and (select status = 'deactivated' from public.profiles where id = pg_temp.id('S3')),
  'and the staff can deactivate');
-- S's two confirmed services end.
update public.bookings set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 second' where id in (pg_temp.id('b1'), pg_temp.id('b2'));
select pg_temp.check((public.account_exit_hold(pg_temp.id('S')) ->> 'count')::integer = 0, 'S holds nothing once b1 and b2 have ended');
select set_config('test.d3', pg_temp.delete_as('S')::text, false);
select pg_temp.check(pg_temp.j('d3') ->> 'ok' = 'true' and pg_temp.j('d3') ->> 'refused' is null, 'and S can delete the account');
select pg_temp.check(exists (select 1 from public.account_deletions where user_id = pg_temp.id('S'))
  and (select lower(full_name) = 'conta eliminada' and status = 'deactivated' from public.profiles where id = pg_temp.id('S'))
  and (select email like 'deleted-%@deleted.invalid' from auth.users where id = pg_temp.id('S')),
  'the account is gone: recorded, anonymised, the identity tombstoned');
select pg_temp.check(pg_temp.delete_as('S') ->> 'already' = 'true', 'a second call answers at once');

-- 7. NOTHING ---------------------------------------------------------------------------------------------------------------------
select set_config('test.d4', pg_temp.delete_as('S2')::text, false);
select pg_temp.check(pg_temp.j('d4') ->> 'ok' = 'true' and exists (select 1 from public.account_deletions where user_id = pg_temp.id('S2')),
  'a specialist with nothing confirmed ahead deletes at once');

-- The bystanders were never touched.
select pg_temp.check((select full_name = 'Exit N' and status = 'active' from public.profiles where id = pg_temp.id('N'))
  and (select full_name = 'Exit K' and status = 'active' from public.profiles where id = pg_temp.id('K'))
  and (select full_name = 'Exit C3' and status = 'active' from public.profiles where id = pg_temp.id('C3')),
  'N, K and C3 are untouched');

select 'ALL ACCOUNT EXIT GUARD TESTS PASSED';
rollback;
