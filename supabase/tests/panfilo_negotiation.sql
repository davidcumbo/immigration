-- Modo PANFILO.ai, phase 2 — the rules of 20261030100000_panfilo_negotiation.sql as executable checks.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh),
-- after both Panfilo migrations were applied twice.
--
--   ACL          every function (definer, pinned search_path, exact callers, volatility); the five tables
--                closed to every client role, TRUNCATE included; the report link; the opening notice is
--                postgres's alone
--   CANDIDATES   only an eligible page comes back, with its facts; never the member's own page, an
--                unverified, switched-off, paused, unscheduled or blocked one; the formats; capacity,
--                ten unanswered, the cooldown, the open pair; the switch closed
--   CREATE       every key typed; no link, e-mail, phone, IBAN or own name in the text; the opening; the
--                member's caps (2 open, 3 a day, withdrawn ones not counted); all or nothing; the replay
--                finds only a live request; the consent hash; the rows, the trail, the notices
--   MINE         a member reads only their own; no reason for a decline ever leaves the database;
--                withdraw closes everything and tells the specialists; a stranger gets 404
--   INBOX        a page sees only its own; the views; no brief in a list, the brief on opening, seen
--                once; nothing about the member, ever; the cursor over 31 rows
--   SLOTS        the sibling generator agrees with booking_slot_candidates; 14 days at most
--   QUOTE        every term typed and bounded; the currency's decimals; free stores no currency; the
--                modes; the times from the page's own agenda; the validity; the note; version 2 once,
--                the same terms twice are one proposal; the gates; sixty an hour, refusals not counted;
--                a page that lost verification answers nothing
--   DECLINE      the reason stays; the member hears a neutral notice; the last decline expires the
--                request; the block; declining twice is one decline; everything open at once; the report
--                into the staff's queue, once, never 'other', never read back by the reporter
--   TRANSITIONS  every writer: frozen columns, the status matrices, the adjustment once, the trail
--   HOUSEKEEPING deadlines, validity, the reminder once, a banned member, a page that lost
--                verification, 500 a run, idempotent, retention (redaction at 30 days, deletion at 180
--                with the trail and the report kept)
--   DELETION     a member's account and a page go, the trail stays
--   GDPR         the export carries the member's rows only; erasure withdraws, deletes and counts
--   OPEN NOTICE  one row per verified active page, postgres alone, never e-mailed, once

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
-- The jsonb an RPC returned, for a statement that is expected to succeed.
create function pg_temp.j(p_sql text) returns jsonb language plpgsql as $$
declare r jsonb; begin execute 'select (' || p_sql || ')' into r; return r; end $$;
-- The refusal a statement raised: the PostgREST body and detail of every booking_refuse; null if it succeeded.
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
-- SQLSTATE of a statement that is expected to fail, for errors that are not booking_refuse hints.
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
-- Time travel for the housekeeping cases: an aging UPDATE the transition triggers would refuse runs
-- with every trigger off, then they come back. The test's own eyes, as postgres.
create function pg_temp.age(p_sql text) returns void language plpgsql as $$
begin
  perform set_config('session_replication_role', 'replica', true);
  execute p_sql;
  perform set_config('session_replication_role', 'origin', true);
end $$;
-- A slot in the pages' zone: p_days from today in Lisbon, at hh:mm.
create function pg_temp.slot(p_days integer, p_hhmm text) returns timestamptz language sql stable as $$
  select ((now() at time zone 'Europe/Lisbon')::date + p_days + p_hhmm::time) at time zone 'Europe/Lisbon'
$$;
-- A client key: deterministic for the same arguments (the Worker hashes the card), 64 hex characters.
create function pg_temp.key(p_seed text) returns text language sql immutable as $$ select md5(p_seed) || md5(p_seed || ':2') $$;
-- The payload of a request card, with overrides.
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
create function pg_temp.try_create(p_ids text[], p_over jsonb default '{}') returns jsonb language sql as $$
  select pg_temp.refusal(format('select pg_temp.create_req(pg_temp.payload(%L::uuid[], %L::jsonb))', p_ids, p_over))
$$;
create function pg_temp.req_of(p jsonb) returns uuid language sql immutable as $$ select (p -> 'requests' -> 0 ->> 'id')::uuid $$;
-- The test's eyes on the closed tables, from inside a member's or a specialist's turn.
create function pg_temp.recipient(p_req uuid, p_page text) returns uuid language sql stable security definer as $$
  select r.id from public.panfilo_request_recipients r where r.request_id = p_req and r.business_id = pg_temp.id(p_page)
$$;
create function pg_temp.recipient_status(p_recipient uuid) returns text language sql stable security definer as $$
  select r.status from public.panfilo_request_recipients r where r.id = p_recipient
$$;
create function pg_temp.request_status(p_req uuid) returns text language sql stable security definer as $$
  select r.status from public.panfilo_requests r where r.id = p_req
$$;
create function pg_temp.ref_of(p_req uuid) returns text language sql stable security definer as $$
  select r.ref from public.panfilo_requests r where r.id = p_req
$$;
create function pg_temp.quotes(p_recipient uuid) returns bigint language sql stable security definer as $$
  select count(*) from public.panfilo_quotes q where q.recipient_id = p_recipient
$$;
create function pg_temp.events(p_req uuid, p_event text default null) returns bigint language sql stable security definer as $$
  select count(*) from public.panfilo_case_events e where e.request_id = p_req and (p_event is null or e.event = p_event)
$$;
create function pg_temp.notices(p_type text, p_user text) returns bigint language sql stable security definer as $$
  select count(*) from public.notifications n where n.type = p_type and n.user_id = pg_temp.id(p_user)
$$;
-- The limiter's counter for the current window, as community_rate_limit computes it: a refusal
-- rolls its own hit back, so the budget is spent here and the RPC is called once or twice.
create function pg_temp.spend(p_user text, p_action text, p_window integer, p_hits integer) returns void language plpgsql security definer as $$
begin
  insert into public.community_rate_limits (actor_id, action, window_start, hits)
  values (pg_temp.id(p_user), p_action, to_timestamp(floor(extract(epoch from now()) / p_window) * p_window), p_hits)
  on conflict (actor_id, action, window_start) do update set hits = excluded.hits;
end $$;
create function pg_temp.unspend(p_user text, p_action text) returns void language sql security definer as $$
  delete from public.community_rate_limits where actor_id = pg_temp.id(p_user) and action = p_action
$$;
-- The specialist's proposal: three times two days out unless the caller replaces a part.
create function pg_temp.terms(p_times timestamptz[], p_over jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('price', 80, 'currency', 'EUR', 'price_includes_taxes', true, 'duration_minutes', 60, 'mode', 'standard',
                            'proposed_times', to_jsonb(p_times), 'panfilo_may_book', false, 'validity_hours', 72) || p_over
$$;
create function pg_temp.quote(p_recipient uuid, p_terms jsonb) returns jsonb language sql as $$ select public.panfilo_quote_send(p_recipient, p_terms) $$;
create function pg_temp.try_quote(p_recipient uuid, p_terms jsonb) returns jsonb language sql as $$
  select pg_temp.refusal(format('select pg_temp.quote(%L::uuid, %L::jsonb)', p_recipient, p_terms))
$$;

-- Fixture makers, run as postgres with no JWT (the trusted path, as a migration or the service role).
create function pg_temp.usr(p_key text, p_name text, p_lang text default 'pt') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, full_name, preferred_language) values (v, p_name, p_lang);
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
-- A page with a schedule every day 09:00–18:00 ('full': around the clock), in Lisbon, in Portugal.
create function pg_temp.page(p_key text, p_owner text, p_status text default 'active', p_rules text default 'day', p_verified boolean default true) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.business_profiles (owner_id, business_name, name, status, timezone, is_verified, country_id)
  values (pg_temp.id(p_owner), 'Pagina ' || p_key, 'Pagina ' || p_key, p_status,
          case when p_rules <> 'none' then 'Europe/Lisbon' end, p_verified, '00000000-0000-0000-0000-00000000c0a1')
  returning id into v;
  if p_rules = 'day' then
    insert into public.availability_rules (business_id, weekday, start_minute, end_minute) select v, d, 540, 1080 from generate_series(1, 7) d;
  elsif p_rules = 'full' then
    insert into public.availability_rules (business_id, weekday, start_minute, end_minute) select v, d, 0, 1440 from generate_series(1, 7) d;
  end if;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
-- A request and one recipient written straight into the tables (load and housekeeping fixtures),
-- each from a member of its own: one open request per member and page.
create function pg_temp.seed(p_page text, p_status text, p_created timestamptz, p_due timestamptz default null) returns uuid language plpgsql as $$
declare
  v_member uuid := gen_random_uuid();
  v_req uuid;
  v_rec uuid;
  v_ref text;
  v_constraint text;
  i integer;
begin
  insert into auth.users (id) values (v_member);
  insert into public.profiles (id, full_name, preferred_language) values (v_member, 'Membro Semeado', 'pt');
  -- Same six-character reference as the request writer, drawn again on the rare collision.
  -- The housekeeping fixture seeds 501 of them, so one draw is not enough.
  for i in 1 .. 5 loop
    v_ref := 'P-' || upper(left(md5(gen_random_uuid()::text), 6));
    begin
      insert into public.panfilo_requests (ref, member_id, case_type, help_kind, country_code, language, title, brief, mode_wanted, time_window, strategy,
                                           consent, client_key, created_at, expires_at)
      values (v_ref, v_member, 'no_listed_service', 'lawyer', 'PT', 'pt',
              'Pedido semeado', 'Um pedido semeado para os casos de carga e de limpeza.', 'any', 'flexible', 'single',
              '{"card_version": "quote_request@1"}'::jsonb, pg_temp.key(gen_random_uuid()::text), p_created, p_created + interval '14 days')
      returning id into v_req;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint <> 'panfilo_requests_ref_key' or i = 5 then
        raise;
      end if;
    end;
  end loop;
  insert into public.panfilo_request_recipients (request_id, business_id, member_id, owner_id, rank, status, created_at, answer_due_at)
  select v_req, bp.id, v_member, bp.owner_id, 1, p_status, p_created, coalesce(p_due, p_created + interval '48 hours')
    from public.business_profiles bp where bp.id = pg_temp.id(p_page)
  returning id into v_rec;
  return v_rec;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- ── fixtures (postgres, trusted path) ──────────────────────────────────────────────────────
-- Members: M1 (the main flow), M2 (replay after withdrawal), M3 (capacity and cooldown), M4 (the
-- daily cap), MB (banned later), MC (compliance), MX (account deleted), MH and MH2 (housekeeping),
-- ME (export and erasure), MD1 and MD2 (declined at once), RV (reviewed S1). Owners O1..O10 and
-- their pages: S1..S4 verified with a schedule (S3 takes no document reviews, S4 no consultations
-- and works around the clock), SU unverified, SO switched off, SP paused, SN without a schedule,
-- SX whose owner blocked M1, S5 with room for one a week, S6/S7/SH3/SH4/SB for housekeeping, S8 with
-- ten unanswered, S9 with 31 rows, S10 declined at once, SD deleted at the end. NP owns no page.
select pg_temp.act_none();
do $$
declare n text; i integer;
begin
  perform pg_temp.usr('M1', 'Marta Silva');
  perform pg_temp.usr('M2', 'Miguel Costa', 'en');
  perform pg_temp.usr('M3', 'Mara Lopes');
  perform pg_temp.usr('M4', 'Manuel Dias');
  perform pg_temp.usr('MB', 'Beatriz Banida');
  perform pg_temp.usr('MC', 'Carla Conforme');
  perform pg_temp.usr('MX', 'Xavier Apagado');
  perform pg_temp.usr('MH', 'Helena Casa');
  perform pg_temp.usr('MH2', 'Hugo Casa');
  perform pg_temp.usr('MH3', 'Hilda Casa');
  perform pg_temp.usr('ME', 'Elsa Exporta');
  perform pg_temp.usr('MD1', 'Dora Um');
  perform pg_temp.usr('MD2', 'Dinis Dois');
  perform pg_temp.usr('RV', 'Rui Avaliador');
  perform pg_temp.usr('NP', 'Nuno Sem Pagina');
  foreach n in array array['O1', 'O2', 'O3', 'O4', 'OU', 'OO', 'OP', 'ON', 'OX', 'O5', 'O6', 'O7', 'OH3', 'OH4', 'OB', 'O8', 'O9', 'O10', 'OD'] loop
    perform pg_temp.usr(n, 'Dono ' || n, case when n = 'O2' then 'fr' else 'pt' end);
  end loop;
  perform pg_temp.page('S1', 'O1');
  perform pg_temp.page('S2', 'O2');
  perform pg_temp.page('S3', 'O3');
  perform pg_temp.page('S4', 'O4', 'active', 'full');
  perform pg_temp.page('SU', 'OU', 'active', 'day', false);
  perform pg_temp.page('SO', 'OO');
  perform pg_temp.page('SP', 'OP');
  perform pg_temp.page('SN', 'ON', 'active', 'none');
  perform pg_temp.page('SX', 'OX');
  perform pg_temp.page('S5', 'O5');
  perform pg_temp.page('S6', 'O6');
  perform pg_temp.page('S7', 'O7');
  perform pg_temp.page('SH3', 'OH3');
  perform pg_temp.page('SH4', 'OH4');
  perform pg_temp.page('SB', 'OB');
  perform pg_temp.page('S8', 'O8');
  perform pg_temp.page('S9', 'O9');
  perform pg_temp.page('S10', 'O10');
  perform pg_temp.page('SD', 'OD');
  update public.profiles set spoken_languages = array['pt', 'en'] where id = pg_temp.id('O1');
  insert into public.panfilo_mode_settings (business_id, accepts_document_reviews) values (pg_temp.id('S3'), false);
  insert into public.panfilo_mode_settings (business_id, accepts_consultations) values (pg_temp.id('S4'), false);
  insert into public.panfilo_mode_settings (business_id, enabled, accepts_consultations, accepts_document_reviews) values (pg_temp.id('SO'), false, true, true);
  insert into public.panfilo_mode_settings (business_id, paused_through) values (pg_temp.id('SP'), (now() at time zone 'Europe/Lisbon')::date + 3);
  insert into public.panfilo_mode_settings (business_id, weekly_capacity) values (pg_temp.id('S5'), 1);
  -- S8 has room for twenty a week, so only the ten unanswered keep it out.
  insert into public.panfilo_mode_settings (business_id, weekly_capacity) values (pg_temp.id('S8'), 20);
  insert into public.user_blocks (blocker_id, blocked_id, kind) values (pg_temp.id('OX'), pg_temp.id('M1'), 'block');
  -- S1 has a verified review: a completed session of RV, reviewed.
  insert into public.bookings (user_id, business_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, decided_at)
  values (pg_temp.id('RV'), pg_temp.id('S1'), 'completed', now() - interval '3 days', now() - interval '3 days' + interval '1 hour',
          now() - interval '3 days' + interval '1 hour', 'Europe/Lisbon', 60, now() - interval '4 days');
  insert into public.reviews (business_id, user_id, booking_id, rating, comment)
  select pg_temp.id('S1'), pg_temp.id('RV'), b.id, 5, 'Sessão clara e muito útil, recomendo.' from public.bookings b where b.user_id = pg_temp.id('RV');
  -- S8 holds ten unanswered requests; S9 holds 31 rows for the cursor.
  for i in 1 .. 10 loop perform pg_temp.seed('S8', 'sent', now() - make_interval(mins => i)); end loop;
  for i in 1 .. 31 loop perform pg_temp.seed('S9', case when i % 2 = 0 then 'sent' else 'seen' end, now() - make_interval(mins => i)); end loop;
  -- Requests open to every page whose own switch is on.
  update public.platform_settings set bool_value = true, jsonb_value = '{"audience": "all"}'::jsonb where key = 'panfilo_negotiation';
end $$;

-- ── ACL ────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  g_client text[] := array['authenticated', 'postgres', 'service_role'];
  g_server text[] := array['postgres', 'service_role'];
  t text;
begin
  perform pg_temp.fn_is('public.panfilo_case_candidates(uuid[], text)', g_client, 's');
  perform pg_temp.fn_is('public.panfilo_request_create(jsonb)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_requests_mine(uuid, integer)', g_client, 's');
  perform pg_temp.fn_is('public.panfilo_request_withdraw(uuid)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_requests_export_mine()', g_client, 's');
  perform pg_temp.fn_is('public.panfilo_requests_erase_mine()', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_inbox(text, integer, text)', g_client, 's');
  perform pg_temp.fn_is('public.panfilo_request_open(uuid)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_slots(integer, timestamptz, timestamptz)', g_client, 's');
  perform pg_temp.fn_is('public.panfilo_quote_send(uuid, jsonb)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_recipient_decline(uuid, text, boolean)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_recipients_decline_open()', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_request_report(uuid, text)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_text_ok(text, integer, integer)', g_server, 'i');
  perform pg_temp.fn_is('public.panfilo_page_answers(uuid)', g_server, 's');
  perform pg_temp.fn_is('public.panfilo_specialist_eligible(uuid, uuid, text)', g_server, 's');
  perform pg_temp.fn_is('public.panfilo_slot_candidates(uuid, integer, timestamptz, timestamptz, timestamptz)', g_server, 's');
  perform pg_temp.fn_is('public.panfilo_request_close(uuid, text, text, uuid)', g_server, 'v');
  perform pg_temp.fn_is('public.panfilo_notifications_write(text[], uuid[], uuid[])', g_server, 'v');
  perform pg_temp.fn_is('public.panfilo_requests_of(uuid, uuid, integer, boolean)', g_server, 's');
  perform pg_temp.fn_is('public.panfilo_inbox_item(uuid, boolean)', g_server, 's');
  perform pg_temp.fn_is('public.panfilo_housekeeping()', g_server, 'v');
  perform pg_temp.fn_is('public.panfilo_requests_enforce_transition()', g_server, 'v');
  perform pg_temp.fn_is('public.panfilo_recipients_enforce_transition()', g_server, 'v');
  perform pg_temp.fn_is('public.panfilo_quotes_enforce_transition()', g_server, 'v');
  perform pg_temp.fn_is('public.panfilo_mode_open_queue(timestamp with time zone)', array['postgres'], 'v');
  foreach t in array array['panfilo_requests', 'panfilo_request_recipients', 'panfilo_quotes', 'panfilo_case_events', 'panfilo_member_blocks'] loop
    perform pg_temp.check((select relrowsecurity from pg_class where oid = to_regclass('public.' || t)), t || ' has row security on');
    perform pg_temp.check(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t), t || ' has no policy');
    perform pg_temp.check(not has_table_privilege('anon', 'public.' || t, 'select,insert,update,delete,truncate,references,trigger')
                      and not has_table_privilege('authenticated', 'public.' || t, 'select,insert,update,delete,truncate,references,trigger'),
      t || ' grants nothing to the client roles');
  end loop;
  perform pg_temp.check(not has_table_privilege('service_role', 'public.panfilo_case_events', 'update')
                    and not has_table_privilege('service_role', 'public.panfilo_case_events', 'delete')
                    and not has_table_privilege('service_role', 'public.panfilo_quotes', 'delete')
                    and not has_table_privilege('service_role', 'public.panfilo_request_recipients', 'delete'),
    'the service role neither rewrites the trail nor deletes proposals or recipients (the request cascades)');
  perform pg_temp.check(exists (select 1 from pg_constraint where conname = 'reports_panfilo_request_id_fkey' and conrelid = 'public.reports'::regclass)
                    and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'reports_reporter_panfilo_uidx'),
    'reports links the request, once per reporter');
end $$;
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.expect_state('select count(*) from public.panfilo_requests', '42501');
select pg_temp.expect_state('select count(*) from public.panfilo_request_recipients', '42501');
select pg_temp.expect_state('select count(*) from public.panfilo_quotes', '42501');
select pg_temp.expect_state('select count(*) from public.panfilo_case_events', '42501');
select pg_temp.expect_state('select count(*) from public.panfilo_member_blocks', '42501');
select pg_temp.expect_state('truncate public.panfilo_requests', '42501');
select pg_temp.expect_state($q$select public.panfilo_specialist_eligible(pg_temp.id('S1'), pg_temp.id('M1'), 'no_listed_service')$q$, '42501');
select pg_temp.expect_state($q$select public.panfilo_text_ok('x', 1, 10)$q$, '42501');
select pg_temp.expect_state('select public.panfilo_housekeeping()', '42501');
select pg_temp.expect_state('select public.panfilo_mode_open_queue(now())', '42501');
reset role;
select pg_temp.act_none(); set local role anon;
select pg_temp.expect_state($q$select public.panfilo_case_candidates(array[pg_temp.id('S1')], 'no_listed_service')$q$, '42501');
select pg_temp.expect_state($q$select public.panfilo_inbox('new')$q$, '42501');
reset role;
-- A JWT with no subject: the function's own check, not only the grant.
select pg_temp.act_none(); set local role authenticated;
select pg_temp.check(pg_temp.refusal($q$select public.panfilo_case_candidates(array[pg_temp.id('S1')], 'no_listed_service')$q$) -> 'body' ->> 'hint' = 'auth_required', 'no session: 401 auth_required');
select pg_temp.check(pg_temp.refusal($q$select public.panfilo_inbox('new')$q$) -> 'body' ->> 'hint' = 'auth_required', 'no session, inbox: 401');
reset role;

-- ── CANDIDATES ─────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M1'); set local role authenticated;
do $$
declare r jsonb; cand jsonb;
begin
  r := public.panfilo_case_candidates(array[pg_temp.id('S1'), pg_temp.id('S2'), pg_temp.id('S3'), pg_temp.id('S4'), pg_temp.id('SU'), pg_temp.id('SO'),
                                            pg_temp.id('SP'), pg_temp.id('SN'), pg_temp.id('SX'), pg_temp.id('S8'), gen_random_uuid()], 'no_listed_service');
  perform pg_temp.check((r ->> 'open')::boolean, 'requests are open');
  perform pg_temp.check((select array_agg(c ->> 'id' order by o) from jsonb_array_elements(r -> 'candidates') with ordinality as x(c, o))
                        = array[pg_temp.id('S1')::text, pg_temp.id('S2')::text, pg_temp.id('S3')::text],
    'only the eligible pages, in the order asked: not unverified, off, paused, unscheduled, blocked, ten unanswered, unknown, or one that takes no consultations');
  cand := r -> 'candidates' -> 0;
  perform pg_temp.check(pg_temp.has_keys(cand, array['id', 'owner_id', 'name', 'avatar_url', 'verified', 'country', 'languages', 'rating_avg', 'rating_count', 'created_at'])
                        and cand ->> 'owner_id' = pg_temp.id('O1')::text and (cand ->> 'verified')::boolean and cand ->> 'country' = 'PT'
                        and cand -> 'languages' = '["pt", "en"]'::jsonb and (cand ->> 'rating_avg')::numeric = 5.0 and (cand ->> 'rating_count')::integer = 1,
    'a candidate carries the owner, the ISO country, the languages, the verified reviews and the page''s age');
  perform pg_temp.check((select (c ->> 'rating_count')::integer = 0 and c -> 'rating_avg' = 'null'::jsonb from jsonb_array_elements(r -> 'candidates') c where c ->> 'id' = pg_temp.id('S2')::text),
    'no review: a null average and a count of zero');
  -- The formats: S3 takes no document reviews, S4 takes nothing but them.
  r := public.panfilo_case_candidates(array[pg_temp.id('S3'), pg_temp.id('S4')], 'document_review');
  perform pg_temp.check((select array_agg(c ->> 'id') from jsonb_array_elements(r -> 'candidates') c) = array[pg_temp.id('S4')::text],
    'a document review reaches only a page that accepts document reviews');
  r := public.panfilo_case_candidates(array[pg_temp.id('S3'), pg_temp.id('S4')], 'legal_review');
  perform pg_temp.check((select array_agg(c ->> 'id') from jsonb_array_elements(r -> 'candidates') c) = array[pg_temp.id('S3')::text],
    'a legal review is a consultation');
  perform pg_temp.expect_hint($q$select public.panfilo_case_candidates(array_fill(gen_random_uuid(), array[21]), 'no_listed_service')$q$, 'panfilo_request_invalid', '422', 'business_ids');
  perform pg_temp.expect_hint($q$select public.panfilo_case_candidates(array[pg_temp.id('S1')], 'anything')$q$, 'panfilo_request_invalid', '422', 'case_type');
end $$;
reset role;
-- The member's own page is never a candidate; SX is present for a member it did not block.
select pg_temp.act('O1'); set local role authenticated;
select pg_temp.check((select array_agg(c ->> 'id') from jsonb_array_elements(public.panfilo_case_candidates(array[pg_temp.id('S1'), pg_temp.id('S2')], 'no_listed_service') -> 'candidates') c)
                     = array[pg_temp.id('S2')::text], 'never the member''s own page');
reset role;
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.check((select count(*) from jsonb_array_elements(public.panfilo_case_candidates(array[pg_temp.id('SX')], 'no_listed_service') -> 'candidates')) = 1,
  'the block is between the two of them only');
reset role;
-- The switch closed: open false and nobody.
select pg_temp.act_none();
update public.platform_settings set bool_value = false where key = 'panfilo_negotiation';
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check((select (r ->> 'open')::boolean = false and r -> 'candidates' = '[]'::jsonb
                        from public.panfilo_case_candidates(array[pg_temp.id('S1')], 'no_listed_service') r), 'closed: open false and no candidate');
select pg_temp.check(pg_temp.try_create(array[pg_temp.id('S1')::text]) -> 'body' ->> 'hint' = 'panfilo_closed', 'closed: 409 panfilo_closed');
reset role;
select pg_temp.act_none();
update public.platform_settings set bool_value = true where key = 'panfilo_negotiation';

-- ── CREATE ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M1'); set local role authenticated;
do $$
declare s text[] := array[pg_temp.id('S1')::text, pg_temp.id('S2')::text, pg_temp.id('S3')::text]; r jsonb;
begin
  r := pg_temp.try_create(s, '{"business_id": "x"}');
  perform pg_temp.check(r -> 'body' ->> 'hint' = 'panfilo_request_invalid' and r -> 'body' ->> 'details' = 'business_id' and r -> 'body' ->> 'code' = '422', 'an unknown key is refused by name');
  perform pg_temp.check(pg_temp.try_create(array[]::text[]) -> 'body' ->> 'details' = 'specialist_ids', 'no specialist: refused');
  perform pg_temp.check(pg_temp.try_create(array[pg_temp.id('S1')::text, pg_temp.id('S2')::text, pg_temp.id('S3')::text, pg_temp.id('S4')::text]) -> 'body' ->> 'details' = 'specialist_ids', 'four specialists: refused');
  perform pg_temp.check(pg_temp.try_create(array[pg_temp.id('S1')::text, pg_temp.id('S1')::text]) -> 'body' ->> 'details' = 'specialist_ids', 'the same specialist twice: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"case_type": "divorce"}') -> 'body' ->> 'details' = 'case_type', 'an unknown case: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"help_kind": "plumber"}') -> 'body' ->> 'details' = 'help_kind', 'an unknown kind of help: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"country_code": "Portugal"}') -> 'body' ->> 'details' = 'country_code', 'a country that is not an ISO code: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"language": "de"}') -> 'body' ->> 'details' = 'language', 'a language the app does not speak: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"mode_wanted": "phone"}') -> 'body' ->> 'details' = 'mode_wanted', 'an unknown mode: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"time_window": "tomorrow"}') -> 'body' ->> 'details' = 'time_window', 'an unknown window: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"sensitive": "yes"}') -> 'body' ->> 'details' = 'sensitive', 'sensitive is a boolean');
  perform pg_temp.check(pg_temp.try_create(s, '{"client_key": "abc"}') -> 'body' ->> 'details' = 'client_key', 'the client key is 64 hex characters');
  perform pg_temp.check(pg_temp.try_create(s, '{"card_version": "quote_request@2"}') -> 'body' ->> 'details' = 'card_version', 'an unknown card version: refused');
  perform pg_temp.check(pg_temp.try_create(s, jsonb_build_object('reasons', jsonb_build_object(pg_temp.id('S1')::text, '["best"]'::jsonb))) -> 'body' ->> 'details' = 'reasons', 'a reason that is not a code: refused');
  perform pg_temp.check(pg_temp.try_create(s, jsonb_build_object('reasons', jsonb_build_object(pg_temp.id('S4')::text, '["verified"]'::jsonb))) -> 'body' ->> 'details' = 'reasons', 'a reason for a page not asked: refused');
  -- The text: the shared fixture list of containsContactDetails.
  perform pg_temp.check(pg_temp.try_create(s, '{"brief": "Preciso de ajuda com o visto, ligue-me para +351 912 345 678 por favor."}') -> 'body' ->> 'hint' = 'panfilo_text_contact', 'a phone with spaces: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"brief": "Preciso de ajuda com o visto, o meu numero e 912345678 obrigado."}') -> 'body' ->> 'hint' = 'panfilo_text_contact', 'a phone without spaces: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"brief": "Pode transferir para PT50 0002 0123 1234 5678 9015 4 e depois falamos do visto."}') -> 'body' ->> 'hint' = 'panfilo_text_contact', 'an IBAN: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"brief": "Escreva-me para ana@example.com para falarmos do processo de visto."}') -> 'body' ->> 'hint' = 'panfilo_text_contact', 'an e-mail: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"brief": "Os detalhes do caso estao em www.x.pt, veja por favor e diga-me o preco."}') -> 'body' ->> 'hint' = 'panfilo_text_contact', 'a web address: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"title": "Visto https://x.pt agora"}') -> 'body' ->> 'details' = 'title', 'a link in the title: refused, naming the title');
  perform pg_temp.check(pg_temp.try_create(s, '{"brief": "Chamo-me Marta Silva e tenho uma proposta de emprego em Lisboa para analisar."}') -> 'body' ->> 'hint' = 'panfilo_text_contact', 'the member''s own name: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"brief": "Curto"}') -> 'body' ->> 'hint' = 'panfilo_text_contact', 'a brief under 20 characters: refused');
  perform pg_temp.check(pg_temp.try_create(s, jsonb_build_object('brief', repeat('a', 1201))) -> 'body' ->> 'hint' = 'panfilo_text_contact', 'a brief over 1200 characters: refused');
  perform pg_temp.check(pg_temp.try_create(s, '{"brief": "Um texto com um caractere de controlo \u0007 no meio da frase para testar."}') -> 'body' ->> 'hint' = 'panfilo_text_contact', 'an unclean text: refused');
end $$;
reset role;
select pg_temp.check((select count(*) from public.panfilo_requests where member_id = pg_temp.id('M1')) = 0, 'no refused request left a row');
select pg_temp.check(public.panfilo_text_ok('Vivo ha 3 anos no pais com visto D7 e paguei 80 euros pela consulta anterior em 12/03/2024, agora preciso de outra.', 20, 1200)
                 and public.panfilo_text_ok('Tenho o certificado COVID19 e o visto D7 desde 2019-2024, quero renovar.', 20, 1200),
  'years, a visa type, a price, a date and a word with digits pass');

-- The main flow: M1 asks S1, S2 and S3 to compare (R_A), and S4 for a document review (R_X).
select pg_temp.act('M1'); set local role authenticated;
do $$
declare r jsonb; req jsonb; rec jsonb;
begin
  r := pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S1'), pg_temp.id('S2'), pg_temp.id('S3')],
         jsonb_build_object('reasons', jsonb_build_object(pg_temp.id('S1')::text, '["exact_kind", "verified", "rating"]'::jsonb, pg_temp.id('S2')::text, '["exact_kind"]'::jsonb))));
  perform pg_temp.reg('R_A', pg_temp.req_of(r));
  req := r -> 'requests' -> 0;
  perform pg_temp.check((r ->> 'open_count')::integer = 1 and jsonb_array_length(r -> 'requests') = 1, 'the answer is the member''s requests with one open');
  perform pg_temp.check(pg_temp.has_keys(req, array['id', 'ref', 'status', 'title', 'brief', 'case_type', 'help_kind', 'country_code', 'language', 'mode_wanted',
                                                     'time_window', 'strategy', 'sensitive', 'created_at', 'expires_at', 'closed_at', 'recipients']),
    'a request carries every key of the contract');
  perform pg_temp.check(req ->> 'ref' ~ '^P-[A-Z0-9]{6}$' and req ->> 'status' = 'open' and req ->> 'strategy' = 'compare'
                        and (req ->> 'expires_at')::timestamptz between now() + interval '13 days 23 hours' and now() + interval '14 days',
    'a pseudonym, open, to compare, fourteen days');
  perform pg_temp.check(jsonb_array_length(req -> 'recipients') = 3, 'three recipients');
  rec := req -> 'recipients' -> 0;
  perform pg_temp.check(pg_temp.has_keys(rec, array['id', 'business_id', 'business_name', 'owner_id', 'verified', 'rank', 'reasons', 'status', 'seen_at', 'answer_due_at',
                                                     'adj_target_price', 'adj_target_minutes', 'adj_other_times', 'adj_requested_at', 'adj_answer', 'quotes'])
                        and not (rec ? 'decline_reason') and not (rec ? 'member_id'),
    'a recipient carries every key of the contract and never a reason to decline');
  perform pg_temp.check(rec ->> 'business_id' = pg_temp.id('S1')::text and (rec ->> 'rank')::integer = 1 and rec -> 'reasons' = '["exact_kind", "verified", "rating"]'::jsonb
                        and rec ->> 'status' = 'sent' and rec -> 'quotes' = '[]'::jsonb
                        and (rec ->> 'answer_due_at')::timestamptz between now() + interval '47 hours 59 minutes' and now() + interval '48 hours',
    'the first recipient is rank 1 with its reasons, sent, 48 hours to answer');
  perform pg_temp.check((req -> 'recipients' -> 2) -> 'reasons' = '[]'::jsonb and (req -> 'recipients' -> 2 ->> 'rank')::integer = 3, 'a page without reasons has none, rank 3');
  -- The replay: the same card again is the same request.
  r := pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S1'), pg_temp.id('S2'), pg_temp.id('S3')],
         jsonb_build_object('reasons', jsonb_build_object(pg_temp.id('S1')::text, '["exact_kind", "verified", "rating"]'::jsonb, pg_temp.id('S2')::text, '["exact_kind"]'::jsonb))));
  perform pg_temp.check(pg_temp.req_of(r) = pg_temp.id('R_A'), 'a replayed card answers the request it already made');
  -- A second request, a document review for S4 (S3 takes none: all or nothing, no row written).
  perform pg_temp.check(pg_temp.try_create(array[pg_temp.id('S4')::text, pg_temp.id('S3')::text], '{"case_type": "document_review"}') -> 'body' ->> 'hint' = 'panfilo_recipient_unavailable',
    'one ineligible page among those asked: 409, generic');
  r := pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S4')], '{"case_type": "document_review", "title": "Analise do contrato de trabalho", "mode_wanted": "video"}'));
  perform pg_temp.reg('R_X', pg_temp.req_of(r));
  perform pg_temp.check((r -> 'requests' -> 0 ->> 'strategy') = 'single' and (r ->> 'open_count')::integer = 2, 'one page: single; two open');
  -- Two open: a third is refused.
  perform pg_temp.check(pg_temp.try_create(array[pg_temp.id('S2')::text], '{"title": "Outro pedido para mais tarde"}') -> 'body' ->> 'hint' = 'panfilo_limit_open', 'two open requests: 409 panfilo_limit_open');
end $$;
reset role;
select pg_temp.check((select count(*) from public.panfilo_requests where member_id = pg_temp.id('M1')) = 2, 'the refused third request left no row');
-- The consent, computed by the database over what the member confirmed.
select pg_temp.check((select req.consent ->> 'content_sha256' = encode(sha256(convert_to(
                        req.title || E'\n' || req.brief || E'\n' || (select array_to_string(array_agg(r.business_id::text order by r.business_id::text), ',') from public.panfilo_request_recipients r where r.request_id = req.id)
                        || E'\n' || 'no_listed_service|lawyer|PT|any|flexible|false|pt', 'UTF8')), 'hex')
                        and req.consent ->> 'card_version' = 'quote_request@1' and req.consent ->> 'language' = 'pt'
                        and (req.consent ->> 'confirmed_at')::timestamptz <= now() and jsonb_array_length(req.consent -> 'recipients') = 3
                        from public.panfilo_requests req where req.id = pg_temp.id('R_A')),
  'the consent hashes the text, the recipients and the facts, and records the card, the language and the time');
select pg_temp.check((select count(*) from public.panfilo_request_recipients r where r.request_id = pg_temp.id('R_A') and r.member_id = pg_temp.id('M1') and r.owner_id is not null) = 3,
  'the recipients copy the member and snapshot the owner');
select pg_temp.check(pg_temp.events(pg_temp.id('R_A'), 'created') = 4, 'one created event for the request and one per recipient');
-- The notices: one per specialist, in the app only, linking the inbox, with nothing of the text.
select pg_temp.check((select count(*) = 4 and bool_and(n.email_status = 'skip' and n.status = 'pending' and n.link_path = '/dashboard?section=panfilo&view=new'
                                                         and n.business_id is not null and n.dedupe_key like 'panfilo:%:panfilo_request'
                                                         and position('Visto de trabalho' in n.title || n.content) = 0
                                                         and position('contrato de trabalho' in n.title || n.content) = 0
                                                         and position('proposta de emprego' in n.title || n.content) = 0
                                                         and position(pg_temp.id('M1')::text in n.title || n.content) = 0)
                        from public.notifications n where n.type = 'panfilo_request'),
  'one notice per recipient of the two requests, never e-mailed, to the inbox, carrying neither the title, the brief nor the member');
select pg_temp.check((select n.title like 'Novo pedido via Panfilo.ai · P-%' and n.content like 'Responda até __/__ __:__ (Europe/Lisbon)%' from public.notifications n where n.type = 'panfilo_request' and n.user_id = pg_temp.id('O1')),
  'O1 reads the pseudonym and the deadline in Portuguese');
select pg_temp.check((select n.title like 'Nouvelle demande via Panfilo.ai%' from public.notifications n where n.type = 'panfilo_request' and n.user_id = pg_temp.id('O2')), 'O2 reads it in French');
select pg_temp.act('O1'); set local role authenticated;
select pg_temp.check((select count(*) from public.notifications where type = 'panfilo_request') = 1, 'an owner sees their own notice');
reset role;
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.check((select count(*) from public.notifications where type = 'panfilo_request') = 0, 'and not another page''s');
reset role;
-- The gates: compliance pending and a blocked account cannot ask.
select pg_temp.act('MC'); set local role authenticated;
set local test.pending_compliance = 'true';
select pg_temp.check(pg_temp.try_create(array[pg_temp.id('S2')::text]) -> 'body' ->> 'hint' = 'compliance_pending', 'compliance pending: 423');
set local test.pending_compliance = 'false';
reset role;
select pg_temp.act_none();
update public.profiles set is_banned = true where id = pg_temp.id('MC');
select pg_temp.act('MC'); set local role authenticated;
select pg_temp.check(pg_temp.try_create(array[pg_temp.id('S2')::text]) -> 'body' ->> 'hint' = 'account_blocked', 'a blocked account: 403');
reset role;
select pg_temp.act_none();
update public.profiles set is_banned = false where id = pg_temp.id('MC');
-- The daily cap counts requests that were not withdrawn: M4 makes three (two expire), a fourth is
-- refused, a withdrawn one frees the place.
select pg_temp.act('M4'); set local role authenticated;
select pg_temp.reg('R_4A', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S2')], '{"title": "Primeiro pedido do dia"}'))));
select pg_temp.reg('R_4B', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S3')], '{"title": "Segundo pedido do dia"}'))));
reset role;
select pg_temp.act_none();
select public.panfilo_request_close(pg_temp.id('R_4A'), 'expired', 'system', null);
select public.panfilo_request_close(pg_temp.id('R_4B'), 'expired', 'system', null);
select pg_temp.act('M4'); set local role authenticated;
select pg_temp.reg('R_4C', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S2')], '{"title": "Terceiro pedido do dia"}'))));
select pg_temp.check(pg_temp.try_create(array[pg_temp.id('S3')::text], '{"title": "Quarto pedido do dia"}') -> 'body' ->> 'hint' = 'panfilo_limit_daily', 'three in a day: 409 panfilo_limit_daily');
select public.panfilo_request_withdraw(pg_temp.id('R_4C'));
select pg_temp.check(pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S3')], '{"title": "Quarto pedido do dia"}'))) is not null, 'a withdrawn request does not count against the day');
reset role;

-- ── MINE ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.check(public.panfilo_requests_mine(pg_temp.id('R_A'), 1) = '{"requests": [], "open_count": 0}'::jsonb, 'another member reads nothing of M1''s request');
select pg_temp.check(pg_temp.refusal(format('select public.panfilo_request_withdraw(%L)', pg_temp.id('R_A'))) -> 'body' ->> 'hint' = 'panfilo_request_unavailable', 'another member cannot withdraw it: 404');
select pg_temp.expect_hint('select public.panfilo_requests_mine(null, 21)', 'panfilo_request_invalid', '422', 'limit');
-- A4: create, withdraw, create with identical arguments: a NEW request and new recipient rows.
do $$
declare r jsonb; req1 uuid; req2 uuid; rec1 uuid; rec2 uuid;
begin
  r := pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S1')]));
  req1 := pg_temp.req_of(r);
  rec1 := (r -> 'requests' -> 0 -> 'recipients' -> 0 ->> 'id')::uuid;
  r := public.panfilo_request_withdraw(req1);
  perform pg_temp.check(r -> 'requests' -> 0 ->> 'status' = 'withdrawn' and r -> 'requests' -> 0 -> 'recipients' -> 0 ->> 'status' = 'withdrawn' and (r ->> 'open_count')::integer = 0,
    'withdrawn, the recipient with it');
  perform pg_temp.check((public.panfilo_request_withdraw(req1) -> 'requests' -> 0 ->> 'status') = 'withdrawn', 'withdrawing again changes nothing');
  r := pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S1')]));
  req2 := pg_temp.req_of(r);
  rec2 := (r -> 'requests' -> 0 -> 'recipients' -> 0 ->> 'id')::uuid;
  perform pg_temp.check(req2 <> req1 and rec2 <> rec1 and r -> 'requests' -> 0 ->> 'status' = 'open', 'after a withdrawal the same card makes a new request');
  perform pg_temp.reg('R_B', req2);
  perform pg_temp.check(jsonb_array_length(public.panfilo_requests_mine(null, 20) -> 'requests') = 2 and (public.panfilo_requests_mine(null, 1) ->> 'open_count')::integer = 1,
    'the member reads both, newest first, with one open');
  -- Both were created at this transaction's one now(): the order between them is not asserted here.
  perform pg_temp.check((select array_agg(q ->> 'id' order by q ->> 'id') from jsonb_array_elements(public.panfilo_requests_mine(null, 20) -> 'requests') q)
                        = (select array_agg(x order by x) from unnest(array[req1::text, req2::text]) x), 'both are the member''s to read');
end $$;
reset role;
select pg_temp.check(pg_temp.notices('panfilo_request_closed', 'O1') = 1, 'the specialist heard the withdrawal');

-- ── INBOX ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('O1'); set local role authenticated;
do $$
declare r jsonb; item jsonb; rec uuid;
begin
  r := public.panfilo_inbox('new');
  perform pg_temp.check(pg_temp.has_keys(r, array['view', 'items', 'next_cursor', 'counts', 'capacity']) and (r -> 'counts' ->> 'new')::integer = 2
                        and (r -> 'counts' ->> 'answered')::integer = 0 and (r -> 'capacity' ->> 'used')::integer = 3 and (r -> 'capacity' ->> 'max')::integer = 5,
    'the inbox counts two new (R_A and R_B), none answered, three of five this week (the withdrawn one counts)');
  perform pg_temp.check(jsonb_array_length(r -> 'items') = 2 and not exists (select 1 from jsonb_array_elements(r -> 'items') i
                          where i ->> 'request_ref' not in (pg_temp.ref_of(pg_temp.id('R_A')), pg_temp.ref_of(pg_temp.id('R_B')))), 'only its own two requests');
  item := (select i from jsonb_array_elements(r -> 'items') i where (i ->> 'recipient_id')::uuid = pg_temp.recipient(pg_temp.id('R_A'), 'S1'));
  perform pg_temp.check(pg_temp.has_keys(item, array['recipient_id', 'request_ref', 'status', 'case_type', 'help_kind', 'country_code', 'language', 'mode_wanted', 'time_window',
                                                      'comparison', 'sensitive', 'title', 'created_at', 'answer_due_at', 'seen_at', 'answered_at', 'closed_at', 'adj', 'quote'])
                        and (item ->> 'comparison')::boolean and item ->> 'status' = 'sent' and item -> 'adj' = 'null'::jsonb and item -> 'quote' = 'null'::jsonb
                        and not (item ? 'brief') and not (item ? 'member_id') and not (item ? 'name') and not (item ? 'avatar_url') and not (item ? 'owner_id')
                        and position(pg_temp.id('M1')::text in r::text) = 0 and position('Marta' in r::text) = 0,
    'an item says the case and that others were asked, and nothing about the member: no id, name, photo or brief');
  perform pg_temp.check(public.panfilo_inbox('answered') -> 'items' = '[]'::jsonb
                        and (select count(*) = 1 and bool_and(i ->> 'status' = 'withdrawn') from jsonb_array_elements(public.panfilo_inbox('archive') -> 'items') i),
    'nothing answered yet; the archive holds the request M2 withdrew');
  -- Closed, it stays without the member's words, even opened: what the closing notice tells the specialist.
  item := (select i from jsonb_array_elements(public.panfilo_inbox('archive') -> 'items') i);
  perform pg_temp.check(item ->> 'status' = 'withdrawn' and item -> 'title' = 'null'::jsonb, 'the archive keeps the withdrawn request without its title');
  item := public.panfilo_request_open((item ->> 'recipient_id')::uuid);
  perform pg_temp.check(item ->> 'status' = 'withdrawn' and item -> 'title' = 'null'::jsonb and item -> 'brief' = 'null'::jsonb,
    'opening a withdrawn request gives neither its title nor its brief');
  perform pg_temp.expect_hint($q$select public.panfilo_inbox('all')$q$, 'panfilo_request_invalid', '422', 'view');
  perform pg_temp.expect_hint($q$select public.panfilo_inbox('new', 30, 'yesterday|x')$q$, 'panfilo_request_invalid', '422', 'cursor');
  -- Opening shows the brief and marks it seen, once.
  rec := pg_temp.recipient(pg_temp.id('R_A'), 'S1');
  item := public.panfilo_request_open(rec);
  perform pg_temp.check(item ->> 'status' = 'seen' and item ->> 'seen_at' is not null and item ->> 'brief' like 'Tenho uma proposta de emprego%'
                        and position(pg_temp.id('M1')::text in item::text) = 0 and not (item ? 'name'),
    'opening shows the brief and marks it seen; still nothing about the member');
  perform pg_temp.check((public.panfilo_request_open(rec) ->> 'seen_at') = (item ->> 'seen_at'), 'opening again keeps the first time');
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_request_open(%L)', pg_temp.recipient(pg_temp.id('R_A'), 'S2'))) -> 'body' ->> 'hint' = 'panfilo_request_unavailable',
    'another page''s recipient: 404');
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_request_open(%L)', gen_random_uuid())) -> 'body' ->> 'hint' = 'panfilo_request_unavailable', 'an unknown one: the same 404');
end $$;
reset role;
select pg_temp.check(pg_temp.events(pg_temp.id('R_A'), 'seen') = 1, 'seen once in the trail');
select pg_temp.act('NP'); set local role authenticated;
select pg_temp.check(pg_temp.refusal($q$select public.panfilo_inbox('new')$q$) -> 'body' ->> 'hint' = 'business_required', 'no page: 404 business_required');
reset role;
-- The cursor over 31 rows: a page of 30 and one more.
select pg_temp.act('O9'); set local role authenticated;
do $$
declare p1 jsonb; p2 jsonb;
begin
  p1 := public.panfilo_inbox('new', 30);
  perform pg_temp.check(jsonb_array_length(p1 -> 'items') = 30 and p1 ->> 'next_cursor' is not null and (p1 -> 'counts' ->> 'new')::integer = 31, '30 of 31, with a cursor');
  p2 := public.panfilo_inbox('new', 30, p1 ->> 'next_cursor');
  perform pg_temp.check(jsonb_array_length(p2 -> 'items') = 1 and p2 -> 'next_cursor' = 'null'::jsonb
                        and not exists (select 1 from jsonb_array_elements(p1 -> 'items') a join jsonb_array_elements(p2 -> 'items') b on a ->> 'recipient_id' = b ->> 'recipient_id'),
    'the second page is the last row, and no row twice');
end $$;
reset role;

-- ── SLOTS ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.act_none();
do $$
declare v uuid;
begin
  insert into public.services (business_id, title, description, status, session_minutes, price, confirmation, video_mode)
  values (pg_temp.id('S1'), 'Sessão de uma hora', 'Uma hora', 'active', 60, 0, 'manual', 'off') returning id into v;
  perform pg_temp.reg('SVC1', v);
  -- A held slot two days out at 10:00, so both generators have something to skip.
  insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes)
  values (pg_temp.id('RV'), pg_temp.id('S1'), v, 'approved', pg_temp.slot(2, '10:00'), pg_temp.slot(2, '11:00'), pg_temp.slot(2, '11:00'), 'Europe/Lisbon', 60);
end $$;
select pg_temp.check((select array_agg(c.starts_at order by c.starts_at) from public.panfilo_slot_candidates(pg_temp.id('S1'), 60, now(), now() + interval '14 days') c)
                     = (select array_agg(c.starts_at order by c.starts_at) from public.booking_slot_candidates(pg_temp.id('SVC1'), now(), now() + interval '14 days', true) c),
  'the sibling generator agrees with booking_slot_candidates for a 60-minute service over 14 days');
select pg_temp.check((select count(*) from public.panfilo_slot_candidates(pg_temp.id('S1'), 60, now(), now() + interval '14 days') c where c.starts_at = pg_temp.slot(2, '10:00')) = 0
                 and (select count(*) from public.panfilo_slot_candidates(pg_temp.id('S1'), 60, now(), now() + interval '14 days') c where c.starts_at = pg_temp.slot(2, '11:00')) = 1,
  'the held slot is skipped, the next one is free');
select pg_temp.expect_hint($q$select count(*) from public.panfilo_slot_candidates(pg_temp.id('S1'), 60, now(), now() + interval '15 days')$q$, 'panfilo_slots_range_invalid', '422');
select pg_temp.check((select count(*) from public.panfilo_slot_candidates(pg_temp.id('SN'), 60, now(), now() + interval '7 days')) = 0, 'a page without a schedule has no free time');
select pg_temp.act('O1'); set local role authenticated;
select pg_temp.check((select pg_temp.has_keys(s, array['time_zone', 'session_minutes', 'slots', 'now']) and s ->> 'time_zone' = 'Europe/Lisbon' and jsonb_array_length(s -> 'slots') > 0
                        from public.panfilo_slots(60, now(), now() + interval '7 days') s), 'the specialist reads their own free times');
select pg_temp.expect_hint($q$select public.panfilo_slots(50, now(), now() + interval '7 days')$q$, 'panfilo_quote_invalid', '422', 'duration_minutes');
reset role;

-- ── QUOTE ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('O1'); set local role authenticated;
do $$
declare rec uuid := pg_temp.recipient(pg_temp.id('R_A'), 'S1'); t timestamptz[] := array[pg_temp.slot(2, '11:00'), pg_temp.slot(2, '14:00'), pg_temp.slot(3, '10:00')]; r jsonb; q1 jsonb;
begin
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"discount": 10}')) -> 'body' ->> 'details' = 'discount', 'an unknown key is refused by name');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"price": "80"}')) -> 'body' ->> 'details' = 'price', 'a price in a string: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"price": 80.123}')) -> 'body' ->> 'details' = 'price', 'three decimals: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"price": 5000.5, "currency": "XOF"}')) -> 'body' ->> 'details' = 'price', 'XOF takes no decimals');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"price": 80, "currency": "ZZZ"}')) -> 'body' ->> 'details' = 'currency', 'an unknown currency: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"price": 80, "currency": null}')) -> 'body' ->> 'details' = 'currency', 'a price needs a currency');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"duration_minutes": 50}')) -> 'body' ->> 'details' = 'duration_minutes', 'a length off the list: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"mode": "phone"}')) -> 'body' ->> 'details' = 'mode', 'an unknown mode: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"mode": "video"}')) -> 'body' ->> 'hint' = 'booking_mode_invalid', 'video while video is closed: 422 booking_mode_invalid');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"validity_hours": 48}')) -> 'body' ->> 'details' = 'validity_hours', 'a validity off the list: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"turnaround_value": 3}')) -> 'body' ->> 'details' = 'turnaround_unit', 'a turnaround needs its unit');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"turnaround_value": 0, "turnaround_unit": "days"}')) -> 'body' ->> 'details' = 'turnaround_value', 'a turnaround of zero: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(array[t[1], t[2], t[3], pg_temp.slot(3, '11:00')])) -> 'body' ->> 'details' = 'proposed_times', 'four times: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(array[t[1], t[1]])) -> 'body' ->> 'details' = 'proposed_times', 'the same time twice: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(array[pg_temp.slot(2, '10:15')])) -> 'body' ->> 'hint' = 'panfilo_times_invalid', 'a time off the grid: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(array[pg_temp.slot(2, '08:00')])) -> 'body' ->> 'hint' = 'panfilo_times_invalid', 'a time outside the rules: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(array[pg_temp.slot(2, '10:00')])) -> 'body' ->> 'hint' = 'panfilo_times_invalid', 'a time already held in the agenda: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(array[pg_temp.slot(-1, '10:00')])) -> 'body' ->> 'hint' = 'panfilo_times_invalid', 'a time in the past: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"note": "Ligue-me para 912 345 678 antes da sessao."}')) -> 'body' ->> 'hint' = 'panfilo_note_invalid', 'a note with a phone: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, jsonb_build_object('note', repeat('n', 301)))) -> 'body' ->> 'hint' = 'panfilo_note_invalid', 'a note over 300 characters: refused');
  perform pg_temp.check(pg_temp.quotes(rec) = 0, 'nothing refused was written');
  -- Version 1.
  q1 := pg_temp.quote(rec, pg_temp.terms(t, '{"turnaround_value": 2, "turnaround_unit": "weeks", "note": "Traga o contrato e a carta da empresa."}'));
  perform pg_temp.check(q1 ->> 'status' = 'quoted' and (q1 -> 'quote' ->> 'version')::integer = 1 and (q1 -> 'quote' ->> 'price')::numeric = 80 and q1 -> 'quote' ->> 'currency' = 'EUR'
                        and (q1 -> 'quote' ->> 'price_includes_taxes')::boolean and (q1 -> 'quote' ->> 'duration_minutes')::integer = 60 and q1 -> 'quote' ->> 'time_zone' = 'Europe/Lisbon'
                        and jsonb_array_length(q1 -> 'quote' -> 'proposed_times') = 3 and (q1 -> 'quote' ->> 'turnaround_value')::integer = 2 and q1 -> 'quote' ->> 'note' like 'Traga%'
                        and (q1 -> 'quote' ->> 'valid_until')::timestamptz = pg_temp.slot(2, '11:00') - interval '240 minutes'
                        and q1 ->> 'answered_at' is not null,
    'version 1: quoted, with the frozen terms and a validity capped by the first time minus the notice');
  -- The same terms again: the proposal already made, nothing new.
  r := pg_temp.quote(rec, pg_temp.terms(t, '{"turnaround_value": 2, "turnaround_unit": "weeks", "note": "Traga o contrato e a carta da empresa."}'));
  perform pg_temp.check(r -> 'quote' ->> 'id' = q1 -> 'quote' ->> 'id' and pg_temp.quotes(rec) = 1, 'the same terms twice are one proposal');
  perform pg_temp.check(pg_temp.notices('panfilo_quote', 'M1') = 1, 'and one notice');
  -- Version 2 replaces it; a third is refused.
  r := pg_temp.quote(rec, pg_temp.terms(t, '{"price": 70}'));
  perform pg_temp.check((r -> 'quote' ->> 'version')::integer = 2 and (r -> 'quote' ->> 'price')::numeric = 70 and r -> 'quote' ->> 'status' = 'active' and pg_temp.quotes(rec) = 2,
    'version 2 replaces version 1');
  -- Version 2 sent again (a retry after a lost answer) is the proposal already made, not a refusal.
  r := pg_temp.quote(rec, pg_temp.terms(t, '{"price": 70}'));
  perform pg_temp.check((r -> 'quote' ->> 'version')::integer = 2 and pg_temp.quotes(rec) = 2 and pg_temp.notices('panfilo_quote_revised', 'M1') = 1,
    'version 2 sent again is the proposal already made: no third row, one notice');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(t, '{"price": 60}')) -> 'body' ->> 'hint' = 'panfilo_already_answered', 'a third proposal: 409 panfilo_already_answered');
  perform pg_temp.check(pg_temp.refusal(format('select pg_temp.quote(%L::uuid, %L::jsonb)', pg_temp.recipient(pg_temp.id('R_A'), 'S2'), pg_temp.terms(t))) -> 'body' ->> 'hint' = 'panfilo_request_unavailable',
    'another page''s recipient: 404');
  perform pg_temp.check((public.panfilo_inbox('answered') -> 'counts' ->> 'answered')::integer = 1 and (public.panfilo_inbox('new') -> 'counts' ->> 'new')::integer = 1, 'the inbox moved it to answered');
end $$;
reset role;
select pg_temp.check((select q.status from public.panfilo_quotes q where q.recipient_id = pg_temp.recipient(pg_temp.id('R_A'), 'S1') and q.version = 1) = 'superseded', 'version 1 is superseded');
select pg_temp.check(pg_temp.notices('panfilo_quote_revised', 'M1') = 1
                 and exists (select 1 from public.notifications n where n.type = 'panfilo_quote_revised' and n.dedupe_key like 'panfilo:%:panfilo_quote_revised:v2'
                              and n.link_path = '/my-journey?tab=overview&pedido=' || pg_temp.id('R_A')::text and n.email_status = 'skip'
                              and n.content like '70.00 EUR · 60 min%' and position('Traga' in n.title || n.content) = 0),
  'the member hears of the new proposal with its facts, never the note');
select pg_temp.check(pg_temp.events(pg_temp.id('R_A'), 'quoted') = 1 and pg_temp.events(pg_temp.id('R_A'), 'revised') = 1, 'the trail has the proposal and its revision');
-- A free proposal stores no currency; the member reads it in their own request.
select pg_temp.act('O3'); set local role authenticated;
select pg_temp.check((select r -> 'quote' ->> 'currency' is null and (r -> 'quote' ->> 'price')::numeric = 0
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_A'), 'S3'), pg_temp.terms(array[pg_temp.slot(2, '15:00')], '{"price": 0, "currency": "EUR", "panfilo_may_book": true}')) r),
  'free stores no currency');
-- What the specialist chose is the proposal: the same terms are the one made, another validity is a new
-- one, even when both give the same instant (each capped by the first time minus the notice).
select pg_temp.check((select (r -> 'quote' ->> 'version')::integer = 1 and (r -> 'quote' ->> 'validity_hours')::integer = 72
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_A'), 'S3'), pg_temp.terms(array[pg_temp.slot(2, '15:00')], '{"price": 0, "currency": "EUR", "panfilo_may_book": true}')) r),
  'the same terms are the proposal already made, which says the validity chosen');
select pg_temp.check((select (r -> 'quote' ->> 'version')::integer = 2 and (r -> 'quote' ->> 'validity_hours')::integer = 168
                        from pg_temp.quote(pg_temp.recipient(pg_temp.id('R_A'), 'S3'), pg_temp.terms(array[pg_temp.slot(2, '15:00')], '{"price": 0, "currency": "EUR", "panfilo_may_book": true, "validity_hours": 168}')) r),
  'another validity is another proposal: version 2');
reset role;
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check((select jsonb_array_length(rec -> 'quotes') = 2 and rec -> 'quotes' -> 1 ->> 'status' = 'active' and rec ->> 'status' = 'quoted'
                        from jsonb_array_elements(public.panfilo_requests_mine(pg_temp.id('R_A'), 1) -> 'requests' -> 0 -> 'recipients') rec
                       where rec ->> 'business_id' = pg_temp.id('S1')::text),
  'the member reads both versions and the recipient as quoted');
select pg_temp.check(pg_temp.notices('panfilo_quote', 'M1') = 2, 'one notice per first proposal');
reset role;
-- The gates and the budget: compliance pending and a blocked owner cannot send; sixty an hour, and
-- a refusal spends nothing.
select pg_temp.act('O4'); set local role authenticated;
set local test.pending_compliance = 'true';
select pg_temp.check(pg_temp.try_quote(pg_temp.recipient(pg_temp.id('R_X'), 'S4'), pg_temp.terms(array[pg_temp.slot(2, '11:00')])) -> 'body' ->> 'hint' = 'compliance_pending', 'compliance pending: 423');
set local test.pending_compliance = 'false';
reset role;
select pg_temp.act_none();
update public.profiles set is_banned = true where id = pg_temp.id('O4');
select pg_temp.act('O4'); set local role authenticated;
select pg_temp.check(pg_temp.try_quote(pg_temp.recipient(pg_temp.id('R_X'), 'S4'), pg_temp.terms(array[pg_temp.slot(2, '11:00')])) -> 'body' ->> 'hint' in ('account_blocked', 'panfilo_request_unavailable'),
  'a blocked owner cannot send');
reset role;
select pg_temp.act_none();
update public.profiles set is_banned = false where id = pg_temp.id('O4');
select pg_temp.spend('O4', 'panfilo.quote', 3600, 59);
select pg_temp.act('O4'); set local role authenticated;
do $$
declare rec uuid := pg_temp.recipient(pg_temp.id('R_X'), 'S4'); soon timestamptz := date_trunc('hour', now()) + interval '5 hours'; r jsonb;
begin
  -- R_X wants video: a standard proposal is refused; so is one that would expire before the member reads it.
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(array[pg_temp.slot(2, '11:00')], '{"mode": "standard"}')) -> 'body' ->> 'hint' = 'booking_mode_invalid', 'standard for a request that wants video: refused');
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(array[soon], '{"mode": "video", "bogus": 1}')) -> 'body' ->> 'details' = 'bogus', 'refused before anything is counted');
end $$;
reset role;
-- Video opens for S4 (the platform switch, as the mentoring release sets it).
select pg_temp.act_none();
insert into public.platform_settings (key, bool_value) values ('mentoring_video_bookings', true) on conflict (key) do update set bool_value = true;
select pg_temp.act('O4'); set local role authenticated;
do $$
declare rec uuid := pg_temp.recipient(pg_temp.id('R_X'), 'S4'); soon timestamptz := date_trunc('hour', now()) + interval '5 hours'; r jsonb;
begin
  perform pg_temp.check(pg_temp.try_quote(rec, pg_temp.terms(array[soon], '{"mode": "video", "validity_hours": 24}')) -> 'body' ->> 'hint' = 'panfilo_validity_invalid',
    'a first time five hours out leaves under an hour of validity: refused');
  -- The sixtieth proposal of the hour goes through (the refusals above spent nothing); the next is throttled.
  r := pg_temp.quote(rec, pg_temp.terms(array[pg_temp.slot(2, '11:00'), pg_temp.slot(2, '12:00')], '{"mode": "video", "validity_hours": 168}'));
  perform pg_temp.check(r -> 'quote' ->> 'mode' = 'video' and (r -> 'quote' ->> 'valid_until')::timestamptz = pg_temp.slot(2, '11:00') - interval '240 minutes',
    'video, and a validity of 7 days capped by the first time minus the notice');
  perform pg_temp.expect_state(format('select pg_temp.quote(%L::uuid, %L::jsonb)', rec, pg_temp.terms(array[pg_temp.slot(2, '11:00')], '{"mode": "video", "price": 90}')), '53400');
end $$;
reset role;
select pg_temp.unspend('O4', 'panfilo.quote');
-- A6: a page that lost its verification answers nothing more.
select pg_temp.act_none();
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.reg('R_7', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S7')], '{"title": "Pedido para a pagina que perde o selo"}'))));
reset role;
select pg_temp.act('O7'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_7'), 'S7'), pg_temp.terms(array[pg_temp.slot(2, '11:00')]));
reset role;
select pg_temp.act_none();
update public.business_profiles set is_verified = false where id = pg_temp.id('S7');
select pg_temp.act('O7'); set local role authenticated;
select pg_temp.check(pg_temp.try_quote(pg_temp.recipient(pg_temp.id('R_7'), 'S7'), pg_temp.terms(array[pg_temp.slot(2, '12:00')])) -> 'body' ->> 'hint' = 'panfilo_request_unavailable',
  'no longer verified: a new proposal is refused with the generic 404');
reset role;

-- ── DECLINE ────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('O2'); set local role authenticated;
do $$
declare rec uuid := pg_temp.recipient(pg_temp.id('R_A'), 'S2'); r jsonb;
begin
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_recipient_decline(%L, %L)', rec, 'mode_off')) -> 'body' ->> 'hint' = 'panfilo_decline_invalid', 'mode_off is not a reason a specialist picks');
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_recipient_decline(%L, %L)', rec, 'busy')) -> 'body' ->> 'hint' = 'panfilo_decline_invalid', 'an unknown reason: refused');
  perform pg_temp.spend('O2', 'panfilo.decline', 3600, 300);
  perform pg_temp.expect_state(format('select public.panfilo_recipient_decline(%L, %L)', rec, 'not_my_area'), '53400');
  perform pg_temp.unspend('O2', 'panfilo.decline');
  r := public.panfilo_recipient_decline(rec, 'not_my_area');
  perform pg_temp.check(r ->> 'status' = 'declined' and r ->> 'closed_at' is not null and not (r ? 'decline_reason'), 'declined; the reason is not in the answer');
  r := public.panfilo_recipient_decline(rec, 'other');
  perform pg_temp.check(r ->> 'status' = 'declined', 'declining again answers as it is');
end $$;
reset role;
select pg_temp.check((select r.decline_reason = 'not_my_area' and r.answered_at is not null from public.panfilo_request_recipients r where r.id = pg_temp.recipient(pg_temp.id('R_A'), 'S2')),
  'the first reason stays');
select pg_temp.check(pg_temp.events(pg_temp.id('R_A'), 'declined') = 1 and pg_temp.notices('panfilo_recipient_declined', 'M1') = 1, 'one decline in the trail, one neutral notice');
select pg_temp.check((select bool_and(position('continua aberto' in n.content) = 0 and position('stays open' in n.content) = 0)
                        from public.notifications n where n.type = 'panfilo_recipient_declined'),
  'a decline never says the request stays open: the last one closes it');
select pg_temp.check((select n.content not like '%not_my_area%' and position('Pagina S2' in n.title || n.content) = 0 from public.notifications n where n.type = 'panfilo_recipient_declined' and n.user_id = pg_temp.id('M1')),
  'the member reads neither the reason nor who declined');
select pg_temp.check(pg_temp.request_status(pg_temp.id('R_A')) = 'open', 'the request stays open for the others');
-- A decline with a block, the last live recipient: the request expires and the member hears it;
-- the page is absent for this member from then on, and for seven days after any decline.
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.reg('R_5', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S5')], '{"title": "Pedido a pagina com um lugar"}'))));
reset role;
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check(public.panfilo_case_candidates(array[pg_temp.id('S5')], 'no_listed_service') -> 'candidates' = '[]'::jsonb, 'a page with room for one a week, taken: absent');
reset role;
select pg_temp.act('O5'); set local role authenticated;
select pg_temp.check((public.panfilo_recipient_decline(pg_temp.recipient(pg_temp.id('R_5'), 'S5'), 'inappropriate', true) ->> 'status') = 'declined', 'declined with a block');
reset role;
select pg_temp.check(pg_temp.request_status(pg_temp.id('R_5')) = 'expired' and pg_temp.notices('panfilo_request_expired', 'M3') = 1, 'the last decline expires the request and the member hears it');
select pg_temp.check(exists (select 1 from public.panfilo_member_blocks b where b.business_id = pg_temp.id('S5') and b.member_id = pg_temp.id('M3')), 'the block is written');
select pg_temp.act_none();
-- Capacity and the cooldown gone (a week passes), the block still stands; another member is fine.
select pg_temp.age(format($q$update public.panfilo_request_recipients set created_at = now() - interval '8 days', answered_at = now() - interval '8 days' where id = %L$q$, pg_temp.recipient(pg_temp.id('R_5'), 'S5')));
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.check(public.panfilo_case_candidates(array[pg_temp.id('S5')], 'no_listed_service') -> 'candidates' = '[]'::jsonb, 'blocked by the page: absent for good');
reset role;
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.panfilo_case_candidates(array[pg_temp.id('S5')], 'no_listed_service') -> 'candidates') = 1, 'the week over, the page has room again for another member');
select pg_temp.check(public.panfilo_case_candidates(array[pg_temp.id('S2')], 'no_listed_service') -> 'candidates' = '[]'::jsonb, 'declined this week: absent for this member (the cooldown)');
reset role;
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.panfilo_case_candidates(array[pg_temp.id('S2')], 'no_listed_service') -> 'candidates') = 1, 'and present for another');
reset role;
-- The report: into the staff's queue, once, never 'other', never read back by the reporter.
select pg_temp.act('O3'); set local role authenticated;
do $$
declare rec uuid := pg_temp.recipient(pg_temp.id('R_A'), 'S3');
begin
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_request_report(%L, %L)', rec, 'other')) -> 'body' ->> 'hint' = 'panfilo_report_invalid', 'other is not a reason here');
  perform pg_temp.check(pg_temp.refusal(format('select public.panfilo_request_report(%L, %L)', pg_temp.recipient(pg_temp.id('R_A'), 'S1'), 'spam')) -> 'body' ->> 'hint' = 'panfilo_request_unavailable', 'another page''s recipient: 404');
  perform pg_temp.spend('O3', 'panfilo.report', 86400, 20);
  perform pg_temp.expect_state(format('select public.panfilo_request_report(%L, %L)', rec, 'spam'), '53400');
  perform pg_temp.unspend('O3', 'panfilo.report');
  perform public.panfilo_request_report(rec, 'spam');
  perform public.panfilo_request_report(rec, 'fraud');
  perform pg_temp.check((select count(*) from public.reports) = 0, 'the reporter reads nothing back');
end $$;
reset role;
select pg_temp.check((select count(*) = 1 and bool_and(r.reporter_id = pg_temp.id('O3') and r.reported_user_id = pg_temp.id('M1') and r.reason = 'spam' and r.status = 'pending')
                        from public.reports r where r.panfilo_request_id = pg_temp.id('R_A')),
  'one report, the first reason, pending, naming the member for the staff alone');
select pg_temp.check(pg_temp.events(pg_temp.id('R_A'), 'reported') = 2, 'the trail keeps both attempts');
-- Everything open at once, after switching the mode off.
select pg_temp.act('MD1'); set local role authenticated;
select pg_temp.reg('R_D1', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S10')], '{"title": "Pedido um para recusar"}'))));
reset role;
select pg_temp.act('MD2'); set local role authenticated;
select pg_temp.reg('R_D2', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S10'), pg_temp.id('S1')], '{"title": "Pedido dois para recusar"}'))));
reset role;
select pg_temp.act('O10'); set local role authenticated;
select pg_temp.spend('O10', 'panfilo.decline_open', 3600, 10);
select pg_temp.expect_state('select public.panfilo_recipients_decline_open()', '53400');
select pg_temp.unspend('O10', 'panfilo.decline_open');
select pg_temp.check(public.panfilo_recipients_decline_open() = 2, 'both open requests declined at once');
select pg_temp.check(public.panfilo_recipients_decline_open() = 0, 'nothing left to decline');
reset role;
select pg_temp.check((select bool_and(r.status = 'declined' and r.decline_reason = 'mode_off') from public.panfilo_request_recipients r where r.business_id = pg_temp.id('S10')), 'declined with the mode_off reason');
select pg_temp.check(pg_temp.request_status(pg_temp.id('R_D1')) = 'expired' and pg_temp.request_status(pg_temp.id('R_D2')) = 'open', 'the request with nobody left expired; the other stays open for S1');
select pg_temp.check(pg_temp.notices('panfilo_recipient_declined', 'MD1') = 1 and pg_temp.notices('panfilo_request_expired', 'MD1') = 1 and pg_temp.notices('panfilo_recipient_declined', 'MD2') = 1, 'each member heard');

-- ── TRANSITIONS (as postgres: the triggers bind every writer) ──────────────────────────────
select pg_temp.act_none();
select pg_temp.expect_hint(format($q$update public.panfilo_requests set member_id = %L where id = %L$q$, pg_temp.id('M2'), pg_temp.id('R_A')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_requests set consent = '{}' where id = %L$q$, pg_temp.id('R_A')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_requests set status = 'open' where id = %L$q$, pg_temp.id('R_5')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_requests set status = 'booked' where id = %L$q$, pg_temp.id('R_5')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_requests set brief = null where id = %L$q$, pg_temp.id('R_A')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_requests set brief = 'Outro texto para o pedido aberto' where id = %L$q$, pg_temp.id('R_A')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_request_recipients set business_id = %L where id = %L$q$, pg_temp.id('S4'), pg_temp.recipient(pg_temp.id('R_A'), 'S1')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_request_recipients set status = 'sent' where id = %L$q$, pg_temp.recipient(pg_temp.id('R_A'), 'S1')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_request_recipients set status = 'quoted' where id = %L$q$, pg_temp.recipient(pg_temp.id('R_A'), 'S2')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_request_recipients set decline_reason = 'other' where id = %L$q$, pg_temp.recipient(pg_temp.id('R_A'), 'S2')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_request_recipients set answer_due_at = now() where id = %L$q$, pg_temp.recipient(pg_temp.id('R_A'), 'S1')), 'panfilo_state_invalid', '409');
update public.panfilo_request_recipients set status = 'adjustment_requested', adj_target_minutes = 30, adj_requested_at = now(), answer_due_at = now() + interval '48 hours'
 where id = pg_temp.recipient(pg_temp.id('R_A'), 'S1');
select pg_temp.expect_hint(format($q$update public.panfilo_request_recipients set adj_target_minutes = 45 where id = %L$q$, pg_temp.recipient(pg_temp.id('R_A'), 'S1')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_request_recipients set adj_requested_at = null, adj_target_minutes = null where id = %L$q$, pg_temp.recipient(pg_temp.id('R_A'), 'S1')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_quotes set price = 1 where recipient_id = %L and status = 'active'$q$, pg_temp.recipient(pg_temp.id('R_A'), 'S1')), 'panfilo_state_invalid', '409');
-- The validity chosen is a term like the price: what "the same terms" and a revision read (72 here).
select pg_temp.expect_hint(format($q$update public.panfilo_quotes set validity_hours = 168 where recipient_id = %L and status = 'active'$q$, pg_temp.recipient(pg_temp.id('R_A'), 'S1')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_quotes set status = 'active' where recipient_id = %L and version = 1$q$, pg_temp.recipient(pg_temp.id('R_A'), 'S1')), 'panfilo_state_invalid', '409');
select pg_temp.expect_hint(format($q$update public.panfilo_quotes set booking_id = %L where recipient_id = %L and status = 'active'$q$, (select id from public.bookings limit 1), pg_temp.recipient(pg_temp.id('R_A'), 'S1')), 'panfilo_state_invalid', '409');
select pg_temp.expect_state('update public.panfilo_case_events set event = event', '42501');
select pg_temp.expect_state('delete from public.panfilo_case_events', '42501');
select pg_temp.expect_state('truncate public.panfilo_case_events', '42501');

-- ── HOUSEKEEPING ───────────────────────────────────────────────────────────────────────────
-- The fixtures: MH asks S6 (left unanswered) and SH3 (quoted, the proposal ages), MH3 asks SH4 (the
-- reminder), MB asks S1 and is banned; a seeded adjustment past its deadline; 501 past-due rows on
-- SB; two closed requests for retention, the older one reported.
select pg_temp.act('MH'); set local role authenticated;
select pg_temp.reg('R_H1', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S6')], '{"title": "Pedido que ninguem responde"}'))));
select pg_temp.reg('R_H3', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('SH3')], '{"title": "Pedido cuja proposta caduca"}'))));
reset role;
select pg_temp.act('MH3'); set local role authenticated;
select pg_temp.reg('R_H4', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('SH4')], '{"title": "Pedido perto do prazo"}'))));
reset role;
select pg_temp.act('MB'); set local role authenticated;
select pg_temp.reg('R_HB', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S1')], '{"title": "Pedido de quem vai ser banido"}'))));
reset role;
select pg_temp.act('OH3'); set local role authenticated;
select pg_temp.quote(pg_temp.recipient(pg_temp.id('R_H3'), 'SH3'), pg_temp.terms(array[pg_temp.slot(2, '11:00')]));
reset role;
select pg_temp.act_none();
do $$
declare i integer; hk jsonb; rec_h1 uuid; rec_h3 uuid; rec_h4 uuid; rec_h2 uuid; rec_30 uuid; rec_181 uuid; req_30 uuid; req_181 uuid; member_181 uuid;
begin
  rec_h1 := pg_temp.recipient(pg_temp.id('R_H1'), 'S6');
  rec_h3 := pg_temp.recipient(pg_temp.id('R_H3'), 'SH3');
  rec_h4 := pg_temp.recipient(pg_temp.id('R_H4'), 'SH4');
  rec_h2 := pg_temp.seed('S6', 'adjustment_requested', now() - interval '3 days', now() - interval '1 hour');
  update public.panfilo_request_recipients set adj_target_minutes = 30, adj_requested_at = now() - interval '2 days' where id = rec_h2;
  insert into public.panfilo_quotes (recipient_id, business_id, version, price, currency, price_includes_taxes, duration_minutes, mode, panfilo_may_book, proposed_times, time_zone, validity_hours, valid_until)
  values (rec_h2, pg_temp.id('S6'), 1, 50, 'EUR', true, 60, 'standard', false, array[pg_temp.slot(5, '10:00')], 'Europe/Lisbon', 72, now() + interval '2 days');
  for i in 1 .. 501 loop perform pg_temp.seed('SB', 'sent', now() - interval '3 days' - make_interval(mins => i)); end loop;
  -- The seed is volatile: taken once each, never inside a WHERE (it would seed a row per row compared).
  rec_30 := pg_temp.seed('S9', 'sent', now() - interval '40 days');
  rec_181 := pg_temp.seed('S9', 'sent', now() - interval '200 days');
  req_30 := (select r.request_id from public.panfilo_request_recipients r where r.id = rec_30);
  req_181 := (select r.request_id from public.panfilo_request_recipients r where r.id = rec_181);
  member_181 := (select req.member_id from public.panfilo_requests req where req.id = req_181);
  perform public.panfilo_request_close(req_30, 'expired', 'system', null);
  perform public.panfilo_request_close(req_181, 'expired', 'system', null);
  perform pg_temp.age(format($q$update public.panfilo_requests set closed_at = now() - interval '31 days' where id = %L$q$, req_30));
  perform pg_temp.age(format($q$update public.panfilo_requests set closed_at = now() - interval '181 days' where id = %L$q$, req_181));
  insert into public.reports (reporter_id, reported_user_id, reason, status, panfilo_request_id) values (pg_temp.id('O9'), member_181, 'spam', 'pending', req_181);
  perform pg_temp.reg('R_30', req_30); perform pg_temp.reg('R_181', req_181);
  -- Time passes: the deadline of R_H1, the validity of R_H3's proposal, R_H4 six hours from its deadline.
  perform pg_temp.age(format($q$update public.panfilo_request_recipients set answer_due_at = now() - interval '1 hour' where id = %L$q$, rec_h1));
  perform pg_temp.age(format($q$update public.panfilo_quotes set valid_until = now() - interval '1 minute' where recipient_id = %L$q$, rec_h3));
  perform pg_temp.age(format($q$update public.panfilo_request_recipients set answer_due_at = now() + interval '6 hours' where id = %L$q$, rec_h4));
  update public.profiles set is_banned = true where id = pg_temp.id('MB');

  -- 502 past-due recipients (501 on SB and R_H1) and 504 requests to close: 500 of each per run.
  hk := public.panfilo_housekeeping();
  perform pg_temp.check((hk ->> 'recipients_expired')::integer = 500 and (hk ->> 'requests_closed')::integer = 500, 'the first run takes 500 recipients and 500 requests: ' || hk::text);
  perform pg_temp.check((hk ->> 'adjustments_expired')::integer = 1 and (hk ->> 'quotes_expired')::integer = 1 and (hk ->> 'reminders')::integer = 1
                        and (hk ->> 'withdrawn')::integer = 1 and (hk ->> 'declined')::integer = 1 and (hk ->> 'redacted')::integer = 1 and (hk ->> 'deleted')::integer = 1,
    'one adjustment, one proposal, one reminder, one banned member, one page without its seal, one redaction, one deletion: ' || hk::text);
  perform pg_temp.check((select status = 'quoted' and adj_answer = 'expired' from public.panfilo_request_recipients where id = rec_h2), 'an unanswered adjustment keeps the proposal as it was');
  perform pg_temp.check((select q.status = 'expired' from public.panfilo_quotes q where q.recipient_id = rec_h3) and pg_temp.recipient_status(rec_h3) = 'expired'
                        and pg_temp.notices('panfilo_quote_expired', 'MH') = 1, 'a proposal past its validity expires with its recipient, and the member hears it');
  perform pg_temp.check(pg_temp.notices('panfilo_request_reminder', 'OH4') = 1 and pg_temp.recipient_status(rec_h4) = 'sent', 'the reminder, 12 hours before');
  perform pg_temp.check(pg_temp.request_status(pg_temp.id('R_HB')) = 'withdrawn' and pg_temp.recipient_status(pg_temp.recipient(pg_temp.id('R_HB'), 'S1')) = 'withdrawn',
    'a banned member''s request is withdrawn');
  perform pg_temp.check(pg_temp.recipient_status(pg_temp.recipient(pg_temp.id('R_7'), 'S7')) = 'declined'
                        and (select decline_reason is null from public.panfilo_request_recipients where id = pg_temp.recipient(pg_temp.id('R_7'), 'S7'))
                        and (select q.status = 'withdrawn' from public.panfilo_quotes q where q.recipient_id = pg_temp.recipient(pg_temp.id('R_7'), 'S7'))
                        and pg_temp.notices('panfilo_recipient_declined', 'M3') = 2,
    'a page that lost its seal is declined with no reason, its proposal withdrawn, the member told (after S5''s decline, the second)');
  perform pg_temp.check((select title is null and brief is null and redacted_at is not null from public.panfilo_requests where id = req_30), 'a request closed 31 days ago lost its text');
  perform pg_temp.check(not exists (select 1 from public.panfilo_requests where id = req_181) and pg_temp.events(req_181) >= 2
                        and (select panfilo_request_id is null from public.reports where reported_user_id = member_181),
    'a request closed 181 days ago is gone; its trail and the report stay');
  hk := public.panfilo_housekeeping();
  perform pg_temp.check((hk ->> 'recipients_expired')::integer = 2 and (hk ->> 'requests_closed')::integer = 4 and (hk ->> 'reminders')::integer = 0
                        and (hk ->> 'redacted')::integer = 0 and (hk ->> 'deleted')::integer = 0,
    'the second run takes what was left and writes the reminder once: ' || hk::text);
  perform pg_temp.check(pg_temp.recipient_status(rec_h1) = 'expired' and pg_temp.request_status(pg_temp.id('R_H1')) = 'expired' and pg_temp.request_status(pg_temp.id('R_H3')) = 'expired'
                        and pg_temp.request_status(pg_temp.id('R_7')) = 'expired' and pg_temp.notices('panfilo_request_expired', 'MH') = 2,
    'past its deadline the recipient expires, the requests with nobody left close, and the member hears of both');
  perform pg_temp.check(not exists (select 1 from public.panfilo_request_recipients r where r.status in ('sent', 'seen') and r.answer_due_at < now()), 'no past-due recipient is left');
  hk := public.panfilo_housekeeping();
  perform pg_temp.check((hk ->> 'recipients_expired')::integer = 0 and (hk ->> 'quotes_expired')::integer = 0 and (hk ->> 'requests_closed')::integer = 0
                        and (hk ->> 'withdrawn')::integer = 0 and (hk ->> 'declined')::integer = 0 and (hk ->> 'redacted')::integer = 0 and (hk ->> 'deleted')::integer = 0,
    'the third run finds nothing: ' || hk::text);
end $$;
-- M3's export says what happened to the request (it expired), never why one specialist left it
-- (S7's page lost its seal): the system's step on one recipient stays out.
select pg_temp.act('M3'); set local role authenticated;
select pg_temp.check((select position('page_closed' in x::text) = 0
                             and not exists (select 1 from jsonb_array_elements(x -> 'events') e where e ->> 'actor_kind' = 'system' and e ->> 'event' = 'declined')
                             and exists (select 1 from jsonb_array_elements(x -> 'events') e where e ->> 'actor_kind' = 'system' and e ->> 'event' = 'expired')
                        from public.panfilo_requests_export_mine() x),
  'the export keeps the request''s expiry and leaves out the page closure behind one specialist''s exit');
reset role;

-- ── DELETION ───────────────────────────────────────────────────────────────────────────────
select pg_temp.act('MX'); set local role authenticated;
select pg_temp.reg('R_MX', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S2')], '{"title": "Pedido de quem apaga a conta"}'))));
reset role;
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.reg('R_SD', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('SD')], '{"title": "Pedido a pagina que vai ser apagada"}'))));
reset role;
select pg_temp.act_none();
-- The shim's profiles.id does not cascade from auth.users (production's does): the profile goes first.
delete from public.profiles where id = pg_temp.id('MX');
delete from auth.users where id = pg_temp.id('MX');
select pg_temp.check(not exists (select 1 from public.panfilo_requests where id = pg_temp.id('R_MX')) and pg_temp.events(pg_temp.id('R_MX')) = 2,
  'deleting a member deletes their requests and keeps the trail');
delete from public.availability_rules where business_id = pg_temp.id('SD');
delete from public.business_profiles where id = pg_temp.id('SD');
select pg_temp.check(not exists (select 1 from public.panfilo_request_recipients where business_id = pg_temp.id('SD')) and pg_temp.events(pg_temp.id('R_SD')) = 2
                 and pg_temp.request_status(pg_temp.id('R_SD')) = 'open',
  'deleting a page deletes what it received and keeps the trail; housekeeping closes the request');

-- ── GDPR ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('ME'); set local role authenticated;
do $$
declare x jsonb; r jsonb;
begin
  perform pg_temp.reg('R_E1', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S2')], '{"title": "Pedido aberto a exportar"}'))));
  perform pg_temp.reg('R_E2', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S3')], '{"title": "Pedido retirado a exportar"}'))));
  perform public.panfilo_request_withdraw(pg_temp.id('R_E2'));
  x := public.panfilo_requests_export_mine();
  perform pg_temp.check(jsonb_array_length(x -> 'requests') = 2 and jsonb_array_length(x -> 'events') >= 4
                        and not exists (select 1 from jsonb_array_elements(x -> 'requests') q where (q ->> 'id')::uuid not in (pg_temp.id('R_E1'), pg_temp.id('R_E2')))
                        and not exists (select 1 from jsonb_array_elements(x -> 'requests') q, jsonb_array_elements(q -> 'recipients') rc where rc ? 'owner_id')
                        and not exists (select 1 from jsonb_array_elements(x -> 'events') e where e ->> 'actor_kind' = 'specialist'),
    'the export carries the member''s two requests, the specialists'' public names only, and the member''s own steps');
  r := public.panfilo_requests_erase_mine();
  perform pg_temp.check(r = '{"deleted": 2, "redacted": 0, "withdrawn": 1}'::jsonb, 'erasure withdraws the open one and deletes both: ' || r::text);
  perform pg_temp.check(public.panfilo_requests_mine(null, 20) -> 'requests' = '[]'::jsonb, 'nothing is left to read');
  perform pg_temp.check(public.panfilo_requests_erase_mine() = '{"deleted": 0, "redacted": 0, "withdrawn": 0}'::jsonb, 'erasing again finds nothing');
end $$;
reset role;
select pg_temp.check(pg_temp.events(pg_temp.id('R_E1'), 'erased') = 1 and pg_temp.events(pg_temp.id('R_E1'), 'withdrawn') = 2,
  'the trail keeps the withdrawal (the request and its recipient) and the erasure');

-- ── OPEN NOTICE ────────────────────────────────────────────────────────────────────────────
select pg_temp.act_none();
do $$
declare n integer; expected integer;
begin
  select count(*) into expected from public.business_profiles bp
   where bp.status = 'active' and coalesce(bp.is_verified, false) and bp.owner_id is not null and not public.business_account_blocked(bp.owner_id);
  perform pg_temp.expect_state($q$select public.panfilo_mode_open_queue(now() - interval '1 day')$q$, '22023');
  n := public.panfilo_mode_open_queue(now());
  perform pg_temp.check(n = expected and n >= 15, 'one notice per verified active page whose owner is not blocked: ' || n || ' of ' || expected);
  perform pg_temp.check(not exists (select 1 from public.notifications where type = 'panfilo_mode_open' and business_id in (pg_temp.id('SU'), pg_temp.id('S7'))), 'an unverified page gets none');
  perform pg_temp.check((select bool_and(email_status = 'skip' and link_path = '/dashboard?section=panfilo' and dedupe_key = 'panfilo_mode_open:' || business_id::text and scheduled_for <= now())
                           from public.notifications where type = 'panfilo_mode_open'), 'never e-mailed, linking the section, once per page');
  perform pg_temp.check((select title from public.notifications where type = 'panfilo_mode_open' and user_id = pg_temp.id('O2')) like 'Les demandes%', 'O2 reads it in French');
  perform pg_temp.check(public.panfilo_mode_open_queue(now()) = 0, 'a second run adds nothing');
end $$;

select 'ALL PANFILO NEGOTIATION TESTS PASSED';
do $$ begin raise notice 'ALL PANFILO NEGOTIATION TESTS PASSED'; end $$;
rollback;
