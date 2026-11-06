-- Modo PANFILO.ai, phase 3 — the rules of 20261030101000_panfilo_accept.sql as executable checks.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh),
-- after both Panfilo migrations were applied twice (the runner then proves the drift refusal).
--
--   REWRITES   the rollback holds the two replaced definitions, closed; booking_items answers 'panfilo'
--              (null for an ordinary booking); hub_overview counts the requests waiting and titles a
--              booking from its request
--   TERMS      not the caller's (404), replaced, expired or closed (409), a time not proposed or too
--              soon (422), a block (404), video while closed (422); the slot's freedom
--   ACCEPT     the parity with booking_create (the caps and their details, the gates, the unavailable
--              page); approved at once or pending; the terms from the QUOTE, service_id null, the
--              customer's zone kept only when supported; the replay; the others not chosen and told;
--              the usual booking notices without the request's text; the member's name only from
--              then on; a second acceptance on the booked request is refused; the booking cancels
--   ADJUST     one round, the same targets again answer the state; a free proposal takes no target
--              price; the deadline moves; keep; the new proposal is version 2; a stranger gets 404
--   RETENTION  a booked request keeps its text until 90 days after the session, then loses it; erasure
--              redacts a booked request
--   DELETION   a member with a booked request and a trail can be deleted; the trail stays

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

-- ── helpers (the negotiation suite's) ──────────────────────────────────────────────────────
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
create function pg_temp.refusal(p_sql text) returns jsonb language plpgsql as $$
declare v_detail text; begin
  execute p_sql;
  return null;
exception when sqlstate 'PGRST' then
  get stacked diagnostics v_detail = pg_exception_detail;
  return jsonb_build_object('body', sqlerrm::jsonb, 'detail', v_detail::jsonb);
end $$;
create function pg_temp.expect_hint(p_sql text, p_hint text, p_status text default null, p_details text default null) returns void language plpgsql as $$
declare r jsonb; begin
  r := pg_temp.refusal(p_sql);
  if r is null then raise exception 'EXPECTED REFUSAL % for: %', p_hint, p_sql; end if;
  if r->'body'->>'hint' is distinct from p_hint then
    raise exception 'WRONG HINT "%" wanted "%" for: %', r->'body'->>'hint', p_hint, p_sql;
  end if;
  if p_status is not null and (r->'body'->>'code' is distinct from p_status or r->'detail'->>'status' is distinct from p_status) then
    raise exception 'WRONG HTTP STATUS (body %, detail %) wanted % for: %', r->'body'->>'code', r->'detail'->>'status', p_status, p_sql;
  end if;
  if p_details is not null and r->'body'->>'details' is distinct from p_details then
    raise exception 'WRONG DETAILS "%" wanted "%" for: %', r->'body'->>'details', p_details, p_sql;
  end if;
end $$;
create function pg_temp.state_of(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return null; exception when others then return sqlstate; end $$;
create function pg_temp.expect_state(p_sql text, p_state text) returns void language plpgsql as $$
declare v text; begin
  v := pg_temp.state_of(p_sql);
  if v is null then raise exception 'EXPECTED STATE % for: %', p_state, p_sql; end if;
  if v <> p_state then raise exception 'WRONG STATE % wanted % for: %', v, p_state, p_sql; end if;
end $$;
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
create function pg_temp.has_keys(p jsonb, p_keys text[]) returns boolean language sql immutable as $$
  select jsonb_typeof(p) = 'object' and not exists (select 1 from unnest(p_keys) k where not (p ? k))
$$;
create function pg_temp.age(p_sql text) returns void language plpgsql as $$
begin
  perform set_config('session_replication_role', 'replica', true);
  execute p_sql;
  perform set_config('session_replication_role', 'origin', true);
end $$;
create function pg_temp.slot(p_days integer, p_hhmm text) returns timestamptz language sql stable as $$
  select ((now() at time zone 'Europe/Lisbon')::date + p_days + p_hhmm::time) at time zone 'Europe/Lisbon'
$$;
create function pg_temp.key(p_seed text) returns text language sql immutable as $$ select md5(p_seed) || md5(p_seed || ':2') $$;
create function pg_temp.payload(p_ids uuid[], p_over jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object(
    'specialist_ids', to_jsonb(p_ids),
    'title', 'Visto de trabalho em Portugal',
    'brief', 'Tenho uma proposta de emprego em Lisboa e preciso de perceber que visto pedir e que documentos juntar.',
    'case_type', 'no_listed_service', 'help_kind', 'lawyer', 'country_code', 'PT', 'language', 'pt',
    'mode_wanted', 'any', 'time_window', 'flexible', 'sensitive', false, 'reasons', '{}'::jsonb,
    'client_key', pg_temp.key(p_ids::text || coalesce(p_over::text, '')), 'card_version', 'quote_request@1') || p_over
$$;
create function pg_temp.create_req(p jsonb) returns jsonb language sql as $$ select public.panfilo_request_create(p) $$;
create function pg_temp.req_of(p jsonb) returns uuid language sql immutable as $$ select (p -> 'requests' -> 0 ->> 'id')::uuid $$;
create function pg_temp.recipient(p_req uuid, p_page text) returns uuid language sql stable security definer as $$
  select r.id from public.panfilo_request_recipients r where r.request_id = p_req and r.business_id = pg_temp.id(p_page)
$$;
create function pg_temp.quote_of(p_recipient uuid) returns uuid language sql stable security definer as $$
  select q.id from public.panfilo_quotes q where q.recipient_id = p_recipient order by q.version desc limit 1
$$;
create function pg_temp.recipient_status(p_recipient uuid) returns text language sql stable security definer as $$
  select r.status from public.panfilo_request_recipients r where r.id = p_recipient
$$;
create function pg_temp.request_status(p_req uuid) returns text language sql stable security definer as $$
  select r.status from public.panfilo_requests r where r.id = p_req
$$;
create function pg_temp.events(p_req uuid, p_event text default null) returns bigint language sql stable security definer as $$
  select count(*) from public.panfilo_case_events e where e.request_id = p_req and (p_event is null or e.event = p_event)
$$;
create function pg_temp.notices(p_type text, p_user text) returns bigint language sql stable security definer as $$
  select count(*) from public.notifications n where n.type = p_type and n.user_id = pg_temp.id(p_user)
$$;
create function pg_temp.terms(p_times timestamptz[], p_over jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('price', 80, 'currency', 'EUR', 'price_includes_taxes', true, 'duration_minutes', 60, 'mode', 'standard',
                            'proposed_times', to_jsonb(p_times), 'panfilo_may_book', false, 'validity_hours', 72) || p_over
$$;
create function pg_temp.quote(p_recipient uuid, p_terms jsonb) returns jsonb language sql as $$ select public.panfilo_quote_send(p_recipient, p_terms) $$;
-- The member's acceptance of a proposal, and what a refusal of it says.
create function pg_temp.accept(p_quote uuid, p_at timestamptz, p_zone text default null) returns jsonb language sql as $$
  select public.panfilo_quote_accept(p_quote, p_at, p_zone)
$$;
create function pg_temp.try_accept(p_quote uuid, p_at timestamptz, p_zone text default null) returns jsonb language sql as $$
  select pg_temp.refusal(format('select pg_temp.accept(%L::uuid, %L::timestamptz, %L)', p_quote, p_at, p_zone))
$$;
create function pg_temp.try_terms(p_quote uuid, p_at timestamptz) returns jsonb language sql as $$
  select pg_temp.refusal(format('select public.panfilo_quote_terms(%L::uuid, %L::timestamptz)', p_quote, p_at))
$$;

-- Fixture makers, run as postgres with no JWT (the trusted path).
create function pg_temp.usr(p_key text, p_name text, p_lang text default 'pt') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, full_name, preferred_language) values (v, p_name, p_lang);
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
create function pg_temp.page(p_key text, p_owner text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.business_profiles (owner_id, business_name, name, status, timezone, is_verified)
  values (pg_temp.id(p_owner), 'Pagina ' || p_key, 'Pagina ' || p_key, 'active', 'Europe/Lisbon', true)
  returning id into v;
  insert into public.availability_rules (business_id, weekday, start_minute, end_minute) select v, d, 540, 1080 from generate_series(1, 7) d;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
-- An ordinary booking, as the scheduling suite writes them.
create function pg_temp.mk_booking(p_key text, p_user text, p_biz text, p_status text, p_starts timestamptz, p_mode text default 'standard',
  p_cancelled_by text default null, p_cancelled_at timestamptz default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, mode, decided_at,
                               cancelled_by, cancel_reason, cancelled_at)
  values (pg_temp.id(p_user), pg_temp.id(p_biz), null, p_status, p_starts, p_starts + interval '60 minutes', p_starts + interval '60 minutes', 'Europe/Lisbon', 60, p_mode,
          case when p_status in ('approved', 'completed', 'cancelled') then p_starts - interval '3 days' end,
          p_cancelled_by, case when p_cancelled_by is not null then 'changed my mind' end, p_cancelled_at)
  returning id into v;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- ── fixtures (postgres, trusted path) ──────────────────────────────────────────────────────
-- Members: M1 (the main flow), M2 (the caps), M3 (video), MB (banned), MC (compliance), BL (blocked
-- by O1), MX (deleted at the end), ME (erasure). Owners O1..O4 and their pages S1..S4 (every day
-- 09:00–18:00, Lisbon, verified).
select pg_temp.act_none();
do $$
begin
  perform pg_temp.usr('M1', 'Marta Silva');
  perform pg_temp.usr('M2', 'Miguel Costa');
  perform pg_temp.usr('M3', 'Mara Lopes');
  perform pg_temp.usr('MB', 'Beatriz Banida');
  perform pg_temp.usr('MC', 'Carla Conforme');
  perform pg_temp.usr('BL', 'Bruno Bloqueado');
  perform pg_temp.usr('MX', 'Xavier Apagado');
  perform pg_temp.usr('ME', 'Elsa Exporta');
  perform pg_temp.usr('O1', 'Dono Um');
  perform pg_temp.usr('O2', 'Dono Dois', 'en');
  perform pg_temp.usr('O3', 'Dono Tres');
  perform pg_temp.usr('O4', 'Dono Quatro');
  perform pg_temp.page('S1', 'O1');
  perform pg_temp.page('S2', 'O2');
  perform pg_temp.page('S3', 'O3');
  perform pg_temp.page('S4', 'O4');
  insert into public.user_blocks (blocker_id, blocked_id, kind) values (pg_temp.id('O1'), pg_temp.id('BL'), 'block');
  update public.platform_settings set bool_value = true, jsonb_value = '{"audience": "all"}'::jsonb where key = 'panfilo_negotiation';
  insert into public.platform_settings (key, bool_value) values ('mentoring_video_bookings', true) on conflict (key) do update set bool_value = true;
end $$;

-- ── REWRITES ───────────────────────────────────────────────────────────────────────────────
do $$
declare g_client text[] := array['authenticated', 'postgres', 'service_role'];
begin
  perform pg_temp.fn_is('public.panfilo_quote_terms(uuid, timestamptz)', g_client, 's');
  perform pg_temp.fn_is('public.panfilo_quote_accept(uuid, timestamptz, text)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_adjustment_ask(uuid, numeric, integer, boolean)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_adjustment_keep(uuid)', g_client, 'v');
  perform pg_temp.fn_is('public.booking_items(uuid[], uuid, text)', array['postgres', 'service_role'], 's');
  perform pg_temp.check('authenticated' = any (pg_temp.grantees('public.hub_overview()'::regprocedure)), 'hub_overview is still the Hub''s');
  perform pg_temp.check((select count(*) from public.panfilo_rollback_20261030) = 2
                        and (select bool_and((definition #>> '{}') like 'CREATE OR REPLACE FUNCTION public.%') from public.panfilo_rollback_20261030)
                        and not has_table_privilege('authenticated', 'public.panfilo_rollback_20261030', 'select')
                        and not has_table_privilege('service_role', 'public.panfilo_rollback_20261030', 'select'),
    'the rollback holds the two replaced definitions, closed to every client');
  perform pg_temp.check((select relrowsecurity from pg_class where oid = 'public.panfilo_rollback_20261030'::regclass), 'the rollback table has row security on');
end $$;
select pg_temp.mk_booking('B_PLAIN', 'M1', 'S2', 'approved', pg_temp.slot(5, '10:00'));
select pg_temp.check((select i.item ? 'panfilo' and i.item -> 'panfilo' = 'null'::jsonb and i.item -> 'service' = 'null'::jsonb
                        from public.booking_items(array[pg_temp.id('B_PLAIN')], pg_temp.id('M1')) i),
  'an ordinary booking carries panfilo null');
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.check((select pg_temp.has_keys(o, array['panfilo_open', 'upcoming_appointments']) and (o ->> 'panfilo_open')::integer = 0
                        and o -> 'upcoming_appointments' -> 0 -> 'service_title' = 'null'::jsonb
                        from public.hub_overview() o), 'hub_overview counts no request yet and has no title for a booking without a service');
reset role;

-- ── TERMS and ACCEPT: the main flow ────────────────────────────────────────────────────────
-- M1 asks S1, S3 and S4 (compare); O1 proposes with manual confirmation, O3 with immediate booking
-- (free), O4 proposes and is declined by nobody but never chosen.
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.reg('R_A', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S1'), pg_temp.id('S3'), pg_temp.id('S4')]))));
reset role;
select pg_temp.act('O1'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_A'), 'S1'), pg_temp.terms(array[pg_temp.slot(2, '11:00'), pg_temp.slot(2, '14:00'), pg_temp.slot(3, '10:00')], '{"note": "Traga o contrato."}'));
reset role;
select pg_temp.act('O3'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_A'), 'S3'), pg_temp.terms(array[pg_temp.slot(2, '15:00')], '{"price": 0, "currency": null, "panfilo_may_book": true, "duration_minutes": 30}'));
reset role;
select pg_temp.act('O4'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_A'), 'S4'), pg_temp.terms(array[pg_temp.slot(2, '16:00')], '{"price": 120}'));
reset role;
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.check((select (o ->> 'panfilo_open')::integer = 0 from public.hub_overview() o), 'a page not asked counts nothing');
reset role;
select pg_temp.act('O1'); set local role authenticated;
select pg_temp.check((select (o ->> 'panfilo_open')::integer = 0 from public.hub_overview() o), 'an answered request is not waiting');
reset role;
select pg_temp.reg('Q1', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_A'), 'S1')));
select pg_temp.reg('Q3', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_A'), 'S3')));
select pg_temp.reg('Q4', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_A'), 'S4')));

-- TERMS.
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.check(pg_temp.try_terms(pg_temp.id('Q1'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'hint' = 'panfilo_quote_unavailable', 'another member: 404');
select pg_temp.check(pg_temp.try_accept(pg_temp.id('Q1'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'hint' = 'panfilo_quote_unavailable', 'another member cannot accept: 404');
select pg_temp.check(pg_temp.refusal(format('select public.panfilo_adjustment_ask(%L, 70)', pg_temp.id('Q1'))) -> 'body' ->> 'hint' = 'panfilo_quote_unavailable', 'another member cannot adjust: 404');
reset role;
select pg_temp.act('M1'); set local role authenticated;
do $$
declare t jsonb;
begin
  t := public.panfilo_quote_terms(pg_temp.id('Q1'), pg_temp.slot(2, '11:00'));
  perform pg_temp.check(pg_temp.has_keys(t, array['quote_id', 'request_id', 'request_ref', 'title', 'business_id', 'business_name', 'owner_id', 'time_zone', 'starts_at', 'ends_at',
                                                   'minutes', 'price', 'currency', 'price_includes_taxes', 'mode', 'confirmation', 'valid_until', 'version', 'slot_free'])
                        and t ->> 'confirmation' = 'manual' and (t ->> 'price')::numeric = 80 and t ->> 'currency' = 'EUR' and (t ->> 'minutes')::integer = 60
                        and (t ->> 'ends_at')::timestamptz = pg_temp.slot(2, '12:00') and (t ->> 'slot_free')::boolean and t ->> 'title' = 'Visto de trabalho em Portugal',
    'the terms of accepting Q1 at 11:00: manual confirmation, 80 EUR, an hour, the slot free');
  perform pg_temp.check((public.panfilo_quote_terms(pg_temp.id('Q3'), pg_temp.slot(2, '15:00')) ->> 'confirmation') = 'auto', 'Q3 books at once');
  perform pg_temp.check(pg_temp.try_terms(pg_temp.id('Q1'), pg_temp.slot(2, '12:00')) -> 'body' ->> 'hint' = 'panfilo_slot_invalid', 'a time the specialist did not propose: 422');
  perform pg_temp.check(pg_temp.try_terms(pg_temp.id('Q1'), null) -> 'body' ->> 'hint' = 'panfilo_slot_invalid', 'no time: 422');
  perform pg_temp.check(pg_temp.try_terms(gen_random_uuid(), pg_temp.slot(2, '11:00')) -> 'body' ->> 'hint' = 'panfilo_quote_unavailable', 'an unknown proposal: 404');
end $$;
reset role;
-- The slot is no longer free when another booking takes it; the member still reads the terms.
select pg_temp.mk_booking('B_TAKEN', 'M2', 'S1', 'approved', pg_temp.slot(2, '14:00'));
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check((public.panfilo_quote_terms(pg_temp.id('Q1'), pg_temp.slot(2, '14:00')) ->> 'slot_free')::boolean = false, 'a taken slot reads slot_free false');
select pg_temp.check(pg_temp.try_accept(pg_temp.id('Q1'), pg_temp.slot(2, '14:00')) -> 'body' ->> 'hint' = 'booking_slot_taken', 'and cannot be accepted: 409 booking_slot_taken');
-- The gates and the caps, as booking_create: compliance, a ban, three pending, ten open, three
-- withdrawn today, three video sessions today.
set local test.pending_compliance = 'true';
select pg_temp.check(pg_temp.try_accept(pg_temp.id('Q1'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'hint' = 'compliance_pending', 'compliance pending: 423');
set local test.pending_compliance = 'false';
reset role;
select pg_temp.act_none();
update public.profiles set is_banned = true where id = pg_temp.id('M1');
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check(pg_temp.try_accept(pg_temp.id('Q1'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'hint' = 'account_blocked', 'a blocked account: 403');
reset role;
select pg_temp.act_none();
update public.profiles set is_banned = false where id = pg_temp.id('M1');
select pg_temp.mk_booking('P1', 'M1', 'S1', 'pending', pg_temp.slot(4, '09:00'));
select pg_temp.mk_booking('P2', 'M1', 'S1', 'pending', pg_temp.slot(4, '10:00'));
select pg_temp.mk_booking('P3', 'M1', 'S1', 'pending', pg_temp.slot(4, '11:00'));
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check(pg_temp.try_accept(pg_temp.id('Q1'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'hint' = 'booking_limit_reached'
                 and pg_temp.try_accept(pg_temp.id('Q1'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'details' = 'pending', 'three requests waiting: 409 pending');
reset role;
select pg_temp.act_none();
update public.bookings set status = 'cancelled', cancelled_by = 'customer', cancel_reason = 'x', cancelled_at = now() where id in (pg_temp.id('P1'), pg_temp.id('P2'), pg_temp.id('P3'));
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check(pg_temp.try_accept(pg_temp.id('Q1'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'details' = 'withdrawn', 'three withdrawn today: 409 withdrawn');
reset role;
select pg_temp.act_none();
select pg_temp.age(format($q$update public.bookings set cancelled_at = now() - interval '2 days' where id in (%L, %L, %L)$q$, pg_temp.id('P1'), pg_temp.id('P2'), pg_temp.id('P3')));
do $$ declare h integer; begin for h in 1 .. 10 loop perform pg_temp.mk_booking('OP' || h, 'M1', 'S1', 'approved', pg_temp.slot(6, lpad(h::text, 2, '0') || ':00')); end loop; end $$;
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check(pg_temp.try_accept(pg_temp.id('Q1'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'details' = 'open', 'ten open with this specialist: 409 open');
reset role;
select pg_temp.act_none();
update public.bookings set status = 'cancelled', cancelled_by = 'specialist', cancel_reason = 'x', cancelled_at = now() where user_id = pg_temp.id('M1') and business_id = pg_temp.id('S1') and status = 'approved';
-- The video cap: M3 asks S2 for video, O2 proposes video, M3 already has three video sessions today.
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.reg('R_V', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S2')], '{"mode_wanted": "video"}'))));
reset role;
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_V'), 'S2'), pg_temp.terms(array[pg_temp.slot(2, '11:00')], '{"mode": "video"}'));
reset role;
select pg_temp.reg('QV', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_V'), 'S2')));
select pg_temp.mk_booking('V1', 'M3', 'S3', 'approved', pg_temp.slot(7, '09:00'), 'video');
select pg_temp.mk_booking('V2', 'M3', 'S3', 'approved', pg_temp.slot(7, '10:00'), 'video');
select pg_temp.mk_booking('V3', 'M3', 'S3', 'approved', pg_temp.slot(7, '11:00'), 'video');
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.check(pg_temp.try_accept(pg_temp.id('QV'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'details' = 'video_daily', 'three video sessions today: 409 video_daily');
reset role;
select pg_temp.act_none();
update public.platform_settings set bool_value = false where key = 'mentoring_video_bookings';
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.check(pg_temp.try_terms(pg_temp.id('QV'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'hint' = 'booking_mode_invalid', 'video closed again: 422 booking_mode_invalid');
reset role;
select pg_temp.act_none();
update public.platform_settings set bool_value = true where key = 'mentoring_video_bookings';
-- The unavailable page: a block either way, a page that stopped taking bookings.
select pg_temp.act('BL'); set local role authenticated;
select pg_temp.reg('R_BL', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S3')]))));
reset role;
select pg_temp.act('O3'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_BL'), 'S3'), pg_temp.terms(array[pg_temp.slot(2, '09:00')]));
reset role;
select pg_temp.reg('QBL', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_BL'), 'S3')));
select pg_temp.act_none();
insert into public.user_blocks (blocker_id, blocked_id, kind) values (pg_temp.id('BL'), pg_temp.id('O3'), 'block');
select pg_temp.act('BL'); set local role authenticated;
select pg_temp.check(pg_temp.try_terms(pg_temp.id('QBL'), pg_temp.slot(2, '09:00')) -> 'body' ->> 'hint' = 'booking_unavailable', 'a block after the proposal: 404 booking_unavailable');
reset role;
select pg_temp.act_none();
delete from public.user_blocks where blocker_id = pg_temp.id('BL');
update public.business_profiles set status = 'pending' where id = pg_temp.id('S3');
select pg_temp.act('BL'); set local role authenticated;
select pg_temp.check(pg_temp.try_accept(pg_temp.id('QBL'), pg_temp.slot(2, '09:00')) -> 'body' ->> 'hint' = 'booking_unavailable', 'a page no longer listed: 404 booking_unavailable');
reset role;
select pg_temp.act_none();
update public.business_profiles set status = 'active' where id = pg_temp.id('S3');
-- The whole mode is for verified specialists: a page that lost its seal after quoting cannot be
-- accepted, even before housekeeping closes what it held.
update public.business_profiles set is_verified = false where id = pg_temp.id('S3');
select pg_temp.act('BL'); set local role authenticated;
select pg_temp.check(pg_temp.try_terms(pg_temp.id('QBL'), pg_temp.slot(2, '09:00')) -> 'body' ->> 'hint' = 'booking_unavailable'
                 and pg_temp.try_accept(pg_temp.id('QBL'), pg_temp.slot(2, '09:00')) -> 'body' ->> 'hint' = 'booking_unavailable',
  'a page that lost its seal after quoting: terms and accept answer 404 booking_unavailable');
reset role;
select pg_temp.act_none();
update public.business_profiles set is_verified = true where id = pg_temp.id('S3');

-- ACCEPT: Q1 at 11:00 with a supported customer zone (manual: pending), and what follows.
select pg_temp.act('M1'); set local role authenticated;
do $$
declare b jsonb; again jsonb;
begin
  b := pg_temp.accept(pg_temp.id('Q1'), pg_temp.slot(2, '11:00'), 'Europe/Madrid');
  perform pg_temp.reg('B1', (b ->> 'id')::uuid);
  perform pg_temp.check(b ->> 'status' = 'pending' and b -> 'decided_at' = 'null'::jsonb and b -> 'service' = 'null'::jsonb
                        and (b ->> 'price')::numeric = 80 and b ->> 'currency' = 'EUR' and (b ->> 'duration_minutes')::integer = 60 and b ->> 'mode' = 'standard'
                        and (b ->> 'starts_at')::timestamptz = pg_temp.slot(2, '11:00') and (b ->> 'ends_at')::timestamptz = pg_temp.slot(2, '12:00')
                        and b ->> 'time_zone' = 'Europe/Lisbon' and b ->> 'customer_time_zone' = 'Europe/Madrid' and b ->> 'viewer_role' = 'customer'
                        and b -> 'panfilo' ->> 'quote_id' = pg_temp.id('Q1')::text and b -> 'panfilo' ->> 'title' = 'Visto de trabalho em Portugal' and b -> 'panfilo' ->> 'request_ref' ~ '^P-[A-Z0-9]{6}$',
    'a pending booking with the quote''s terms, no service, the customer''s zone, and the proposal it came from');
  again := pg_temp.accept(pg_temp.id('Q1'), pg_temp.slot(2, '11:00'), 'Europe/Madrid');
  perform pg_temp.check(again ->> 'id' = b ->> 'id', 'accepting again answers the same booking');
  again := pg_temp.accept(pg_temp.id('Q1'), pg_temp.slot(3, '10:00'));
  perform pg_temp.check(again ->> 'id' = b ->> 'id', 'even at another of its times');
  perform pg_temp.check(pg_temp.try_accept(pg_temp.id('Q4'), pg_temp.slot(2, '16:00')) -> 'body' ->> 'hint' = 'panfilo_request_closed', 'another proposal of the booked request: 409 panfilo_request_closed');
  perform pg_temp.check(pg_temp.try_terms(pg_temp.id('Q3'), pg_temp.slot(2, '15:00')) -> 'body' ->> 'hint' = 'panfilo_request_closed', 'its terms say the same');
  perform pg_temp.check((public.panfilo_requests_mine(pg_temp.id('R_A'), 1) -> 'requests' -> 0 ->> 'status') = 'booked', 'the request is booked');
end $$;
reset role;
select pg_temp.check((select count(*) from public.bookings where user_id = pg_temp.id('M1') and business_id = pg_temp.id('S1') and status = 'pending') = 1, 'one booking, not three');
select pg_temp.check((select b.service_id is null and b.price = 80 and b.currency = 'EUR' and b.duration_minutes = 60 and b.customer_time_zone = 'Europe/Madrid'
                        from public.bookings b where b.id = pg_temp.id('B1')), 'the row holds the quote''s terms and no service');
select pg_temp.check((select q.status = 'accepted' and q.booking_id = pg_temp.id('B1') from public.panfilo_quotes q where q.id = pg_temp.id('Q1')), 'the proposal is accepted and tied to the booking');
select pg_temp.check(pg_temp.recipient_status(pg_temp.recipient(pg_temp.id('R_A'), 'S1')) = 'accepted'
                 and pg_temp.recipient_status(pg_temp.recipient(pg_temp.id('R_A'), 'S3')) = 'not_chosen'
                 and pg_temp.recipient_status(pg_temp.recipient(pg_temp.id('R_A'), 'S4')) = 'not_chosen'
                 and (select bool_and(q.status = 'not_chosen') from public.panfilo_quotes q where q.id in (pg_temp.id('Q3'), pg_temp.id('Q4'))),
  'the others were not chosen, their proposals with them');
select pg_temp.check(pg_temp.notices('panfilo_request_closed', 'O3') = 1 and pg_temp.notices('panfilo_request_closed', 'O4') = 1 and pg_temp.notices('panfilo_request_closed', 'O1') = 0,
  'the others hear the request is closed; the chosen one does not');
select pg_temp.check(pg_temp.events(pg_temp.id('R_A'), 'accepted') = 1 and pg_temp.events(pg_temp.id('R_A'), 'booking_created') = 1 and pg_temp.events(pg_temp.id('R_A'), 'not_chosen') = 2,
  'the trail: accepted, the booking, two not chosen');
-- The usual booking notices follow, e-mailed as for any booking, with the fixed fallback for the
-- service and nothing of the request's text (L8).
select pg_temp.check((select count(*) = 1 and bool_and(n.user_id = pg_temp.id('O1') and n.email_status = 'pending'
                                                         and position('Visto de trabalho' in n.title || n.content) = 0
                                                         and position('proposta de emprego' in n.title || n.content) = 0
                                                         and n.content like '%um serviço%')
                        from public.notifications n where n.booking_id = pg_temp.id('B1') and n.type = 'booking_request'),
  'the specialist gets the ordinary booking request notice, naming no title or brief');
-- The member's name reaches the specialist only now, through the booking.
select pg_temp.act('O1'); set local role authenticated;
select pg_temp.expect_state(format($q$select i.item from public.booking_items(array[%L::uuid], %L::uuid, 'specialist') i$q$, pg_temp.id('B1'), pg_temp.id('O1')), '42501');
select pg_temp.check((select (o ->> 'panfilo_open')::integer = 0 and o -> 'upcoming_appointments' -> 0 ->> 'service_title' = 'Visto de trabalho em Portugal'
                        and o -> 'upcoming_appointments' -> 0 ->> 'client_name' = 'Marta Silva'
                        from public.hub_overview() o), 'the Hub titles the booking from the request and names the member from now on');
select pg_temp.check((select l -> 'items' -> 0 -> 'customer' ->> 'name' = 'Marta Silva' and l -> 'items' -> 0 -> 'panfilo' ->> 'request_ref' ~ '^P-'
                        from public.booking_list('specialist', 'requests') l), 'the specialist''s list shows the member and the proposal');
select pg_temp.check(position('Marta' in public.panfilo_inbox('archive')::text) = 0, 'the inbox still names nobody');
select pg_temp.check((public.panfilo_request_open(pg_temp.recipient(pg_temp.id('R_A'), 'S1')) ->> 'brief') like 'Tenho uma proposta de emprego%',
  'the chosen specialist still reads the brief of the booking it became');
reset role;
select pg_temp.act('O3'); set local role authenticated;
select pg_temp.check((select r ->> 'status' = 'not_chosen' and r -> 'title' = 'null'::jsonb and r -> 'brief' = 'null'::jsonb
                        from public.panfilo_request_open(pg_temp.recipient(pg_temp.id('R_A'), 'S3')) r),
  'a specialist not chosen keeps neither the title nor the brief');
reset role;
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check((select (b.item -> 'can' ->> 'cancel')::boolean from public.booking_list('customer', 'upcoming') l, jsonb_array_elements(l -> 'items') as b(item) where b.item ->> 'id' = pg_temp.id('B1')::text),
  'the member may cancel it as any booking');
select pg_temp.check((public.booking_cancel(pg_temp.id('B1'), null) ->> 'status') = 'cancelled', 'booking_cancel works on it');
reset role;
select pg_temp.check((select exists (select 1 from pg_constraint where conname = 'bookings_no_overlap' and conrelid = 'public.bookings'::regclass)), 'the exclusion constraint stands as the last guard');

-- ACCEPT: a proposal that books at once, with an unsupported zone.
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.reg('R_2', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S4')]))));
reset role;
select pg_temp.act('O4'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_2'), 'S4'), pg_temp.terms(array[pg_temp.slot(2, '10:00')], '{"price": 50, "panfilo_may_book": true}'));
reset role;
select pg_temp.reg('Q2', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_2'), 'S4')));
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.check((select b ->> 'status' = 'approved' and b ->> 'decided_at' is not null and b -> 'customer_time_zone' = 'null'::jsonb
                        from pg_temp.accept(pg_temp.id('Q2'), pg_temp.slot(2, '10:00'), 'Mars/Olympus') b),
  'Panfilo.ai may book: approved at once, decided now; an unreadable zone is dropped, not refused');
reset role;
select pg_temp.check((select count(*) from public.notifications n join public.bookings b on b.id = n.booking_id where b.user_id = pg_temp.id('M2') and b.business_id = pg_temp.id('S4')
                        and n.type in ('booking_confirmed_owner', 'booking_confirmed_customer')) = 2, 'both confirmation notices follow');

-- ── ADJUST ─────────────────────────────────────────────────────────────────────────────────
-- M3's video request to S2: one round of adjustment, kept; then a new proposal through version 2.
select pg_temp.act_none();
delete from public.bookings where id in (pg_temp.id('V1'), pg_temp.id('V2'), pg_temp.id('V3'));
select pg_temp.act('M3'); set local role authenticated;
do $$
declare r jsonb; rec jsonb;
begin
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_adjustment_ask(%L)', pg_temp.id('QV'))) -> 'body' ->> 'hint' = 'panfilo_adjust_invalid', 'no target: 422');
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_adjustment_ask(%L, null, null, false)', pg_temp.id('QV'))) -> 'body' ->> 'hint' = 'panfilo_adjust_invalid', 'other times false is no target');
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_adjustment_ask(%L, 70.123)', pg_temp.id('QV'))) -> 'body' ->> 'hint' = 'panfilo_adjust_invalid', 'three decimals: 422');
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_adjustment_ask(%L, null, 50)', pg_temp.id('QV'))) -> 'body' ->> 'hint' = 'panfilo_adjust_invalid', 'a length off the list: 422');
  r := public.panfilo_adjustment_ask(pg_temp.id('QV'), 70, 45, true);
  rec := r -> 'requests' -> 0 -> 'recipients' -> 0;
  perform pg_temp.check(rec ->> 'status' = 'adjustment_requested' and (rec ->> 'adj_target_price')::numeric = 70 and (rec ->> 'adj_target_minutes')::integer = 45
                        and (rec ->> 'adj_other_times')::boolean and rec ->> 'adj_requested_at' is not null and rec -> 'adj_answer' = 'null'::jsonb
                        and (rec ->> 'answer_due_at')::timestamptz between now() + interval '47 hours 59 minutes' and now() + interval '48 hours',
    'the adjustment is asked, with 48 hours again');
  perform pg_temp.check((public.panfilo_adjustment_ask(pg_temp.id('QV'), 70, 45, true) -> 'requests' -> 0 -> 'recipients' -> 0 ->> 'status') = 'adjustment_requested',
    'the same targets again answer the state');
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_adjustment_ask(%L, 60)', pg_temp.id('QV'))) -> 'body' ->> 'hint' = 'panfilo_adjust_done', 'different targets after the round: 409');
end $$;
reset role;
select pg_temp.check(pg_temp.notices('panfilo_adjustment_asked', 'O2') = 1 and pg_temp.events(pg_temp.id('R_V'), 'adjust_asked') = 1, 'the specialist hears once; the trail has one round');
select pg_temp.check((select n.title like 'Request P-%: the member asks for an adjustment' from public.notifications n where n.type = 'panfilo_adjustment_asked' and n.user_id = pg_temp.id('O2')), 'O2 reads it in English');
-- The specialist may still accept nothing for the member; the member may still accept the standing proposal.
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.check((public.panfilo_quote_terms(pg_temp.id('QV'), pg_temp.slot(2, '11:00')) ->> 'mode') = 'video', 'the proposal stands during the round');
reset role;
select pg_temp.act('O2'); set local role authenticated;
do $$
declare r jsonb;
begin
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_adjustment_keep(%L)', pg_temp.recipient(pg_temp.id('R_A'), 'S1'))) -> 'body' ->> 'hint' = 'panfilo_request_unavailable', 'another page''s recipient: 404');
  r := public.panfilo_adjustment_keep(pg_temp.recipient(pg_temp.id('R_V'), 'S2'));
  perform pg_temp.check(r ->> 'status' = 'quoted' and r -> 'adj' ->> 'answer' = 'kept' and (r -> 'quote' ->> 'version')::integer = 1, 'kept: quoted again, the answer recorded');
  perform pg_temp.check((public.panfilo_adjustment_keep(pg_temp.recipient(pg_temp.id('R_V'), 'S2')) -> 'adj' ->> 'answer') = 'kept', 'keeping again changes nothing');
end $$;
reset role;
select pg_temp.check(pg_temp.notices('panfilo_adjustment_kept', 'M3') = 1 and pg_temp.events(pg_temp.id('R_V'), 'adjust_kept') = 1, 'the member hears the proposal is kept');
-- A second request from M3, to S4, adjusted and answered with a new proposal (version 2).
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.reg('R_W', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S4')], '{"title": "Segundo pedido, para ajustar"}'))));
reset role;
select pg_temp.act('O4'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_W'), 'S4'), pg_temp.terms(array[pg_temp.slot(2, '12:00')], '{"price": 0, "currency": null}'));
reset role;
select pg_temp.reg('QW', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_W'), 'S4')));
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.check(pg_temp.refusal(format('select public.panfilo_adjustment_ask(%L, 30)', pg_temp.id('QW'))) -> 'body' ->> 'hint' = 'panfilo_adjust_invalid', 'a target price on a free proposal: 422');
select public.panfilo_adjustment_ask(pg_temp.id('QW'), null, 30, null);
reset role;
select pg_temp.act('O4'); set local role authenticated;
select pg_temp.check((select (r -> 'quote' ->> 'version')::integer = 2 and r ->> 'status' = 'quoted' and r -> 'adj' ->> 'answer' = 'revised'
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_W'), 'S4'), pg_temp.terms(array[pg_temp.slot(2, '12:00')], '{"price": 0, "currency": null, "duration_minutes": 30}')) r),
  'the new proposal is version 2 and answers the round as revised');
reset role;
select pg_temp.check(pg_temp.notices('panfilo_quote_revised', 'M3') = 1 and pg_temp.events(pg_temp.id('R_W'), 'revised') = 1, 'the member hears of the new proposal');
select pg_temp.check((select q.status from public.panfilo_quotes q where q.id = pg_temp.id('QW')) = 'superseded', 'version 1 is superseded');
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.check(pg_temp.try_terms(pg_temp.id('QW'), pg_temp.slot(2, '12:00')) -> 'body' ->> 'hint' = 'panfilo_quote_replaced', 'the replaced proposal: 409 panfilo_quote_replaced');
select pg_temp.check((select b ->> 'status' = 'pending' and (b ->> 'duration_minutes')::integer = 30 and (b ->> 'price')::numeric = 0 and b -> 'currency' = 'null'::jsonb
                        from pg_temp.accept(pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_W'), 'S4')), pg_temp.slot(2, '12:00')) b),
  'version 2 is accepted: a free half-hour, pending');
reset role;
-- Unchanged terms sent in answer to an adjustment are the answer "keep", never a silent no-op that
-- leaves the member waiting out the deadline — but only from a composer opened on the adjustment
-- (answers_adjustment true): the browser's plain send (false) that lands after the member asked stays
-- a retry. "Unchanged" is what the specialist chose, never the instant it gave: hours later is the same.
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.reg('R_K', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S4')], '{"title": "Terceiro pedido, ajuste mantido"}'))));
reset role;
select pg_temp.act('O4'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_K'), 'S4'), pg_temp.terms(array[pg_temp.slot(3, '12:00')]));
reset role;
select pg_temp.reg('QK', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_K'), 'S4')));
select pg_temp.act('M3'); set local role authenticated;
select public.panfilo_adjustment_ask(pg_temp.id('QK'), 60);
reset role;
-- As if version 1 went out six hours ago: the instant it gave moved, the validity chosen did not.
select pg_temp.act_none();
select pg_temp.age(format($q$update public.panfilo_quotes set valid_until = valid_until - interval '6 hours', created_at = created_at - interval '6 hours' where id = %L$q$, pg_temp.id('QK')));
select pg_temp.act('O4'); set local role authenticated;
select pg_temp.check((select r ->> 'status' = 'adjustment_requested' and r -> 'adj' ->> 'answer' is null and (r -> 'quote' ->> 'version')::integer = 1
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_K'), 'S4'), pg_temp.terms(array[pg_temp.slot(3, '12:00')], '{"answers_adjustment": false}')) r),
  'the browser''s plain send of the same terms (answers_adjustment false) is only a retry: the adjustment stays open for the specialist to read');
select pg_temp.check((select r ->> 'status' = 'adjustment_requested' and r -> 'adj' ->> 'answer' is null
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_K'), 'S4'), pg_temp.terms(array[pg_temp.slot(3, '12:00')])) r),
  'and so is a send that says nothing about it');
select pg_temp.expect_hint(format('select public.panfilo_quote_send(%L, %L::jsonb)', pg_temp.recipient(pg_temp.id('R_K'), 'S4'),
                                  pg_temp.terms(array[pg_temp.slot(3, '12:00')], '{"answers_adjustment": "yes"}')),
                           'panfilo_quote_invalid', '422', 'answers_adjustment');
select pg_temp.check((select r ->> 'status' = 'quoted' and r -> 'adj' ->> 'answer' = 'kept' and (r -> 'quote' ->> 'version')::integer = 1
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_K'), 'S4'), pg_temp.terms(array[pg_temp.slot(3, '12:00')], '{"answers_adjustment": true}')) r),
  'the same terms from a composer opened on the adjustment keep the proposal, hours after it was sent: quoted, kept, still version 1');
-- The round is answered: the keep sent again changes nothing, and other terms are no second version.
select pg_temp.check((select r ->> 'status' = 'quoted' and r -> 'adj' ->> 'answer' = 'kept' and (r -> 'quote' ->> 'version')::integer = 1
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_K'), 'S4'), pg_temp.terms(array[pg_temp.slot(3, '12:00')], '{"answers_adjustment": true}')) r),
  'the keep sent again changes nothing');
select pg_temp.expect_hint(format('select public.panfilo_quote_send(%L, %L::jsonb)', pg_temp.recipient(pg_temp.id('R_K'), 'S4'),
                                  pg_temp.terms(array[pg_temp.slot(3, '12:00')], '{"price": 70, "answers_adjustment": true}')),
                           'panfilo_already_answered', '409');
reset role;
select pg_temp.check(pg_temp.notices('panfilo_adjustment_kept', 'M3') = 2 and pg_temp.events(pg_temp.id('R_K'), 'adjust_kept') = 1
                 and pg_temp.notices('panfilo_quote_revised', 'M3') = 1
                 and (select count(*) from public.panfilo_quotes q where q.recipient_id = pg_temp.recipient(pg_temp.id('R_K'), 'S4')) = 1,
  'the member hears once that the proposal is kept; no second proposal is made or announced');
-- An expired proposal cannot be accepted (QV: its validity is aged).
select pg_temp.act_none();
select pg_temp.age(format($q$update public.panfilo_quotes set valid_until = now() - interval '1 minute' where id = %L$q$, pg_temp.id('QV')));
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.check(pg_temp.try_accept(pg_temp.id('QV'), pg_temp.slot(2, '11:00')) -> 'body' ->> 'hint' = 'panfilo_quote_expired', 'an expired proposal: 409 panfilo_quote_expired');
reset role;
-- A page that lost its seal cannot keep.
select pg_temp.act_none();
update public.business_profiles set is_verified = false where id = pg_temp.id('S2');
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.check(pg_temp.refusal(format('select public.panfilo_adjustment_keep(%L)', pg_temp.recipient(pg_temp.id('R_V'), 'S2'))) -> 'body' ->> 'hint' = 'panfilo_request_unavailable', 'no longer verified: keep is refused with the generic 404');
reset role;
select pg_temp.act_none();
update public.business_profiles set is_verified = true where id = pg_temp.id('S2');

-- ── THE ROUND, TO ITS END ──────────────────────────────────────────────────────────────────
-- A keep closes the one round, so it keeps only what the member can still accept; a round the clock
-- closed says so; a revised proposal is never adjusted. A page and members of their own (S5; MK, MT,
-- MR, ML), so no count above moves.
select pg_temp.act_none();
do $$
begin
  perform pg_temp.usr('MK', 'Katia Mantem');
  perform pg_temp.usr('MT', 'Tiago Tarde');
  perform pg_temp.usr('MR', 'Rui Revisto');
  perform pg_temp.usr('ML', 'Lia Lapso');
  perform pg_temp.usr('MD', 'Dora Folga');
  perform pg_temp.usr('MV', 'Vera Video');
  perform pg_temp.usr('MG', 'Gil Grelha');
  perform pg_temp.usr('MW', 'Wanda Video');
  perform pg_temp.usr('MS', 'Sara Revista');
  perform pg_temp.usr('O5', 'Dono Cinco');
  perform pg_temp.page('S5', 'O5');
  -- S5 takes five requests a week; the video case gets a page of its own.
  perform pg_temp.usr('O6', 'Dono Seis');
  perform pg_temp.page('S6', 'O6');
end $$;
-- MK: a proposal about to expire is not kept, by the button nor by the composer; a new one answers.
select pg_temp.act('MK'); set local role authenticated;
select pg_temp.reg('R_KX', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S5')], '{"title": "Pedido cuja proposta caduca"}'))));
reset role;
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KX'), 'S5'), pg_temp.terms(array[pg_temp.slot(4, '10:00')]));
reset role;
select pg_temp.reg('QKX', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_KX'), 'S5')));
select pg_temp.act('MK'); set local role authenticated;
select public.panfilo_adjustment_ask(pg_temp.id('QKX'), 60);
reset role;
select pg_temp.act_none();
select pg_temp.age(format($q$update public.panfilo_quotes set valid_until = now() + interval '30 minutes' where id = %L$q$, pg_temp.id('QKX')));
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_adjustment_keep(%L)', pg_temp.recipient(pg_temp.id('R_KX'), 'S5')), 'panfilo_validity_invalid', '422');
select pg_temp.expect_hint(format('select public.panfilo_quote_send(%L, %L::jsonb)', pg_temp.recipient(pg_temp.id('R_KX'), 'S5'),
                                  pg_temp.terms(array[pg_temp.slot(4, '10:00')], '{"answers_adjustment": true}')),
                           'panfilo_validity_invalid', '422');
select pg_temp.check(pg_temp.recipient_status(pg_temp.recipient(pg_temp.id('R_KX'), 'S5')) = 'adjustment_requested', 'refused, the round stays open');
select pg_temp.check((select (r -> 'quote' ->> 'version')::integer = 2 and r -> 'adj' ->> 'answer' = 'revised'
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KX'), 'S5'), pg_temp.terms(array[pg_temp.slot(4, '10:00')], '{"price": 60, "answers_adjustment": true}')) r),
  'and a new proposal answers it: version 2, revised');
reset role;
-- MT: a proposal whose only time was booked since is not kept; a new time answers.
select pg_temp.act('MT'); set local role authenticated;
select pg_temp.reg('R_KT', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S5')], '{"title": "Pedido cujo horario foi ocupado"}'))));
reset role;
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KT'), 'S5'), pg_temp.terms(array[pg_temp.slot(4, '15:00')]));
reset role;
select pg_temp.reg('QKT', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_KT'), 'S5')));
select pg_temp.act('MT'); set local role authenticated;
select public.panfilo_adjustment_ask(pg_temp.id('QKT'), 60);
reset role;
select pg_temp.act_none();
select pg_temp.mk_booking('B_TAKEN', 'M1', 'S5', 'approved', pg_temp.slot(4, '15:00'));
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_adjustment_keep(%L)', pg_temp.recipient(pg_temp.id('R_KT'), 'S5')), 'panfilo_times_invalid', '422');
select pg_temp.check((select (r -> 'quote' ->> 'version')::integer = 2 and r -> 'adj' ->> 'answer' = 'revised'
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KT'), 'S5'), pg_temp.terms(array[pg_temp.slot(4, '17:00')], '{"answers_adjustment": true}')) r),
  'a free time answers it: version 2, revised');
reset role;
-- MR: a proposal revised before any adjustment already used the one change: never adjusted.
select pg_temp.act('MR'); set local role authenticated;
select pg_temp.reg('R_KR', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S5')], '{"title": "Pedido com proposta revista"}'))));
reset role;
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KR'), 'S5'), pg_temp.terms(array[pg_temp.slot(5, '10:00')]));
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KR'), 'S5'), pg_temp.terms(array[pg_temp.slot(5, '10:00')], '{"price": 70}'));
reset role;
select pg_temp.act('MR'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_adjustment_ask(%L, 60)', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_KR'), 'S5'))), 'panfilo_adjust_revised', '409');
select pg_temp.check(pg_temp.recipient_status(pg_temp.recipient(pg_temp.id('R_KR'), 'S5')) = 'quoted', 'nothing was asked');
reset role;
-- ML: a round the clock closed says so, to the Keep button and to the composer; a plain retry stays a retry.
select pg_temp.act('ML'); set local role authenticated;
select pg_temp.reg('R_KL', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S5')], '{"title": "Pedido com ajuste caducado"}'))));
reset role;
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KL'), 'S5'), pg_temp.terms(array[pg_temp.slot(5, '15:00')]));
reset role;
select pg_temp.reg('QKL', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_KL'), 'S5')));
select pg_temp.act('ML'); set local role authenticated;
select public.panfilo_adjustment_ask(pg_temp.id('QKL'), 60);
reset role;
-- What housekeeping does to an adjustment past its deadline (step 2).
select pg_temp.act_none();
select pg_temp.age(format($q$update public.panfilo_request_recipients set status = 'quoted', adj_answer = 'expired' where id = %L$q$, pg_temp.recipient(pg_temp.id('R_KL'), 'S5')));
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_adjustment_keep(%L)', pg_temp.recipient(pg_temp.id('R_KL'), 'S5')), 'panfilo_adjust_expired', '409');
select pg_temp.expect_hint(format('select public.panfilo_quote_send(%L, %L::jsonb)', pg_temp.recipient(pg_temp.id('R_KL'), 'S5'),
                                  pg_temp.terms(array[pg_temp.slot(5, '15:00')], '{"price": 60, "answers_adjustment": true}')),
                           'panfilo_adjust_expired', '409');
-- The same terms, from the composer opened on the adjustment or not: the proposal that stands, and the
-- item says the round lapsed — what the composer tells the specialist instead of "sent".
select pg_temp.check((select r ->> 'status' = 'quoted' and r -> 'adj' ->> 'answer' = 'expired' and (r -> 'quote' ->> 'version')::integer = 1
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KL'), 'S5'), pg_temp.terms(array[pg_temp.slot(5, '15:00')], '{"answers_adjustment": true}')) r),
  'the same terms after the round lapsed: the proposal that stands, read as expired');
select pg_temp.check((select r ->> 'status' = 'quoted' and r -> 'adj' ->> 'answer' = 'expired' and (r -> 'quote' ->> 'version')::integer = 1
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KL'), 'S5'), pg_temp.terms(array[pg_temp.slot(5, '15:00')], '{"answers_adjustment": false}')) r),
  'and a plain retry of them, the same');
reset role;
select pg_temp.check((select count(*) from public.panfilo_quotes q where q.recipient_id = pg_temp.recipient(pg_temp.id('R_KL'), 'S5')) = 1,
  'nothing was proposed after the clock closed the round');
-- ...and once the request itself closed, a keep says it is closed, never that the proposal stands.
select pg_temp.act('ML'); set local role authenticated;
select public.panfilo_request_withdraw(pg_temp.id('R_KL'));
reset role;
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_adjustment_keep(%L)', pg_temp.recipient(pg_temp.id('R_KL'), 'S5')), 'panfilo_request_closed', '409');
reset role;
-- MR again: version 1, replaced by version 2, says it was replaced when an adjustment is asked of it.
select pg_temp.act_none();
select pg_temp.reg('QKR1', (select q.id from public.panfilo_quotes q where q.recipient_id = pg_temp.recipient(pg_temp.id('R_KR'), 'S5') and q.version = 1));
select pg_temp.act('MR'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_adjustment_ask(%L, 60)', pg_temp.id('QKR1')), 'panfilo_quote_replaced', '409');
reset role;
-- MD: a day off saved after the proposal — the terms and the acceptance read the agenda as it is now.
select pg_temp.act('MD'); set local role authenticated;
select pg_temp.reg('R_KD', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S5')], '{"title": "Pedido cujo dia ficou de folga"}'))));
reset role;
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KD'), 'S5'), pg_temp.terms(array[pg_temp.slot(6, '10:00')], '{"panfilo_may_book": true}'));
reset role;
select pg_temp.reg('QKD', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_KD'), 'S5')));
select pg_temp.act_none();
insert into public.availability_time_off (business_id, starts_on, ends_on)
values (pg_temp.id('S5'), (pg_temp.slot(6, '10:00') at time zone 'Europe/Lisbon')::date, (pg_temp.slot(6, '10:00') at time zone 'Europe/Lisbon')::date);
select pg_temp.act('MD'); set local role authenticated;
select pg_temp.check(pg_temp.try_terms(pg_temp.id('QKD'), pg_temp.slot(6, '10:00')) -> 'body' ->> 'hint' = 'panfilo_slot_invalid', 'a proposed time on a day off saved since: the terms refuse it');
select pg_temp.check(pg_temp.try_accept(pg_temp.id('QKD'), pg_temp.slot(6, '10:00')) -> 'body' ->> 'hint' = 'panfilo_slot_invalid', 'and the acceptance books nothing');
reset role;
select pg_temp.check(not exists (select 1 from public.bookings b where b.user_id = pg_temp.id('MD')), 'no booking on the day off');
select pg_temp.act_none();
delete from public.availability_time_off where business_id = pg_temp.id('S5');
select pg_temp.act('MD'); set local role authenticated;
select pg_temp.check((select b ->> 'status' = 'approved' from pg_temp.accept(pg_temp.id('QKD'), pg_temp.slot(6, '10:00')) b), 'the day open again, the same time books, approved at once');
reset role;
-- MV: a video proposal is not kept once video closed for the page; a standard version 2 answers.
select pg_temp.act('MV'); set local role authenticated;
select pg_temp.reg('R_KV', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S6')], '{"title": "Pedido em video que fecha"}'))));
reset role;
select pg_temp.act('O6'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KV'), 'S6'), pg_temp.terms(array[pg_temp.slot(7, '10:00')], '{"mode": "video"}'));
reset role;
select pg_temp.reg('QKV', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_KV'), 'S6')));
select pg_temp.act('MV'); set local role authenticated;
select public.panfilo_adjustment_ask(pg_temp.id('QKV'), 60);
reset role;
select pg_temp.act_none();
update public.platform_settings set bool_value = false where key = 'mentoring_video_bookings';
select pg_temp.act('O6'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_adjustment_keep(%L)', pg_temp.recipient(pg_temp.id('R_KV'), 'S6')), 'booking_mode_invalid', '422');
select pg_temp.check(pg_temp.recipient_status(pg_temp.recipient(pg_temp.id('R_KV'), 'S6')) = 'adjustment_requested', 'refused, the round stays open');
select pg_temp.check((select (r -> 'quote' ->> 'version')::integer = 2 and r -> 'adj' ->> 'answer' = 'revised'
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KV'), 'S6'), pg_temp.terms(array[pg_temp.slot(7, '10:00')], '{"price": 60, "mode": "standard", "answers_adjustment": true}')) r),
  'a standard version 2 answers it');
reset role;
select pg_temp.act_none();
update public.platform_settings set bool_value = true where key = 'mentoring_video_bookings';
-- MG: the grid moved since the proposal (the day now starts at 08:45, so the slots run 08:45, 09:15,
-- 09:45, 10:15…): 10:00 is still inside the hours, on no day off and free — the specialist keeps it, the
-- terms offer it and it books. The grid chooses new times only.
select pg_temp.act('MG'); set local role authenticated;
select pg_temp.reg('R_KG', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S6')], '{"title": "Pedido cuja grelha mudou"}'))));
reset role;
select pg_temp.act('O6'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KG'), 'S6'), pg_temp.terms(array[pg_temp.slot(8, '10:00')], '{"panfilo_may_book": true}'));
reset role;
select pg_temp.reg('QKG', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_KG'), 'S6')));
select pg_temp.act('MG'); set local role authenticated;
select public.panfilo_adjustment_ask(pg_temp.id('QKG'), 60);
reset role;
select pg_temp.act_none();
update public.availability_rules set start_minute = 525 where business_id = pg_temp.id('S6');
select pg_temp.check(not exists (select 1 from public.panfilo_slot_candidates(pg_temp.id('S6'), 60, pg_temp.slot(8, '10:00'), pg_temp.slot(8, '10:00') + interval '1 minute')),
  'the moved grid no longer offers 10:00');
select pg_temp.act('O6'); set local role authenticated;
select public.panfilo_adjustment_keep(pg_temp.recipient(pg_temp.id('R_KG'), 'S6'));
reset role;
select pg_temp.check((select r.status = 'quoted' and r.adj_answer = 'kept' from public.panfilo_request_recipients r where r.id = pg_temp.recipient(pg_temp.id('R_KG'), 'S6')),
  'the specialist keeps the proposal: 10:00 is still in the hours');
select pg_temp.act('MG'); set local role authenticated;
select pg_temp.check((public.panfilo_quote_terms(pg_temp.id('QKG'), pg_temp.slot(8, '10:00')) ->> 'slot_free')::boolean, 'the terms still offer it');
select pg_temp.check((select b ->> 'status' = 'approved' from pg_temp.accept(pg_temp.id('QKG'), pg_temp.slot(8, '10:00')) b), 'and it books, approved at once');
reset role;
select pg_temp.act_none();
update public.availability_rules set start_minute = 540 where business_id = pg_temp.id('S6');
-- panfilo_time_fits_agenda itself, clause by clause, on S6 (09:00–18:00 every day, notice 4 h, horizon 90 days).
select pg_temp.check(public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '10:00')), 'a time inside the hours fits');
select pg_temp.check(public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '10:10')), 'off the grid, still inside the hours: it fits');
select pg_temp.check(not public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '17:30')), 'a session that would end after the hours does not');
select pg_temp.check(public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '17:00'))
                     and not public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '17:00') + interval '30 seconds'),
  'ending at the close fits; half a minute after it does not');
select pg_temp.check(not public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '08:30')), 'nor one that starts before them');
select pg_temp.check(not public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '10:00'), pg_temp.slot(9, '10:00') - interval '239 minutes')
                     and public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '10:00'), pg_temp.slot(9, '10:00') - interval '240 minutes'),
  'the notice: four hours ahead fits, less does not');
select pg_temp.check(not public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '10:00'), pg_temp.slot(9, '10:00') - interval '90 days')
                     and public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '10:00'), pg_temp.slot(9, '10:00') - interval '90 days' + interval '1 minute'),
  'the horizon: inside ninety days fits, at ninety days it does not');
insert into public.availability_time_off (business_id, starts_on, ends_on)
values (pg_temp.id('S6'), (pg_temp.slot(9, '10:00') at time zone 'Europe/Lisbon')::date, (pg_temp.slot(9, '10:00') at time zone 'Europe/Lisbon')::date);
select pg_temp.check(not public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '10:00')), 'a day off does not');
delete from public.availability_time_off where business_id = pg_temp.id('S6');
update public.business_profiles set deactivated_until = now() + interval '1 day' where id = pg_temp.id('S6');
select pg_temp.check(not public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, pg_temp.slot(9, '10:00')), 'a page that takes no bookings gives no time');
update public.business_profiles set deactivated_until = null where id = pg_temp.id('S6');
-- The night summer time ends in Lisbon (2027-10-31), 01:30 is read twice: given once, the reading the candidates give.
update public.availability_rules set start_minute = 0 where business_id = pg_temp.id('S6') and weekday = 7;
select pg_temp.check((timestamptz '2027-10-31 00:30+00' at time zone 'Europe/Lisbon') = (timestamptz '2027-10-31 01:30+00' at time zone 'Europe/Lisbon')
                     and (select count(*) filter (where x.fits) = 1 and bool_and(x.fits = x.offered)
                            from (select public.panfilo_time_fits_agenda(pg_temp.id('S6'), 60, v.t, timestamptz '2027-10-25 12:00+00') as fits,
                                         exists (select 1 from public.panfilo_slot_candidates(pg_temp.id('S6'), 60, v.t, v.t + interval '1 minute', timestamptz '2027-10-25 12:00+00')) as offered
                                    from (values (timestamptz '2027-10-31 00:30+00'), (timestamptz '2027-10-31 01:30+00')) as v(t)) x),
  'a local time the clock repeats is given once, the reading the candidates give');
update public.availability_rules set start_minute = 540 where business_id = pg_temp.id('S6') and weekday = 7;
-- MW: a request for video only, video closed AND the proposal about to expire: the keep says video first —
-- nothing else can be sent for it either, so the card says to decline, never to send a new proposal.
select pg_temp.act('MW'); set local role authenticated;
select pg_temp.reg('R_KW', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S6')], '{"title": "Pedido so por video", "mode_wanted": "video"}'))));
reset role;
select pg_temp.act('O6'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KW'), 'S6'), pg_temp.terms(array[pg_temp.slot(11, '10:00')], '{"mode": "video"}'));
reset role;
select pg_temp.reg('QKW', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_KW'), 'S6')));
select pg_temp.act('MW'); set local role authenticated;
select public.panfilo_adjustment_ask(pg_temp.id('QKW'), 60);
reset role;
select pg_temp.act_none();
select pg_temp.age(format($q$update public.panfilo_quotes set valid_until = now() + interval '30 minutes' where id = %L$q$, pg_temp.id('QKW')));
update public.platform_settings set bool_value = false where key = 'mentoring_video_bookings';
select pg_temp.act('O6'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_adjustment_keep(%L)', pg_temp.recipient(pg_temp.id('R_KW'), 'S6')), 'booking_mode_invalid', '422');
reset role;
select pg_temp.act_none();
update public.platform_settings set bool_value = true where key = 'mentoring_video_bookings';
-- MS: a version 2 keeps a time the standing proposal gives while it fits the agenda as it is now and is
-- not taken (10:00 is off the grid since the day starts at 08:45); a new time is still chosen from the
-- grid (10:30 is not on it); and a time is a whole minute.
select pg_temp.act('MS'); set local role authenticated;
select pg_temp.reg('R_KS', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S6')], '{"title": "Pedido revisto com a grelha mudada"}'))));
reset role;
select pg_temp.act('O6'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_quote_send(%L, %L::jsonb)', pg_temp.recipient(pg_temp.id('R_KS'), 'S6'),
                                  pg_temp.terms(array[pg_temp.slot(12, '09:59') + interval '30 seconds'])),
                           'panfilo_quote_invalid', '422');
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KS'), 'S6'), pg_temp.terms(array[pg_temp.slot(12, '10:00'), pg_temp.slot(12, '14:00')]));
reset role;
select pg_temp.reg('QKS', pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_KS'), 'S6')));
select pg_temp.act('MS'); set local role authenticated;
select public.panfilo_adjustment_ask(pg_temp.id('QKS'), 60);
reset role;
select pg_temp.act_none();
update public.availability_rules set start_minute = 525 where business_id = pg_temp.id('S6');
select pg_temp.mk_booking('B_KS', 'M1', 'S6', 'approved', pg_temp.slot(12, '14:00'));
select pg_temp.act('O6'); set local role authenticated;
select pg_temp.expect_hint(format('select public.panfilo_quote_send(%L, %L::jsonb)', pg_temp.recipient(pg_temp.id('R_KS'), 'S6'),
                                  pg_temp.terms(array[pg_temp.slot(12, '10:00'), pg_temp.slot(12, '14:00')], '{"price": 60, "answers_adjustment": true}')),
                           'panfilo_times_invalid', '422');
select pg_temp.expect_hint(format('select public.panfilo_quote_send(%L, %L::jsonb)', pg_temp.recipient(pg_temp.id('R_KS'), 'S6'),
                                  pg_temp.terms(array[pg_temp.slot(12, '10:00'), pg_temp.slot(12, '10:30')], '{"price": 60, "answers_adjustment": true}')),
                           'panfilo_times_invalid', '422');
select pg_temp.check((select (r -> 'quote' ->> 'version')::integer = 2 and r -> 'adj' ->> 'answer' = 'revised'
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_KS'), 'S6'), pg_temp.terms(array[pg_temp.slot(12, '10:00')], '{"price": 60, "answers_adjustment": true}')) r),
  'only the price changed, the time kept although the grid moved: version 2, revised');
reset role;
select pg_temp.act_none();
update public.availability_rules set start_minute = 540 where business_id = pg_temp.id('S6');

-- ── RETENTION of a booked request ──────────────────────────────────────────────────────────
select pg_temp.act_none();
do $$
declare r jsonb;
begin
  r := public.panfilo_housekeeping();
  perform pg_temp.check((select title is not null from public.panfilo_requests where id = pg_temp.id('R_A')), 'a booked request keeps its text while the session is ahead');
  perform pg_temp.age(format($q$update public.bookings set starts_at = now() - interval '92 days', ends_at = now() - interval '92 days' + interval '1 hour', busy_until = now() - interval '92 days' + interval '1 hour' where id = %L$q$, pg_temp.id('B1')));
  r := public.panfilo_housekeeping();
  perform pg_temp.check((select title is null and brief is null and redacted_at is not null from public.panfilo_requests where id = pg_temp.id('R_A')) and (r ->> 'redacted')::integer >= 1,
    'ninety days after the session the booked request loses its text');
  perform pg_temp.check((select i.item -> 'panfilo' ->> 'title' is null and i.item -> 'panfilo' ->> 'request_ref' ~ '^P-' from public.booking_items(array[pg_temp.id('B1')], pg_temp.id('M1')) i),
    'the booking keeps the pseudonym and loses the title');
end $$;
-- Erasure redacts a booked request (R_2 of M2) and deletes nothing that led to a booking.
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.check(public.panfilo_requests_erase_mine() = '{"deleted": 0, "redacted": 1, "withdrawn": 0}'::jsonb, 'erasure redacts the booked request');
select pg_temp.check((public.panfilo_requests_mine(pg_temp.id('R_2'), 1) -> 'requests' -> 0 -> 'title') = 'null'::jsonb, 'and the member reads it without the text');
reset role;

-- ── DELETION ───────────────────────────────────────────────────────────────────────────────
-- A member with a booked request, a booking tied to a proposal and a trail is deleted whole.
select pg_temp.act('MX'); set local role authenticated;
select pg_temp.reg('R_MX', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S1')], '{"title": "Pedido de quem apaga a conta"}'))));
reset role;
select pg_temp.act('O1'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_MX'), 'S1'), pg_temp.terms(array[pg_temp.slot(3, '11:00')], '{"panfilo_may_book": true}'));
reset role;
select pg_temp.act('MX'); set local role authenticated;
select pg_temp.accept(pg_temp.quote_of(pg_temp.recipient(pg_temp.id('R_MX'), 'S1')), pg_temp.slot(3, '11:00'));
reset role;
select pg_temp.act_none();
-- The shim's profiles.id does not cascade from auth.users (production's does): the profile goes first.
delete from public.profiles where id = pg_temp.id('MX');
delete from auth.users where id = pg_temp.id('MX');
select pg_temp.check(not exists (select 1 from public.panfilo_requests where id = pg_temp.id('R_MX')) and not exists (select 1 from public.bookings where user_id = pg_temp.id('MX'))
                 and pg_temp.events(pg_temp.id('R_MX'), 'booking_created') = 1,
  'deleting the member deletes the request and the booking; the trail stays');

select 'ALL PANFILO ACCEPT TESTS PASSED';
do $$ begin raise notice 'ALL PANFILO ACCEPT TESTS PASSED'; end $$;
rollback;
