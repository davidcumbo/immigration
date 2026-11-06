-- Services & scheduling v2 — the rules of 20261017130000_services_scheduling_v2.sql, as executable
-- checks (spec §1.13 and Appendix A). Runs in BEGIN ... ROLLBACK on a DISPOSABLE database
-- (supabase/tests/run_platform_db_tests.sh). Notifications are checked in
-- scheduling_v2_notifications.sql.
--
--   ACL        every new and rewritten function: security mode, volatility, ACL (A.2), the table grants
--   SERVICES   save and remove rules, moderation (owner decisions 5 and 6, A2), video mode while closed (A3)
--   WEEK       one weekly schedule: validation, limits, the production seed shape, conflicts, re-anchor
--   SLOTS      generation: rules, step, session fit, notice, horizon, time off, buffer, holds, DST
--   BOOKINGS   create, decide, cancel, list, menu, the per-customer caps and the refusal hints
--   STATE      the transition trigger, the exclusion constraint, deletes, housekeeping, load bounds
--   HUB        the payloads of §1.10
--   VISIBILITY the predicates every public reader states itself (A13)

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
-- No JWT: the trusted server-side path, where the moderation and rate-limit triggers step aside.
create function pg_temp.act_none() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.day(p_name text) returns date language sql as $$ select current_setting('test.' || p_name)::date $$;
create function pg_temp.at_local(p_day date, p_hhmm text, p_tz text default 'Europe/Lisbon') returns timestamptz language sql as $$
  select (p_day + p_hhmm::time) at time zone p_tz
$$;
create function pg_temp.this_monday() returns date language sql stable as $$
  select date_trunc('week', now() at time zone 'UTC')::date
$$;
create function pg_temp.reg(p_name text, p_id uuid) returns void language plpgsql as $$
begin perform set_config('test.' || p_name, p_id::text, false); end $$;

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
create function pg_temp.expect_any_error(p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED AN ERROR for: %', p_sql;
exception when others then
  if sqlerrm like 'EXPECTED AN ERROR%' then raise; end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.grantees(p_oid oid) returns text[] language sql stable as $$
  select array_agg(distinct coalesce(r.rolname, 'public') order by coalesce(r.rolname, 'public'))
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    left join pg_roles r on r.oid = a.grantee
   where p.oid = p_oid and a.privilege_type = 'EXECUTE'
$$;
-- One function against Appendix A.2: security mode, volatility (null = not pinned), the EXECUTE grantees,
-- and for a new definer function a pinned search_path.
create function pg_temp.fn_is(p_sig text, p_definer boolean, p_grantees text[], p_path boolean, p_vol text) returns void language plpgsql as $$
declare v_oid oid; v_def boolean; v_vol text; v_acl text[]; v_path boolean;
begin
  v_oid := to_regprocedure(p_sig)::oid;
  if v_oid is null then raise exception 'MISSING FUNCTION %', p_sig; end if;
  select p.prosecdef, p.provolatile::text, pg_temp.grantees(p.oid),
         exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%pg_catalog%')
    into v_def, v_vol, v_acl, v_path
    from pg_proc p where p.oid = v_oid;
  if v_def is distinct from p_definer then raise exception 'SECURITY of % is definer=% wanted %', p_sig, v_def, p_definer; end if;
  if p_vol is not null and v_vol is distinct from p_vol then raise exception 'VOLATILITY of % is % wanted %', p_sig, v_vol, p_vol; end if;
  if v_acl is distinct from p_grantees then raise exception 'ACL of % is % wanted %', p_sig, v_acl, p_grantees; end if;
  if p_path and v_path is not true then raise exception 'SEARCH_PATH of % is not pinned', p_sig; end if;
end $$;
create function pg_temp.has_keys(p jsonb, p_keys text[]) returns boolean language sql immutable as $$
  select jsonb_typeof(p) = 'object' and not exists (select 1 from unnest(p_keys) k where not (p ? k))
$$;

-- Fixture makers. They run as postgres, so they take the trusted path (no JWT, no triggers that
-- check the caller), exactly as a migration or the service role would.
create function pg_temp.usr(p_key text, p_banned boolean default false, p_role text default 'user') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid(); v_mail text;
begin
  v_mail := lower(p_key) || '-' || left(v::text, 8) || '@sched-test.invalid';
  insert into auth.users (id, email) values (v, v_mail);
  insert into public.profiles (id, full_name, email, is_banned, role) values (v, 'Utilizador ' || p_key, v_mail, p_banned, p_role);
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
create function pg_temp.biz(p_key text, p_owner text, p_status text, p_tz text, p_rules text default 'day', p_categories text[] default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.business_profiles (owner_id, name, business_name, status, timezone, categories)
  values (case when p_owner is null then null else pg_temp.id(p_owner) end, 'Negócio ' || p_key, 'Negócio ' || p_key, p_status, p_tz, p_categories)
  returning id into v;
  perform pg_temp.reg(p_key, v);
  if p_rules = 'day' then
    insert into public.availability_rules (business_id, weekday, start_minute, end_minute) select v, d, 540, 1080 from generate_series(1, 7) d;
  elsif p_rules = 'full' then
    insert into public.availability_rules (business_id, weekday, start_minute, end_minute) select v, d, 0, 1440 from generate_series(1, 7) d;
  elsif p_rules = 'split' then
    insert into public.availability_rules (business_id, weekday, start_minute, end_minute)
      select v, d, m.s, m.e from generate_series(1, 7) d cross join (values (0, 240), (540, 1080)) m(s, e);
  end if;
  return v;
end $$;
create function pg_temp.svc(p_key text, p_biz text, p_title text, p_status text default 'active', p_minutes integer default 60,
  p_price numeric default 0, p_currency text default null, p_conf text default 'manual', p_video text default 'off',
  p_paused boolean default false, p_archived boolean default false, p_admin text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.services (business_id, title, description, status, session_minutes, price, currency, confirmation, video_mode, paused, archived_at, admin_message)
  values (pg_temp.id(p_biz), p_title, 'Descrição de ' || p_key, p_status, p_minutes, p_price, p_currency, p_conf, p_video, p_paused,
          case when p_archived then now() else null end, p_admin)
  returning id into v;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
create function pg_temp.mk_booking(p_key text, p_user text, p_biz text, p_svc text, p_status text, p_starts timestamptz,
  p_minutes integer default 60, p_tz text default 'Europe/Lisbon', p_price numeric default null, p_currency text default null,
  p_zone_assumed boolean default false) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone,
                               duration_minutes, price, currency, zone_assumed, decided_at)
  values (pg_temp.id(p_user), pg_temp.id(p_biz), case when p_svc is null then null else pg_temp.id(p_svc) end, p_status,
          p_starts, p_starts + make_interval(mins => p_minutes), p_starts + make_interval(mins => p_minutes), p_tz,
          p_minutes, p_price, p_currency, p_zone_assumed,
          case when p_status in ('approved', 'rejected', 'completed') then p_starts - interval '3 days' else null end)
  returning id into v;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;

-- The customer's and specialist's RPCs, one wrapper each. The service keys are the fixtures' names.
create function pg_temp.book(p_service text, p_day date, p_hhmm text, p_mode text default 'standard', p_note text default null, p_tz text default null)
returns jsonb language sql as $$
  select public.booking_create(pg_temp.id(p_service), pg_temp.at_local(p_day, p_hhmm), p_mode, p_note, p_tz)
$$;
create function pg_temp.book_at(p_service text, p_starts timestamptz, p_mode text default 'standard', p_note text default null, p_tz text default null)
returns jsonb language sql as $$
  select public.booking_create(pg_temp.id(p_service), p_starts, p_mode, p_note, p_tz)
$$;
create function pg_temp.decide(p_booking text, p_decision text, p_reason text default null) returns jsonb language sql as $$
  select public.booking_decide(pg_temp.id(p_booking), p_decision, p_reason)
$$;
create function pg_temp.cancel(p_booking text, p_reason text default null) returns jsonb language sql as $$
  select public.booking_cancel(pg_temp.id(p_booking), p_reason)
$$;
create function pg_temp.save_service(p_payload jsonb, p_service text default null) returns jsonb language sql as $$
  select public.service_save(p_payload, case when p_service is null then null else pg_temp.id(p_service) end)
$$;
create function pg_temp.remove_service(p_service text) returns jsonb language sql as $$
  select public.service_remove(pg_temp.id(p_service))
$$;
create function pg_temp.menu(p_business text) returns jsonb language sql as $$
  select public.booking_menu(pg_temp.id(p_business))
$$;
create function pg_temp.list_bookings(p_as text, p_scope text, p_limit integer default null, p_cursor text default null, p_counterpart text default null)
returns jsonb language sql as $$
  select public.booking_list(p_as, p_scope, p_limit, p_cursor, case when p_counterpart is null then null else pg_temp.id(p_counterpart) end)
$$;
-- The availability payload, built from the week of 09:00–18:00 unless the caller replaces a part.
create function pg_temp.week_rules() returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('weekday', d, 'start_minute', 540, 'end_minute', 1080) order by d) from generate_series(1, 7) d
$$;
create function pg_temp.avail_with(p_tz text, p_rules jsonb default null, p_time_off jsonb default '[]', p_settings jsonb default null)
returns jsonb language sql as $$
  select jsonb_build_object(
    'time_zone', p_tz,
    'settings', coalesce(p_settings, jsonb_build_object('min_notice_minutes', 240, 'max_advance_days', 90, 'buffer_minutes', 0, 'slot_step_minutes', 30)),
    'rules', coalesce(p_rules, pg_temp.week_rules()),
    'time_off', p_time_off)
$$;
create function pg_temp.save_avail(p_payload jsonb) returns jsonb language plpgsql as $$
declare r jsonb; begin select public.availability_save(p_payload) into r; return r; end $$;
create function pg_temp.candidates(p_service text, p_from timestamptz, p_to timestamptz, p_check boolean default true, p_now timestamptz default now())
returns setof timestamptz language sql stable as $$
  select c.starts_at from public.booking_slot_candidates(pg_temp.id(p_service), p_from, p_to, p_check, p_now) c
$$;
create function pg_temp.slots_shared(p_service text, p_week date) returns jsonb language sql stable as $$
  select public.booking_slots_shared(pg_temp.id(p_service), p_week)
$$;

-- ── fixtures (postgres, trusted path) ──────────────────────────────────────────────────────
do $$
declare
  n text;
  i integer;
begin
  -- Anchors in the business zone: D1 is three days after today in Lisbon, so every slot is inside the
  -- notice and the horizon whatever day the suite runs.
  perform set_config('test.D1', ((now() at time zone 'Europe/Lisbon')::date + 3)::text, false);
  perform set_config('test.D2', ((now() at time zone 'Europe/Lisbon')::date + 4)::text, false);
  perform set_config('test.D3', ((now() at time zone 'Europe/Lisbon')::date + 5)::text, false);
  -- A customer id that exists nowhere, for the 404 answers about unknown services.
  perform pg_temp.reg('NOSUCH', gen_random_uuid());

  -- Customers and staff. BL is blocked by the owner of B, BM has blocked that owner, BAN is banned.
  -- AD is an administrator, AP holds the 'approvals' permission and owns BAP.
  perform pg_temp.usr('C1'); perform pg_temp.usr('C2'); perform pg_temp.usr('C3'); perform pg_temp.usr('C4'); perform pg_temp.usr('C5');
  perform pg_temp.usr('BL'); perform pg_temp.usr('BM'); perform pg_temp.usr('BAN', true);
  perform pg_temp.usr('ST');
  perform pg_temp.usr('AD', false, 'admin');
  perform pg_temp.usr('AP');
  insert into public.workers (id, permissions, is_active) values (pg_temp.id('AP'), '["approvals"]'::jsonb, true);
  -- Owners, one business each (business_profiles_one_per_owner).
  foreach n in array array['OW', 'OW2', 'OX', 'OD', 'ON', 'OU', 'OZ', 'OSRC', 'OSUB', 'OH', 'OL', 'OR', 'OC', 'OAX', 'OS', 'OSET'] loop
    perform pg_temp.usr(n);
  end loop;
  perform pg_temp.usr('OB', true);
  insert into public.user_blocks (blocker_id, blocked_id, kind)
  values (pg_temp.id('OW'), pg_temp.id('BL'), 'block'), (pg_temp.id('BM'), pg_temp.id('OW'), 'block');

  perform pg_temp.biz('B', 'OW', 'active', 'Europe/Lisbon');
  perform pg_temp.biz('B2', 'OW2', 'active', 'Europe/Lisbon');
  perform pg_temp.biz('BX', 'OX', 'active', 'Africa/Luanda');
  perform pg_temp.biz('BD', 'OD', 'active', 'Europe/Lisbon', 'split');
  perform pg_temp.biz('BN', 'ON', 'active', null);
  perform pg_temp.biz('BU', 'OU', 'pending', 'Europe/Lisbon');
  perform pg_temp.biz('BB', 'OB', 'active', 'Europe/Lisbon');
  perform pg_temp.biz('BOWN', null, 'active', 'Europe/Lisbon');
  perform pg_temp.biz('BZ', 'OZ', 'active', null, 'none');
  perform pg_temp.biz('BAP', 'AP', 'active', 'Europe/Lisbon');
  perform pg_temp.biz('BSRC', 'OSRC', 'active', 'Europe/Lisbon', 'day', array['lawyer']);
  perform pg_temp.biz('BSUB', 'OSUB', 'active', 'Europe/Lisbon', 'day', array['lawyer']);
  perform pg_temp.biz('BH', 'OH', 'active', 'Europe/Lisbon');
  perform pg_temp.biz('BL15', 'OL', 'active', 'Europe/Lisbon', 'full');
  perform pg_temp.biz('BR', 'OR', 'active', null, 'none');
  perform pg_temp.biz('BC', 'OC', 'active', 'Europe/Lisbon');
  perform pg_temp.biz('BDEL', 'OAX', 'active', 'Europe/Lisbon');
  perform pg_temp.biz('BS', 'OS', 'active', 'Europe/Lisbon', 'none');
  perform pg_temp.biz('BSET', 'OSET', 'active', 'Europe/Lisbon');
  insert into public.booking_settings (business_id, min_notice_minutes, max_advance_days, buffer_minutes, slot_step_minutes)
  values (pg_temp.id('BSET'), 60, 30, 30, 60), (pg_temp.id('BL15'), 240, 90, 0, 15);
  perform pg_temp.svc('SSET', 'BSET', 'Sessão de passo');
  perform pg_temp.svc('SSET240', 'BSET', 'Sessão longa de passo', 'active', 240);

  -- The main business B: services of every kind the booking rules read.
  perform pg_temp.svc('SA', 'B', 'Sessão de orientação');
  perform pg_temp.svc('SAUTO', 'B', 'Consulta automática', 'active', 60, 49.90, 'EUR', 'auto');
  perform pg_temp.svc('SOPT', 'B', 'Mentoria opcional', 'active', 60, 0, null, 'manual', 'optional');
  perform pg_temp.svc('SONLY', 'B', 'Mentoria só vídeo', 'active', 60, 0, null, 'manual', 'only');
  perform pg_temp.svc('SLONG', 'B', 'Sessão longa', 'active', 240);
  perform pg_temp.svc('SPAUS', 'B', 'Pausado', 'active', 60, 0, null, 'manual', 'off', true);
  perform pg_temp.svc('SPEND', 'B', 'Por aprovar', 'pending');
  perform pg_temp.svc('SREJ', 'B', 'Recusado', 'rejected', 60, 0, null, 'manual', 'off', false, false, 'Falta o preço');
  perform pg_temp.svc('SARC', 'B', 'Arquivado', 'active', 60, 0, null, 'manual', 'off', true, true);
  perform pg_temp.svc('SB2', 'B2', 'Outra sessão');
  perform pg_temp.svc('SX', 'BX', 'Sessão Luanda');
  perform pg_temp.svc('SD', 'BD', 'Sessão Lisboa');
  perform pg_temp.svc('SN', 'BN', 'Sem fuso');
  perform pg_temp.svc('SU', 'BU', 'Por publicar');
  perform pg_temp.svc('SBB', 'BB', 'Dono bloqueado');
  perform pg_temp.svc('SOWN', 'BOWN', 'Órfão');
  perform pg_temp.svc('SZ', 'BZ', 'Antigo');
  perform pg_temp.svc('SAP', 'BAP', 'Do revisor');
  perform pg_temp.svc('SAPR', 'BAP', 'Do revisor recusado', 'rejected');
  perform pg_temp.svc('SRC_OK', 'BSRC', 'Fonte ativa');
  perform pg_temp.svc('SRC_PAUSED', 'BSRC', 'Fonte pausada', 'active', 60, 0, null, 'manual', 'off', true);
  perform pg_temp.svc('SRC_ARC', 'BSRC', 'Fonte arquivada', 'active', 60, 0, null, 'manual', 'off', true, true);
  perform pg_temp.svc('SSUB', 'BSUB', 'Assunto');
  perform pg_temp.svc('SH', 'BH', 'Histórico');
  perform pg_temp.svc('S15', 'BL15', 'Quinze', 'active', 15);
  perform pg_temp.svc('SBR', 'BR', 'Disponibilidade');
  perform pg_temp.svc('SC', 'BC', 'Arquivo');
  perform pg_temp.svc('SDEL', 'BDEL', 'Apagar');
  perform pg_temp.svc('SV_ACT', 'BS', 'Título ativo', 'active', 60, 49.90, 'EUR');
  perform pg_temp.svc('SV_REJ', 'BS', 'Recusado para corrigir', 'rejected', 60, 0, null, 'manual', 'off', false, false, 'Falta o preço');
  perform pg_temp.svc('SV_ARC', 'BS', 'Arquivo do negócio', 'active', 60, 0, null, 'manual', 'off', true, true);
  perform pg_temp.svc('SV_PEND', 'BS', 'Pendente', 'pending');
  perform pg_temp.svc('SV_OLD', 'BS', 'Usado no passado');
  perform pg_temp.svc('SV_UPC', 'BS', 'Com marcações futuras');
  perform pg_temp.svc('SV_ACT3', 'BS', 'Descrição a mudar');
  perform pg_temp.svc('SV_REJ2', 'BS', 'Recusado com o preço', 'rejected', 60, 0, null, 'manual', 'off', false, false, 'Falta o preço');

  -- Booking settings default to the table defaults for every business not listed above.
  -- The zone-less re-anchor fixture (BZ) starts with a legacy booking whose zone was only assumed.
  perform pg_temp.mk_booking('BZ_B1', 'C2', 'BZ', 'SZ', 'pending', timestamp '2099-07-10 10:00' at time zone 'UTC', 60, 'UTC', null, null, true);

  -- Fixtures for the booking tests on B (pending, approved, past and completed requests).
  perform pg_temp.mk_booking('F_EXP', 'C2', 'B', 'SA', 'pending', now() - interval '2 hours');
  perform pg_temp.mk_booking('F_BM', 'BM', 'B', 'SA', 'pending', pg_temp.at_local(pg_temp.day('D3'), '15:00'));
  perform pg_temp.mk_booking('F_BAN', 'BAN', 'B', 'SA', 'pending', pg_temp.at_local(pg_temp.day('D3'), '16:00'));
  -- Requests held by C5, so that C2 keeps room under the per-customer cap of three (step 7 of booking_create).
  perform pg_temp.mk_booking('F_OK', 'C5', 'B', 'SA', 'pending', pg_temp.at_local(pg_temp.day('D3'), '09:00'));
  perform pg_temp.mk_booking('F_C2A', 'C2', 'B', 'SA', 'approved', pg_temp.at_local(pg_temp.day('D3'), '10:00'));
  perform pg_temp.mk_booking('F_C2B', 'C2', 'B', 'SA', 'approved', pg_temp.at_local(pg_temp.day('D3'), '17:00'));
  perform pg_temp.mk_booking('F_PAST', 'C2', 'B', 'SA', 'approved', now() - interval '3 hours');
  perform pg_temp.mk_booking('F_PEND_SPEC', 'C5', 'B', 'SA', 'pending', pg_temp.at_local(pg_temp.day('D3'), '13:00'));
  perform pg_temp.mk_booking('F_DONE', 'C2', 'B', 'SAUTO', 'completed', now() - interval '5 hours', 60, 'Europe/Lisbon', 49.90, 'EUR');
  perform pg_temp.mk_booking('F_FREE', 'C2', 'B', 'SA', 'completed', now() - interval '6 hours', 60, 'Europe/Lisbon', 0, null);
  perform pg_temp.mk_booking('F_TRANS', 'C5', 'B', 'SA', 'pending', pg_temp.at_local(pg_temp.day('D3'), '11:30'));
  perform pg_temp.mk_booking('F_BB', 'C2', 'BB', 'SBB', 'pending', pg_temp.at_local(pg_temp.day('D1'), '10:00'));
  perform pg_temp.mk_booking('F_OWNLESS_P', 'C2', 'BOWN', 'SOWN', 'pending', pg_temp.at_local(pg_temp.day('D3'), '10:00'));
  perform pg_temp.mk_booking('F_OWNLESS_A', 'C2', 'BOWN', 'SOWN', 'approved', pg_temp.at_local(pg_temp.day('D3'), '12:00'));
  -- Housekeeping: a finished appointment, one that has not finished yet, and 520 requests that
  -- expired long ago, so the bound of 500 per run is exercised.
  perform pg_temp.mk_booking('F_HDONE', 'C2', 'BH', 'SH', 'approved', now() - interval '3 hours');
  perform pg_temp.mk_booking('F_HNOT', 'C2', 'BH', 'SH', 'approved', now() - interval '70 minutes');
  for i in 1 .. 520 loop
    perform pg_temp.mk_booking('F_H' || i, 'C2', 'BH', 'SH', 'pending', now() - interval '2 days' - make_interval(hours => i));
  end loop;
  -- Services of BS with a past booking (archived on removal), upcoming bookings (refusal with a count).
  perform pg_temp.mk_booking('F_OLD', 'C2', 'BS', 'SV_OLD', 'completed', now() - interval '4 hours');
  perform pg_temp.mk_booking('F_UPC_A', 'C2', 'BS', 'SV_UPC', 'approved', pg_temp.at_local(pg_temp.day('D3'), '10:00'));
  perform pg_temp.mk_booking('F_UPC_P', 'C2', 'BS', 'SV_UPC', 'pending', pg_temp.at_local(pg_temp.day('D3'), '11:00'));
  -- Business BDEL: a booking on its service, deleted with the business.
  perform pg_temp.mk_booking('F_DEL', 'C2', 'BDEL', 'SDEL', 'approved', pg_temp.at_local(pg_temp.day('D3'), '10:00'));
end $$;

-- ── GRANTS AND ACL (A.2) ───────────────────────────────────────────────────────────────────
do $$
declare
  r record;
  g_client text[] := array['authenticated', 'postgres', 'service_role'];
  g_service text[] := array['postgres', 'service_role'];
begin
  for r in select * from (values
    -- client RPCs
    ('public.booking_menu(uuid)', 's', 'client', true, true),
    ('public.booking_create(uuid,timestamptz,text,text,text)', 'v', 'client', true, true),
    ('public.booking_decide(uuid,text,text)', 'v', 'client', true, true),
    ('public.booking_cancel(uuid,text)', 'v', 'client', true, true),
    ('public.booking_list(text,text,integer,text,uuid)', 's', 'client', true, true),
    ('public.service_list_mine()', 's', 'client', true, true),
    ('public.service_save(jsonb,uuid)', 'v', 'client', true, true),
    ('public.service_remove(uuid)', 'v', 'client', true, true),
    ('public.availability_get()', 's', 'client', true, true),
    ('public.availability_save(jsonb)', 'v', 'client', true, true),
    -- service-role RPCs
    ('public.booking_slots_shared(uuid,date)', 's', 'service', true, true),
    ('public.booking_housekeeping()', 'v', 'service', true, true),
    -- internal functions
    ('public.booking_slot_candidates(uuid,timestamptz,timestamptz,boolean,timestamptz)', 's', 'service', true, true),
    ('public.booking_business_state(uuid)', 's', 'service', true, true),
    ('public.booking_request_terms(uuid,uuid,timestamptz,text)', 's', 'service', true, true),
    ('public.booking_items(uuid[],uuid,text)', 's', 'service', true, true),
    ('public.booking_notifications_write(uuid[],text[])', 'v', 'service', true, true),
    ('public.booking_settings_of(uuid)', 's', 'service', true, true),
    ('public.service_public_json(public.services,boolean,text)', 'i', 'service', false, false),
    ('public.video_bookings_open(uuid)', 's', 'service', true, true),
    ('public.bookings_notify()', 'v', 'service', true, true),
    ('public.bookings_enforce_transition()', 'v', 'service', true, true),
    ('public.bookings_derive_legacy_datetime()', 'v', 'service', true, true),
    ('public.services_derive_duration()', 'v', 'service', true, true),
    ('public.enforce_service_moderation()', 'v', 'service', true, false),
    ('public.create_booking_reminders()', 'v', 'service', true, false),
    -- pure helpers (SECURITY INVOKER, no SET clause)
    ('public.html_escape(text)', 'i', 'service', false, false),
    ('public.text_is_clean(text)', 'i', 'service', false, false),
    ('public.service_is_listed(text,boolean,timestamptz)', 'i', 'client', false, false),
    ('public.business_is_listed(text,timestamptz)', 's', 'client', false, false),
    ('public.is_supported_time_zone(text)', 's', 'client', false, false),
    ('public.booking_refuse(integer,text,text,text)', null, 'service', false, false),
    -- rewritten in place: the live mode and ACL are kept (A.2)
    ('public.render_notification_email(text,text,jsonb)', null, 'service', false, false),
    ('public.dispatch_notification_email(uuid)', null, 'service', true, false),
    ('public.validate_business_timezone()', null, 'service', false, false),
    ('public.moderate_service(uuid,text,text)', null, 'client', true, false),
    ('public.moderate_service(uuid,text,text,timestamptz)', 'v', 'client', true, true),
    ('public.mentoring_provision_claim(integer,integer)', null, 'service', true, false),
    ('public.fin_pending_approval_modules()', null, 'client', true, false),
    ('public.mentoring_booking_facts(uuid)', null, 'service', true, false),
    ('public.mentoring_upcoming()', null, 'client', true, false),
    ('public.mentoring_materialize_due(integer,uuid[],integer)', null, 'service', true, false),
    ('public.hub_overview()', null, 'client', true, false),
    ('public.hub_clients(text,text,integer,integer)', null, 'client', true, false),
    ('public.hub_client_detail(uuid)', null, 'client', true, false),
    ('public.hub_finance_summary()', null, 'client', true, false),
    ('public.hub_analytics()', null, 'client', true, false),
    ('public.search_project_entity(text,uuid)', null, 'service', true, false),
    ('public.search_hydrate_v1(jsonb)', null, 'client', false, false),
    ('public.get_cached_business_suggestions(uuid)', null, 'client', false, false)
  ) as t(sig, vol, kind, definer, path) loop
    perform pg_temp.fn_is(r.sig, r.definer, case when r.kind = 'client' then g_client else g_service end, r.path, r.vol);
  end loop;
end $$;

-- The one-argument refusal of the old model is gone; the two-argument-plus-details helper replaces it.
do $$ begin
  perform pg_temp.check(to_regprocedure('public.booking_refuse(integer,text,text)') is null, 'the 3-argument booking_refuse is dropped (no overload)');
  perform pg_temp.check(to_regprocedure('public.booking_taken_slots(uuid,date)') is null, 'booking_taken_slots is dropped');
  perform pg_temp.check(to_regprocedure('public.bookings_guard_insert()') is null, 'bookings_guard_insert is dropped');
  perform pg_temp.check(to_regprocedure('public.bookings_guard_update()') is null, 'bookings_guard_update is dropped');
  perform pg_temp.check(to_regprocedure('public.notify_owner_pending_booking()') is null, 'notify_owner_pending_booking is dropped');
  perform pg_temp.check(to_regproc('public.hub_set_timezone') is null, 'hub_set_timezone is dropped');
  perform pg_temp.check(to_regproc('public.mentoring_starts_at') is null, 'mentoring_starts_at is dropped');
  perform pg_temp.check(to_regproc('public.mentoring_duration_minutes') is null, 'mentoring_duration_minutes is dropped');
  perform pg_temp.check(not exists (select 1 from pg_trigger where tgname in ('bookings_guard_insert', 'bookings_guard_update', 'trg_notify_owner_pending_booking')),
    'the legacy booking triggers are dropped');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'bookings_enforce_transition' and tgrelid = 'public.bookings'::regclass and not tgisinternal),
    'the transition trigger is attached');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'bookings_notify_ins' and tgrelid = 'public.bookings'::regclass and not tgisinternal)
                    and exists (select 1 from pg_trigger where tgname = 'bookings_notify_upd' and tgrelid = 'public.bookings'::regclass and not tgisinternal),
    'the two statement notify triggers are attached');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'enforce_service_moderation_trg' and tgrelid = 'public.services'::regclass and not tgisinternal)
                    and exists (select 1 from pg_trigger where tgname = 'services_derive_duration' and tgrelid = 'public.services'::regclass and not tgisinternal),
    'the moderation and duration triggers on services are attached');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'rate_limit_booking_insert' and tgrelid = 'public.bookings'::regclass and not tgisinternal),
    'the booking insert rate limit is kept');
  perform pg_temp.check(exists (select 1 from pg_constraint where conname = 'bookings_no_overlap' and contype = 'x'),
    'bookings_no_overlap exists');
  perform pg_temp.check(exists (select 1 from pg_constraint where conname = 'availability_rules_no_overlap' and contype = 'x'),
    'availability_rules_no_overlap exists');
  perform pg_temp.check(exists (select 1 from pg_indexes where indexname = 'business_profiles_one_per_owner'), 'one business per owner index exists');
  perform pg_temp.check(exists (select 1 from pg_constraint where conname = 'services_currency_fkey'), 'services.currency references financial_currencies');
end $$;

-- Tables: the new ones are closed to the client roles; services and bookings take no direct writes.
do $$
declare t text;
begin
  foreach t in array array['booking_settings', 'availability_rules', 'availability_time_off', 'booking_notes', 'mentoring_video_pilot'] loop
    perform pg_temp.check((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ' has row security on');
    perform pg_temp.check(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t), t || ' has no policies');
    perform pg_temp.check(not has_table_privilege('anon', 'public.' || t, 'select,insert,update,delete')
                      and not has_table_privilege('authenticated', 'public.' || t, 'select,insert,update,delete'),
      t || ' is closed to anon and authenticated');
  end loop;
  perform pg_temp.check(not has_table_privilege('authenticated', 'public.services', 'insert,update,delete'), 'authenticated cannot write services directly');
  perform pg_temp.check(not has_table_privilege('authenticated', 'public.bookings', 'insert,update,delete'), 'authenticated cannot write bookings directly');
  perform pg_temp.check(not has_table_privilege('anon', 'public.bookings', 'select,insert,update,delete')
                    and not has_table_privilege('anon', 'public.services', 'insert,update,delete'), 'anon holds nothing on bookings or service writes');
  perform pg_temp.check(has_table_privilege('authenticated', 'public.bookings', 'select'), 'authenticated keeps SELECT on bookings for the policies');
end $$;

-- The rule of the database: a direct write by a customer is refused by the grants, not by a policy.
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.expect_state($q$update public.bookings set status = 'approved' where id = pg_temp.id('F_OK')$q$, '42501');
select pg_temp.expect_state($q$delete from public.bookings where id = pg_temp.id('F_OK')$q$, '42501');
select pg_temp.expect_state($q$insert into public.services (business_id, title) values (pg_temp.id('BS'), 'x')$q$, '42501');
select pg_temp.expect_state($q$select customer_note from public.booking_notes limit 1$q$, '42501');
reset role;

-- ── SERVICES: create, PATCH, validation, moderation ────────────────────────────────────────
-- Business BS belongs to OS. Its services are the seeds above.
select pg_temp.act('OS'); set local role authenticated;
select set_config('test.SV_NEW', (pg_temp.save_service('{"title":"Nova consulta"}'::jsonb)->>'id'), false);
select pg_temp.check(
  (select status = 'pending' and paused = false and price = 0 and currency is null and session_minutes = 60
          and confirmation = 'manual' and video_mode = 'off' and description = '' and turnaround_value is null
     from public.services where id = pg_temp.id('SV_NEW')),
  'a create without other keys takes the defaults and waits for review');
select pg_temp.check(
  pg_temp.has_keys(pg_temp.save_service('{"title":"Nova consulta"}'::jsonb, 'SV_NEW'), array['id','title','description','session_minutes',
    'turnaround_value','turnaround_unit','price','currency','confirmation','video_mode','status','paused','bookable','admin_message',
    'created_at','updated_at','upcoming_count']),
  'service_owner carries every key');
select pg_temp.check((select duration from public.services where id = pg_temp.id('SV_NEW')) = '60 min', 'the legacy duration text is derived from the session');
-- Creates: field validation, each refusal names its field.
select pg_temp.expect_hint($q$select pg_temp.save_service('{"description":"sem título"}'::jsonb)$q$, 'service_field_invalid', '422', 'title');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"ab"}'::jsonb)$q$, 'service_field_invalid', '422', 'title');
select pg_temp.expect_hint($q$select pg_temp.save_service(jsonb_build_object('title', repeat('a', 121)))$q$, 'service_field_invalid', '422', 'title');
select pg_temp.expect_hint($q$select pg_temp.save_service(jsonb_build_object('title', 'Ok' || chr(8238)))$q$, 'service_field_invalid', '422', 'title');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Descrição nula","description":null}'::jsonb)$q$, 'service_field_invalid', '422', 'description');
select pg_temp.expect_hint($q$select pg_temp.save_service(jsonb_build_object('title', 'Descrição longa', 'description', repeat('d', 2001)))$q$, 'service_field_invalid', '422', 'description');
select pg_temp.expect_hint($q$select pg_temp.save_service(jsonb_build_object('title', 'Descrição com bidi', 'description', chr(8238)))$q$, 'service_field_invalid', '422', 'description');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Sessão estranha","session_minutes":50}'::jsonb)$q$, 'service_field_invalid', '422', 'session_minutes');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Sessão de texto","session_minutes":"60"}'::jsonb)$q$, 'service_field_invalid', '422', 'session_minutes');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Prazo solto","turnaround_value":2}'::jsonb)$q$, 'service_field_invalid', '422', 'turnaround_unit');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Prazo solto","turnaround_unit":"weeks"}'::jsonb)$q$, 'service_field_invalid', '422', 'turnaround_value');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Prazo zero","turnaround_value":0,"turnaround_unit":"days"}'::jsonb)$q$, 'service_field_invalid', '422', 'turnaround_value');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Prazo longo","turnaround_value":366,"turnaround_unit":"days"}'::jsonb)$q$, 'service_field_invalid', '422', 'turnaround_value');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Prazo anos","turnaround_value":2,"turnaround_unit":"years"}'::jsonb)$q$, 'service_field_invalid', '422', 'turnaround_unit');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Preço negativo","price":-1,"currency":"EUR"}'::jsonb)$q$, 'service_field_invalid', '422', 'price');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Preço texto","price":"12","currency":"EUR"}'::jsonb)$q$, 'service_field_invalid', '422', 'price');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Três casas","price":10.123,"currency":"EUR"}'::jsonb)$q$, 'service_field_invalid', '422', 'price');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Teto","price":10000000000,"currency":"EUR"}'::jsonb)$q$, 'service_field_invalid', '422', 'price');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Sem moeda","price":10}'::jsonb)$q$, 'service_field_invalid', '422', 'currency');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Moeda ausente","price":10,"currency":"XXX"}'::jsonb)$q$, 'service_field_invalid', '422', 'currency');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Moeda minúscula","price":10,"currency":"eur"}'::jsonb)$q$, 'service_field_invalid', '422', 'currency');
-- Minor units: XOF has none, EUR has two (A29).
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Kwanza decimal","price":1500.5,"currency":"XOF"}'::jsonb)$q$, 'service_field_invalid', '422', 'price');
select set_config('test.SV_XOF', (pg_temp.save_service('{"title":"Franco inteiro","price":1500,"currency":"XOF"}'::jsonb)->>'id'), false);
select pg_temp.check((select price = 1500 and currency = 'XOF' from public.services where id = pg_temp.id('SV_XOF')), 'a whole XOF price is accepted');
select set_config('test.SV_EUR', (pg_temp.save_service('{"title":"Euro centesimal","price":49.9,"currency":"EUR"}'::jsonb)->>'id'), false);
select pg_temp.check((select price = 49.9 from public.services where id = pg_temp.id('SV_EUR')), 'EUR 49.9 is accepted');
-- Free is price 0 and nothing else: the currency is stored NULL.
select set_config('test.SV_FREE', (pg_temp.save_service('{"title":"Gratuita","price":0,"currency":"EUR"}'::jsonb)->>'id'), false);
select pg_temp.check((select currency is null and price = 0 from public.services where id = pg_temp.id('SV_FREE')), 'a free service stores no currency');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Confirmação","confirmation":"maybe"}'::jsonb)$q$, 'service_field_invalid', '422', 'confirmation');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Vídeo","video_mode":"sometimes"}'::jsonb)$q$, 'service_field_invalid', '422', 'video_mode');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Pausa texto","paused":"yes"}'::jsonb)$q$, 'service_field_invalid', '422', 'paused');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Chave extra","foo":1}'::jsonb)$q$, 'service_payload_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_service('[1]'::jsonb)$q$, 'service_payload_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_service('{}'::jsonb, 'SV_NEW')$q$, 'service_payload_invalid', '422');
-- PATCH: only the keys present change. A session change on an approved service keeps it approved.
select set_config('test.SV_PATCH', (pg_temp.save_service('{"title":"Para o PATCH"}'::jsonb)->>'id'), false);
reset role;
-- The fixture writes below run on the trusted path: pg_temp.act sets the claims for the whole
-- transaction, so they are cleared first (auth.uid() must be null for the moderation trigger to step aside).
select pg_temp.act_none();
update public.services set status = 'active' where id = pg_temp.id('SV_PATCH');
select pg_temp.act('OS'); set local role authenticated;
select pg_temp.check((select (pg_temp.save_service('{"session_minutes":90}'::jsonb, 'SV_PATCH'))->>'status') = 'active', 'a session change keeps an approved service approved');
select pg_temp.check((select session_minutes = 90 and title = 'Para o PATCH' and confirmation = 'manual' from public.services where id = pg_temp.id('SV_PATCH')),
  'a PATCH changes only the keys it sends');
select pg_temp.check((select duration from public.services where id = pg_temp.id('SV_PATCH')) = '90 min', 'the derived duration follows the session');
-- Refusals that never touch the row: another owner's service, an archived one, an unknown one (A6).
select set_config('test.ROW_BEFORE', (select to_jsonb(s)::text from public.services s where id = pg_temp.id('SV_ACT')), false);
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Roubo"}'::jsonb, 'SA')$q$, 'service_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Arquivado"}'::jsonb, 'SV_ARC')$q$, 'service_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Inexistente"}'::jsonb, 'NOSUCH')$q$, 'service_unavailable', '404');
reset role;
select pg_temp.check((select to_jsonb(s)::text from public.services s where id = pg_temp.id('SV_ACT')) = current_setting('test.ROW_BEFORE'),
  'refused updates leave every column of the row unchanged');
select pg_temp.check((select title from public.services where id = pg_temp.id('SA')) = 'Sessão de orientação', 'another owner''s service keeps its title');
select pg_temp.act('OS'); set local role authenticated;
select pg_temp.check((select status from public.services where id = pg_temp.id('SV_ACT')) = 'active', 'the active seed is active before the moderation tests');
-- Moderation (owner decisions 5 and 6): title or description changes send an active service back to review.
select pg_temp.check((select (pg_temp.save_service('{"price":55}'::jsonb, 'SV_ACT'))->>'status') = 'active', 'a price change keeps an active service active');
select pg_temp.check((select (pg_temp.save_service('{"description":"  Descrição nova  "}'::jsonb, 'SV_ACT3'))->>'status') = 'pending', 'a description change sends an active service back to review');
select pg_temp.check((select (pg_temp.save_service('{"description":"  Descrição de SV_ACT  "}'::jsonb, 'SV_ACT'))->>'status') = 'active', 'a description that is the same once trimmed keeps an active service active');
select pg_temp.check((select (pg_temp.save_service('{"title":"Consulta alterada"}'::jsonb, 'SV_ACT'))->>'status') = 'pending', 'a title change sends an active service back to review');
select pg_temp.check((select moderated_at is null and moderated_by is null from public.services where id = pg_temp.id('SV_ACT')), 'the re-review clears the moderation stamps');
select pg_temp.check((select (pg_temp.save_service('{"paused":true}'::jsonb, 'SV_REJ'))->>'status') = 'rejected', 'pausing a rejected service keeps it rejected');
select pg_temp.check((select admin_message = 'Falta o preço' from public.services where id = pg_temp.id('SV_REJ')), 'pausing keeps the admin message');
select pg_temp.check((select (pg_temp.save_service('{"title":"Recusado corrigido"}'::jsonb, 'SV_REJ'))->>'status') = 'pending', 'a rejected service edited in content goes back to review');
select pg_temp.check((select admin_message is null from public.services where id = pg_temp.id('SV_REJ')), 'a resubmission clears the admin message');
-- Price and currency are owner-editable content too (A14): a rejected service whose price changes is resubmitted.
select pg_temp.check((select (pg_temp.save_service('{"price":60,"currency":"EUR"}'::jsonb, 'SV_REJ2'))->>'status') = 'pending', 'a price change resubmits a rejected service');
reset role;

-- Approvals workers (A2): a staff member who owns a business is held to the owner rules, and may not
-- approve their own service; another moderator's approval holds.
select pg_temp.act('AP'); set local role authenticated;
select set_config('test.SAP_NEW', (pg_temp.save_service('{"title":"Serviço do revisor novo"}'::jsonb)->>'id'), false);
select pg_temp.check((select status from public.services where id = pg_temp.id('SAP_NEW')) = 'pending', 'an approvals worker creates a pending service');
select pg_temp.expect_state($q$select public.moderate_service(pg_temp.id('SAP_NEW'), 'active', null)$q$, '42501');
select pg_temp.expect_state($q$select public.moderate_service(pg_temp.id('SV_ARC'), 'active', null)$q$, 'P0002');
reset role;
select pg_temp.act('AD'); set local role authenticated;
select public.moderate_service(pg_temp.id('SAP_NEW'), 'active', null);
select pg_temp.check((select status from public.services where id = pg_temp.id('SAP_NEW')) = 'active', 'another moderator approves the service and it stays active (A2)');
reset role;
select pg_temp.act('AP'); set local role authenticated;
select pg_temp.check((select (pg_temp.save_service('{"title":"Serviço do revisor editado"}'::jsonb, 'SAP_NEW'))->>'status') = 'pending', 'an approvals worker editing the title of an active service sends it back to review');
select pg_temp.check((select (pg_temp.save_service('{"title":"Do revisor recusado, agora"}'::jsonb, 'SAPR'))->>'status') = 'pending', 'an approvals worker editing a rejected service sends it to review');
-- A non-admin approvals worker's approval is honoured, not reverted by the trigger (A2, §0.1 bug).
select public.moderate_service(pg_temp.id('SV_PEND'), 'active', null);
select pg_temp.check((select status from public.services where id = pg_temp.id('SV_PEND')) = 'active', 'an approvals worker approval stays active');
reset role;

-- Trusted path: a service the database writes is not reviewed by the trigger.
select pg_temp.act_none();
select pg_temp.check((select status from public.services where id = pg_temp.id('SV_PEND')) = 'active', 'the trusted path leaves the approval in place');

-- ── SERVICES: remove, archive, refusals ────────────────────────────────────────────────────
select pg_temp.act('OS'); set local role authenticated;
select pg_temp.check((select pg_temp.remove_service('SV_NEW')->>'result') = 'deleted', 'a service never booked is deleted');
select pg_temp.check(not exists (select 1 from public.services where id = pg_temp.id('SV_NEW')), 'the deleted service is gone');
select pg_temp.expect_hint($q$select pg_temp.remove_service('SV_UPC')$q$, 'service_has_upcoming_bookings', '409', '2');
select pg_temp.check((select (pg_temp.remove_service('SV_OLD'))->>'result') = 'archived', 'a service that was booked before is archived');
select pg_temp.check((select archived_at is not null and paused and status = 'active' from public.services where id = pg_temp.id('SV_OLD')),
  'an archived service keeps its status and is paused');
select pg_temp.expect_hint($q$select pg_temp.remove_service('SV_OLD')$q$, 'service_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.remove_service('SA')$q$, 'service_unavailable', '404');
reset role;
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.remove_service('SV_UPC')$q$, 'service_unavailable', '404');
reset role;
-- A51: a pending service that is archived leaves the moderation queue, because fin_pending_approval_modules counts
-- the services that are pending AND not archived. The row is written on the trusted path, which keeps its status.
select pg_temp.act_none();
select pg_temp.svc('SV_ARCP', 'BS', 'Pendente arquivado', 'pending', 60, 0, null, 'manual', 'off', true, true);
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.check((select pending_count from public.fin_pending_approval_modules() where module = 'services')
  = (select count(*) from public.services where status = 'pending' and archived_at is null)
  and exists (select 1 from public.services where id = pg_temp.id('SV_ARCP') and status = 'pending' and archived_at is not null),
  'an archived pending service leaves the services moderation count (A51)');
reset role;
-- Compliance pending and banned owners are refused before any row is read (§1.0.3).
select set_config('test.pending_compliance', 'true', false);
select pg_temp.act('OS'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Com compliance pendente"}'::jsonb)$q$, 'compliance_pending', '423');
select pg_temp.expect_hint($q$select pg_temp.remove_service('SV_OLD')$q$, 'compliance_pending', '423');
reset role;
select set_config('test.pending_compliance', 'false', false);
select pg_temp.act('OB'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Conta bloqueada"}'::jsonb)$q$, 'account_blocked', '403');
reset role;
select pg_temp.act('BAN'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Conta banida"}'::jsonb)$q$, 'account_blocked', '403');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Sem negócio"}'::jsonb)$q$, 'business_required', '404');
select pg_temp.expect_hint($q$select pg_temp.remove_service('SV_UPC')$q$, 'service_unavailable', '404');
reset role;
select pg_temp.act_none();
select pg_temp.expect_hint($q$select public.service_list_mine()$q$, 'auth_required', '401');
select pg_temp.expect_hint($q$select pg_temp.menu('B')$q$, 'auth_required', '401');

-- ── WEEK: the weekly schedule (§1.4, §1.7.10, §1.7.11) ─────────────────────────────────────
-- BR starts without a zone or rules: nothing is bookable until its owner saves a week.
select pg_temp.act('OR'); set local role authenticated;
select pg_temp.check((select (pg_temp.j($q$public.availability_get()$q$))->>'ready') = 'false', 'a business without a zone or rules is not ready');
select pg_temp.check((select pg_temp.j($q$public.availability_get()$q$)->'settings'->>'max_advance_days') = '90', 'the default settings are returned');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon') - 'time_zone')$q$, 'timezone_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon') - 'settings')$q$, 'availability_settings_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon') - 'rules')$q$, 'availability_rules_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon') - 'time_off')$q$, 'availability_time_off_invalid', '422');
-- Zones: only IANA names of a region, and UTC. Posix names, Factory and the legacy aliases are refused (A23).
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('posix/Europe/Lisbon'))$q$, 'timezone_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Factory'))$q$, 'timezone_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('US/Eastern'))$q$, 'timezone_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('EST'))$q$, 'timezone_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Atlantis/Nowhere'))$q$, 'timezone_invalid', '422');
-- Settings: each value within its table check, and the key named in details.
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, '[]', '{"min_notice_minutes":240,"max_advance_days":90,"buffer_minutes":7,"slot_step_minutes":30}'))$q$, 'availability_settings_invalid', '422', 'buffer_minutes');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, '[]', '{"min_notice_minutes":240,"max_advance_days":0,"buffer_minutes":0,"slot_step_minutes":30}'))$q$, 'availability_settings_invalid', '422', 'max_advance_days');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, '[]', '{"min_notice_minutes":240,"max_advance_days":90,"buffer_minutes":0,"slot_step_minutes":20}'))$q$, 'availability_settings_invalid', '422', 'slot_step_minutes');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, '[]', '{"min_notice_minutes":-1,"max_advance_days":90,"buffer_minutes":0,"slot_step_minutes":30}'))$q$, 'availability_settings_invalid', '422', 'min_notice_minutes');
-- Rules: the minutes are quarter hours, no overlap, at most 12 a weekday.
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', '[{"weekday":1,"start_minute":540,"end_minute":600},{"weekday":1,"start_minute":580,"end_minute":620}]'))$q$, 'availability_rules_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', '[{"weekday":1,"start_minute":545,"end_minute":600}]'))$q$, 'availability_rules_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', '[{"weekday":1,"start_minute":600,"end_minute":600}]'))$q$, 'availability_rules_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', '[{"weekday":8,"start_minute":540,"end_minute":600}]'))$q$, 'availability_rules_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', '[{"weekday":1,"start_minute":0,"end_minute":1445}]'))$q$, 'availability_rules_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', (select jsonb_agg(jsonb_build_object('weekday', 2, 'start_minute', 60 * h, 'end_minute', 60 * h + 30)) from generate_series(0, 12) h)))$q$, 'availability_rules_invalid', '422');
-- Time off: whole days, at most 366 days, not in the past, a note of 120 characters at most.
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, (select jsonb_agg(jsonb_build_object('starts_on', '2099-06-01', 'ends_on', '2099-06-01')) from generate_series(1, 51))))$q$, 'availability_time_off_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, '[{"starts_on":"2099-06-05","ends_on":"2099-06-01"}]'))$q$, 'availability_time_off_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, '[{"starts_on":"2099-01-01","ends_on":"2100-01-10"}]'))$q$, 'availability_time_off_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, '[{"starts_on":"2000-01-01","ends_on":"2000-01-02"}]'))$q$, 'availability_time_off_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, '[{"starts_on":"2099-13-01","ends_on":"2099-13-02"}]'))$q$, 'availability_time_off_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, jsonb_build_array(jsonb_build_object('starts_on', '2099-06-01', 'ends_on', '2099-06-01', 'note', repeat('n', 121)))))$q$, 'availability_time_off_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, jsonb_build_array(jsonb_build_object('starts_on', '2099-06-01', 'ends_on', '2099-06-01', 'note', chr(8238)))))$q$, 'availability_time_off_invalid', '422');
-- A week that is refused leaves the schedule as it was.
select pg_temp.check((select (pg_temp.j($q$public.availability_get()$q$))->>'ready') = 'false', 'refused saves change nothing');
-- A valid week: every weekday 09:00–18:00, one day off, the note trimmed and an empty one stored as null.
select pg_temp.check(
  (pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, jsonb_build_array(
     jsonb_build_object('starts_on', '2099-06-01', 'ends_on', '2099-06-02', 'note', '  Feriado  '),
     jsonb_build_object('starts_on', '2099-07-01', 'ends_on', '2099-07-01', 'note', '   ')))))->'conflicts' = '[]'::jsonb,
  'a valid week saves with no conflicts');
reset role;
select pg_temp.check((select note = 'Feriado' from availability_time_off where business_id = pg_temp.id('BR') and starts_on = date '2099-06-01'), 'the note is trimmed');
select pg_temp.check((select note is null from availability_time_off where business_id = pg_temp.id('BR') and starts_on = date '2099-07-01'), 'a blank note is stored as null');
select pg_temp.act('OR'); set local role authenticated;
select pg_temp.check((select j->>'time_zone' = 'Europe/Lisbon' and (j->>'ready')::boolean
                       and jsonb_array_length(j->'rules') = 7 and jsonb_array_length(j->'time_off') = 2
                       and j->'rules'->0->>'weekday' = '1' and j->'time_off'->0->>'starts_on' = '2099-06-01'
                from (select pg_temp.j($q$public.availability_get()$q$) as j) x),
  'availability_get returns the saved zone, the week and the days off sorted');
-- Production's seed shape (A15): hours 02, 05, 07, 10, 12, 14, 15, 20, 23 merge into 8 intervals on a weekday.
select pg_temp.check(
  (pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', (
    select jsonb_agg(x) from (
      select jsonb_build_object('weekday', 1, 'start_minute', m.s, 'end_minute', m.e) as x
        from (values (120, 180), (300, 360), (420, 480), (600, 660), (720, 780), (840, 960), (1200, 1260), (1380, 1440)) m(s, e)
      union all
      select jsonb_build_object('weekday', d, 'start_minute', 540, 'end_minute', 1080) from generate_series(2, 7) d
    ) q))))->'conflicts' = '[]'::jsonb,
  'the seed shape of production is accepted unchanged');
select pg_temp.check((select count(*) from jsonb_array_elements((pg_temp.j($q$public.availability_get()$q$))->'rules') r where (r->>'weekday')::int = 1) = 8,
  'the seed shape keeps its eight intervals');
-- 12 intervals on each of 7 weekdays (84 in total) is the limit and is accepted.
select pg_temp.check(
  (pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', (
    select jsonb_agg(jsonb_build_object('weekday', d, 'start_minute', 60 * h, 'end_minute', 60 * h + 30) order by d, h)
      from generate_series(1, 7) d cross join generate_series(0, 11) h))))->'conflicts' = '[]'::jsonb,
  '12 intervals on every weekday (84 in total) is accepted');
select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon'));

-- Conflicts (A48): a new day off over an approved booking, and a booking outside every rule, are listed;
-- saving is never blocked. BR_B2 is outside the 09:00–18:00 week. The bookings are written here, after the
-- weeks above, so those saves see no conflicts.
reset role;
select pg_temp.act_none();
insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, decided_at)
values (pg_temp.id('C2'), pg_temp.id('BR'), pg_temp.id('SBR'), 'approved', pg_temp.at_local(pg_temp.day('D1'), '10:00'),
        pg_temp.at_local(pg_temp.day('D1'), '11:00'), pg_temp.at_local(pg_temp.day('D1'), '11:00'), 'Europe/Lisbon', 60, now());
insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, decided_at)
values (pg_temp.id('C2'), pg_temp.id('BR'), pg_temp.id('SBR'), 'approved', pg_temp.at_local(pg_temp.day('D2'), '22:00'),
        pg_temp.at_local(pg_temp.day('D2'), '23:00'), pg_temp.at_local(pg_temp.day('D2'), '23:00'), 'Europe/Lisbon', 60, now());
select set_config('test.BR_B1', (select id::text from public.bookings where business_id = pg_temp.id('BR') and status = 'approved' order by starts_at limit 1), false);
select pg_temp.check(
  (select count(*) = 2 from public.bookings where business_id = pg_temp.id('BR') and status = 'approved'), 'two approved bookings for the conflict checks');
select pg_temp.act('OR'); set local role authenticated;
select set_config('test.conf1', pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, jsonb_build_array(
  jsonb_build_object('starts_on', pg_temp.day('D1')::text, 'ends_on', pg_temp.day('D1')::text)))::jsonb)::text, false);
select pg_temp.check(jsonb_array_length(current_setting('test.conf1')::jsonb->'conflicts') = 2,
  'a day off over an approved booking and a booking outside the rules are both listed');
select pg_temp.check(current_setting('test.conf1')::jsonb->'conflicts'->0->>'booking_id' = current_setting('test.BR_B1'),
  'conflicts are ordered by starts_at and carry the booking id');
select set_config('test.conf2', pg_temp.save_avail(pg_temp.avail_with('Europe/Madrid', null, jsonb_build_array(
  jsonb_build_object('starts_on', pg_temp.day('D1')::text, 'ends_on', pg_temp.day('D1')::text)))::jsonb)::text, false);
select pg_temp.check(current_setting('test.conf2')::jsonb->>'time_zone' = 'Europe/Madrid', 'a zone change is saved and read back at the top level');
select pg_temp.check((select starts_at = pg_temp.at_local(pg_temp.day('D1'), '10:00') from public.bookings where id = pg_temp.id('BR_B1')),
  'changing the zone never moves an existing booking');
reset role;

-- The re-anchor (A18): a booking whose zone was only assumed keeps its agreed wall clock in the saved zone.
select pg_temp.act('OZ'); set local role authenticated;
select pg_temp.check((select zone_assumed from public.bookings where id = pg_temp.id('BZ_B1')), 'the legacy booking starts with an assumed zone');
select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon'));
select pg_temp.check(
  (select starts_at = '2099-07-10T09:00:00+00'::timestamptz and ends_at = starts_at + interval '60 minutes' and busy_until = ends_at
       and time_zone = 'Europe/Lisbon' and not zone_assumed
       and to_char(starts_at at time zone 'Europe/Lisbon', 'HH24:MI') = '10:00'
     from public.bookings where id = pg_temp.id('BZ_B1')),
  'the re-anchor keeps the wall clock in the saved zone');
select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon'));
select pg_temp.check((select starts_at = '2099-07-10T09:00:00+00'::timestamptz from public.bookings where id = pg_temp.id('BZ_B1')),
  'a second save moves nothing');
reset role;
-- The re-anchor is the only move allowed: a direct change of starts_at is refused by the trigger.
select pg_temp.expect_any_error($q$update public.bookings set starts_at = starts_at + interval '1 hour' where id = pg_temp.id('BZ_B1')$q$);

-- Rate limit (30 saves an hour, counted after the argument checks, §1.0.4): saves go on until the limiter
-- refuses one with SQLSTATE 53400, and the refused call leaves the counter at the limit.
select pg_temp.act('OR'); set local role authenticated;
do $$
begin
  loop
    begin
      perform public.availability_save(pg_temp.avail_with('Europe/Lisbon', null, jsonb_build_array(
        jsonb_build_object('starts_on', '2099-08-01', 'ends_on', '2099-08-01'))));
    exception when sqlstate '53400' then
      exit;
    end;
  end loop;
end $$;
select pg_temp.expect_state($q$select public.availability_save(pg_temp.avail_with('Europe/Lisbon'))$q$, '53400');
reset role;
select pg_temp.check((select coalesce(sum(hits), 0) from public.community_rate_limits where actor_id = pg_temp.id('OR') and action = 'availability.save') = 30,
  'the availability limiter admits 30 saves an hour and counts nothing refused');
select pg_temp.check(public.service_is_listed('active', false, null) and not public.service_is_listed('active', true, null)
                 and not public.service_is_listed('active', false, now()) and not public.service_is_listed('pending', false, null)
                 and not public.service_is_listed(null, false, null), 'service_is_listed: active, not paused, not archived, NULL is false');
select pg_temp.check(public.business_is_listed('active', null) and public.business_is_listed('active', now() - interval '1 day')
                 and not public.business_is_listed('active', now() + interval '1 day') and not public.business_is_listed('pending', null),
  'business_is_listed: active and not deactivated');
select pg_temp.check(public.is_supported_time_zone('Europe/Lisbon') and public.is_supported_time_zone('UTC') and public.is_supported_time_zone('Africa/Luanda')
                 and not public.is_supported_time_zone('posix/Europe/Lisbon') and not public.is_supported_time_zone('Factory')
                 and not public.is_supported_time_zone('EST') and not public.is_supported_time_zone(null),
  'is_supported_time_zone accepts region names and UTC only');
select pg_temp.check(public.text_is_clean(null) and public.text_is_clean('Olá, mundo') and public.text_is_clean(E'linha\r\ntab\t'),
  'text_is_clean allows LF, CR and TAB; NULL is clean');
select pg_temp.check(not public.text_is_clean(chr(1564)) and not public.text_is_clean(chr(8206)) and not public.text_is_clean(chr(8234))
                 and not public.text_is_clean(chr(8238)) and not public.text_is_clean(chr(8294)) and not public.text_is_clean(chr(8297))
                 and not public.text_is_clean(chr(1)),
  'text_is_clean refuses the bidi controls of the platform rule and other control characters');
select pg_temp.check(public.html_escape('<b>Ana & O''Neil</b>') = '&lt;b&gt;Ana &amp; O&#39;Neil&lt;/b&gt;' and public.html_escape('"') = '&quot;',
  'html_escape replaces the five characters, ampersand first');

-- ── SLOTS: the one generator (§1.6) ────────────────────────────────────────────────────────
-- BD is in Europe/Lisbon with rules 00:00–04:00 and 09:00–18:00 every day, so the DST days are dense.
-- Fall-back 2026-10-25 (03:00 WEST becomes 02:00 WET) and spring-forward 2027-03-28 (01:00 WET becomes 02:00 WEST).
select pg_temp.check(
  (select count(*) = count(distinct c) from pg_temp.candidates('SD', '2026-10-20T00:00:00Z', '2026-11-20T00:00:00Z', true, '2026-10-20T00:00:00Z') c),
  'no instant is offered twice across the fall-back');
select pg_temp.check(
  exists (select 1 from pg_temp.candidates('SD', '2026-10-25T00:00:00Z', '2026-10-26T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c = '2026-10-25T09:00:00Z'),
  'on fall-back day 09:00 Lisbon is 09:00 UTC after the change');
select pg_temp.check(
  exists (select 1 from pg_temp.candidates('SD', '2026-10-24T00:00:00Z', '2026-10-25T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c = '2026-10-24T08:00:00Z'),
  'the day before fall-back 09:00 Lisbon is 08:00 UTC');
select pg_temp.check(
  (select array_agg(c order by c) from pg_temp.candidates('SD', '2027-03-28T00:00:00Z', '2027-03-28T03:00:00Z', true, '2027-03-20T00:00:00Z') c)
    = array['2027-03-28T00:00:00Z', '2027-03-28T00:30:00Z', '2027-03-28T01:00:00Z', '2027-03-28T01:30:00Z', '2027-03-28T02:00:00Z']::timestamptz[],
  'the spring-forward gap yields no slot inside it and no duplicate');
select pg_temp.check(
  (select count(*) = count(distinct c) from pg_temp.candidates('SD', '2027-03-27T00:00:00Z', '2027-03-29T00:00:00Z', true, '2027-03-20T00:00:00Z') c),
  'the spring-forward window has no duplicates');
-- Africa/Luanda has no DST and one offset all year (UTC+1).
select pg_temp.check(
  exists (select 1 from pg_temp.candidates('SX', '2026-10-25T00:00:00Z', '2026-10-26T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c = '2026-10-25T08:00:00Z'),
  'Africa/Luanda 09:00 is 08:00 UTC');
-- Notice and horizon are read from p_now (A47); the window never reaches a slot inside the notice.
select pg_temp.check(
  (select min(c) >= '2026-10-20T04:00:00Z' from pg_temp.candidates('SD', '2026-10-20T00:00:00Z', '2026-10-23T00:00:00Z', true, '2026-10-20T00:00:00Z') c),
  'nothing starts inside the 240 minute notice');
select pg_temp.check(
  exists (select 1 from pg_temp.candidates('SD', '2026-10-20T00:00:00Z', '2026-10-21T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c = '2026-10-20T08:00:00Z'),
  'the first slot after the notice is offered');
-- The horizon is p_now + 90 days (2027-01-18): a 31 day window that straddles it offers slots before it only.
select pg_temp.check(
  (select count(*) > 0 and max(c) < '2026-10-20T00:00:00Z'::timestamptz + interval '90 days'
     from pg_temp.candidates('SD', '2027-01-10T00:00:00Z', '2027-02-10T00:00:00Z', true, '2026-10-20T00:00:00Z') c),
  'nothing is offered past the 90 day horizon (max_advance_days)');
-- Range refusals (A47): NULL bounds, an inverted window and more than 31 days are 422 booking_range_invalid.
select pg_temp.expect_hint($q$select * from public.booking_slot_candidates(pg_temp.id('SD'), null, now() + interval '1 day')$q$, 'booking_range_invalid', '422');
select pg_temp.expect_hint($q$select * from public.booking_slot_candidates(pg_temp.id('SD'), now() + interval '1 day', null)$q$, 'booking_range_invalid', '422');
select pg_temp.expect_hint($q$select * from public.booking_slot_candidates(pg_temp.id('SD'), now() + interval '2 days', now() + interval '1 day')$q$, 'booking_range_invalid', '422');
select pg_temp.expect_hint($q$select * from public.booking_slot_candidates(pg_temp.id('SD'), now() + interval '1 day', now() + interval '1 day')$q$, 'booking_range_invalid', '422');
select pg_temp.expect_hint($q$select * from public.booking_slot_candidates(pg_temp.id('SD'), '2026-10-01T00:00:00Z', '2026-11-02T00:00:01Z')$q$, 'booking_range_invalid', '422');
select pg_temp.check((select count(*) > 0 from public.booking_slot_candidates(pg_temp.id('SD'), '2026-10-01T00:00:00Z', '2026-11-01T00:00:00Z', true, '2026-10-01T00:00:00Z')),
  'exactly 31 days is accepted and offers slots');
-- Not offered at all: an unlisted, paused, archived, pending or unknown service, a business without a zone,
-- without a schedule, owned by nobody or by a banned owner, or unlisted.
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SPAUS', '2026-10-20T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z')), 'a paused service has no slots');
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SPEND', '2026-10-20T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z')), 'a pending service has no slots');
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SARC', '2026-10-20T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z')), 'an archived service has no slots');
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SN', '2026-10-20T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z')), 'a business with no zone has no slots');
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SU', '2026-10-20T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z')), 'an unlisted business has no slots');
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SOWN', '2026-10-20T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z')), 'a business without an owner has no slots');
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SBB', '2026-10-20T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z')), 'a business whose owner is banned has no slots');
select pg_temp.check(not exists (select 1 from public.booking_slot_candidates(gen_random_uuid(), '2026-10-20T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z')),
  'an unknown service id yields no slots');
-- Time off (A47): a whole local day off yields nothing for that day.
select pg_temp.act_none();
insert into public.availability_time_off (business_id, starts_on, ends_on, note) values (pg_temp.id('BX'), date '2026-10-27', date '2026-10-27', 'Férias');
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SX', '2026-10-27T00:00:00Z', '2026-10-28T00:00:00Z', true, '2026-10-20T00:00:00Z')),
  'a day off yields no slots');
select pg_temp.check(exists (select 1 from pg_temp.candidates('SX', '2026-10-28T00:00:00Z', '2026-10-29T00:00:00Z', true, '2026-10-20T00:00:00Z')),
  'the day after the day off is open');
-- Step and buffer (settings of BSET: step 60, buffer 30, notice 60, horizon 30 days).
select pg_temp.check(
  (select count(*) from pg_temp.candidates('SSET', '2026-10-25T23:00:00Z', '2026-10-26T23:00:00Z', false, '2026-10-20T00:00:00Z')) = 9,
  'a 60 minute step offers the nine whole hours of a 09:00–18:00 day');
select pg_temp.check(
  not exists (select 1 from pg_temp.candidates('SSET', '2026-10-25T23:00:00Z', '2026-10-26T23:00:00Z', false, '2026-10-20T00:00:00Z') c where c = '2026-10-26T09:30:00Z'),
  'no half hour is offered on a 60 minute step');
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SSET', '2026-11-25T00:00:00Z', '2026-11-30T00:00:00Z', true, '2026-10-20T00:00:00Z')),
  'the settings horizon of 30 days is respected');
-- A busy range of an approved booking blocks its own hour and the buffer after it (busy_until = end + 30).
select pg_temp.act_none();
insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, decided_at)
values (pg_temp.id('C5'), pg_temp.id('BSET'), pg_temp.id('SSET'), 'approved', '2026-10-27T10:00:00+00', '2026-10-27T11:00:00+00', '2026-10-27T11:30:00+00', 'UTC', 60, now());
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SSET', '2026-10-27T00:00:00Z', '2026-10-28T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c in ('2026-10-27T09:00:00Z', '2026-10-27T10:00:00Z', '2026-10-27T11:00:00Z')),
  'an approved booking and the buffer after its end block the slots that touch it');
select pg_temp.check(exists (select 1 from pg_temp.candidates('SSET', '2026-10-27T00:00:00Z', '2026-10-28T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c = '2026-10-27T12:00:00Z'),
  'the slot after the buffer is offered');
select pg_temp.check(exists (select 1 from pg_temp.candidates('SSET', '2026-10-27T00:00:00Z', '2026-10-28T00:00:00Z', false, '2026-10-20T00:00:00Z') c where c = '2026-10-27T10:00:00Z'),
  'the busy check is skipped when p_check_busy is false');
-- Pending requests hold their slot; a declined one does not. Cross-service: a 240 minute session blocks the hours it covers.
insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes)
values (pg_temp.id('C5'), pg_temp.id('BSET'), pg_temp.id('SSET'), 'pending', '2026-10-28T13:00:00+00', '2026-10-28T14:00:00+00', '2026-10-28T14:30:00+00', 'UTC', 60);
insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, decided_at)
values (pg_temp.id('C5'), pg_temp.id('BSET'), pg_temp.id('SSET'), 'rejected', '2026-10-28T16:00:00+00', '2026-10-28T17:00:00+00', '2026-10-28T17:00:00+00', 'UTC', 60, now());
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SSET', '2026-10-28T00:00:00Z', '2026-10-29T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c in ('2026-10-28T13:00:00Z', '2026-10-28T14:00:00Z')),
  'a pending request holds its slot and the hour it overlaps');
select pg_temp.check(exists (select 1 from pg_temp.candidates('SSET', '2026-10-28T00:00:00Z', '2026-10-29T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c = '2026-10-28T16:00:00Z'),
  'a declined request does not hold its slot');
insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, decided_at)
values (pg_temp.id('C5'), pg_temp.id('BSET'), pg_temp.id('SSET240'), 'approved', '2026-10-29T09:00:00+00', '2026-10-29T13:00:00+00', '2026-10-29T13:30:00+00', 'UTC', 240, now());
select pg_temp.check(not exists (select 1 from pg_temp.candidates('SSET', '2026-10-29T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c in ('2026-10-29T10:00:00Z', '2026-10-29T12:00:00Z', '2026-10-29T13:00:00Z')),
  'a 240 minute booking of another service blocks the hours it covers');
select pg_temp.check(exists (select 1 from pg_temp.candidates('SSET', '2026-10-29T00:00:00Z', '2026-10-30T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c = '2026-10-29T14:00:00Z'),
  'the first hour after the long booking and its buffer is offered');
-- A business that has its own bookings elsewhere keeps its slots: another business never blocks (the exclusion is per business).
select pg_temp.check(exists (select 1 from pg_temp.candidates('SB2', '2026-10-27T00:00:00Z', '2026-10-28T00:00:00Z', true, '2026-10-20T00:00:00Z') c where c = '2026-10-27T10:00:00Z'),
  'another business keeps its slots');
-- Load bound (§4): a 31-day window of a 15 minute session on a full-day rule is set-based and bounded by 31 x 96.
select pg_temp.check(
  (select count(*) between 2800 and 2976 from pg_temp.candidates('S15', '2026-10-20T00:00:00Z', '2026-11-20T00:00:00Z', true, '2026-10-20T00:00:00Z')),
  'a 31 day window yields at most 2 976 rows, and every one of the day (no cap)');

-- Services and the ranges of the shared generator for the weekly read (§1.7.2).
select pg_temp.check(
  (select (pg_temp.slots_shared('SD', pg_temp.this_monday()))->>'bookable') = 'true',
  'a bookable week reads as bookable');
select pg_temp.expect_hint($q$select pg_temp.slots_shared('SD', pg_temp.this_monday() + 1)$q$, 'booking_range_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.slots_shared('SD', pg_temp.this_monday() - 14)$q$, 'booking_range_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.slots_shared('SD', pg_temp.this_monday() + 372)$q$, 'booking_range_invalid', '422');
select pg_temp.check(
  (select (pg_temp.slots_shared('SD', pg_temp.this_monday() + 371))->>'bookable') = 'true'
   and (select (pg_temp.slots_shared('SD', pg_temp.this_monday() - 7))->>'bookable') = 'true',
  'the readable week range is one week back and 53 weeks forward');
select pg_temp.check(
  (select j->>'bookable' = 'true' and j->>'reason' is null and j->>'time_zone' = 'Europe/Lisbon' and (j->>'session_minutes')::int = 60
       and j->>'week_start' = pg_temp.this_monday()::text and j->>'horizon_ends_at' is not null
       and pg_temp.has_keys(j, array['bookable','reason','time_zone','session_minutes','week_start','horizon_ends_at','slots'])
       and not exists (select 1 from jsonb_array_elements_text(j->'slots') s
                        where s::timestamptz < (pg_temp.this_monday()::timestamp at time zone 'UTC')
                           or s::timestamptz >= (pg_temp.this_monday()::timestamp at time zone 'UTC') + interval '7 days')
   from (select pg_temp.slots_shared('SD', pg_temp.this_monday()) as j) x),
  'a bookable week has the shape of Appendix A.3');
select pg_temp.check(
  (select j = jsonb_build_object('bookable', false, 'reason', 'unavailable', 'time_zone', null, 'session_minutes', null,
                                 'week_start', pg_temp.this_monday()::text, 'horizon_ends_at', null, 'slots', '[]'::jsonb)
   from (select pg_temp.slots_shared('SPAUS', pg_temp.this_monday()) as j) x),
  'a paused service answers the all-null unavailable week');
select pg_temp.check(
  (select j->>'reason' = 'unavailable' and j->'slots' = '[]'::jsonb from (select pg_temp.slots_shared('SU', pg_temp.this_monday()) as j) x)
  and (select j->>'reason' = 'unavailable' from (select public.booking_slots_shared(gen_random_uuid(), pg_temp.this_monday()) as j) x)
  and (select j->>'reason' = 'unavailable' from (select pg_temp.slots_shared('SOWN', pg_temp.this_monday()) as j) x)
  and (select j->>'reason' = 'unavailable' from (select pg_temp.slots_shared('SBB', pg_temp.this_monday()) as j) x),
  'an unlisted business, an unknown service, an ownerless one and one with a banned owner all look the same');
select pg_temp.check(
  (select j->>'reason' = 'no_schedule' and j->>'time_zone' is null and (j->>'session_minutes')::int = 60 and j->'slots' = '[]'::jsonb
   from (select pg_temp.slots_shared('SN', pg_temp.this_monday()) as j) x),
  'a business without a zone is no_schedule with its session length and no zone');

-- ── BOOKINGS: create (§1.7.3) ──────────────────────────────────────────────────────────────
-- C1 books the first hour of D1 with a note and a zone of their own.
select pg_temp.act('C1'); set local role authenticated;
select set_config('test.b_c1', (pg_temp.book('SA', pg_temp.day('D1'), '10:00', 'standard', 'Quero falar de vistos', 'Europe/Madrid'))->>'id', false);
select pg_temp.check(
  (select status = 'pending' and mode = 'standard' and starts_at = pg_temp.at_local(pg_temp.day('D1'), '10:00')
       and ends_at = starts_at + interval '60 minutes' and busy_until = ends_at and time_zone = 'Europe/Lisbon'
       and customer_time_zone = 'Europe/Madrid' and zone_assumed = false and duration_minutes = 60
       and price = 0 and currency is null and decided_at is null
     from public.bookings where id = pg_temp.id('b_c1')),
  'a request is born pending, with the snapshots of the slot and the customer zone');
select pg_temp.check(
  (select pg_temp.has_keys(j, array['id','status','mode','starts_at','ends_at','time_zone','customer_time_zone','zone_assumed','duration_minutes',
           'price','currency','customer_note','decision_reason','cancel_reason','cancelled_by','created_at','decided_at','viewer_role','service','business','customer','can'])
       and j->>'viewer_role' = 'customer' and j->'customer' = 'null'::jsonb and j->>'customer_note' = 'Quero falar de vistos'
       and j->'service'->>'title' = 'Sessão de orientação' and j->'business'->>'name' = 'Negócio B'
       and j->'business'->>'owner_id' = pg_temp.id('OW')::text
       and (j->'can'->>'cancel')::boolean and not (j->'can'->>'approve')::boolean and not (j->'can'->>'reject')::boolean
       and not (j->'can'->>'calendar')::boolean and (j->'can'->>'message')::boolean and not (j->'can'->>'book_again')::boolean
   from (select pg_temp.j($q$pg_temp.book('SA', pg_temp.day('D1'), '10:00', 'standard', 'Quero falar de vistos', 'Europe/Madrid')$q$) as j) x),
  'booking_item has every key, the customer view and the can flags of a pending request');
-- The replay of the same request is the same booking: no second row and no second notification (A24).
select pg_temp.check(
  (select (pg_temp.book('SA', pg_temp.day('D1'), '10:00', 'standard', 'Quero falar de vistos', 'Europe/Madrid'))->>'id') = current_setting('test.b_c1')
  and (select count(*) from public.bookings where user_id = pg_temp.id('C1') and business_id = pg_temp.id('B')) = 1,
  'a replayed request returns the same booking');
reset role;
select pg_temp.check((select count(*) from public.notifications where booking_id = pg_temp.id('b_c1')) = 1,
  'the replay wrote no second notification (the owner was told once)');
select pg_temp.act('C2'); set local role authenticated;
-- Refused slots: a taken slot (also taken by another service of the same business), a slot outside the rules,
-- off the grid, past the horizon, in the past, or at NULL.
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D1'), '10:00')$q$, 'booking_slot_taken', '409');
select pg_temp.expect_hint($q$select pg_temp.book('SLONG', pg_temp.day('D1'), '09:00')$q$, 'booking_slot_taken', '409');
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D1'), '08:00')$q$, 'booking_slot_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D1'), '10:15')$q$, 'booking_slot_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D1') + 100, '10:00')$q$, 'booking_slot_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D1') - 10, '10:00')$q$, 'booking_slot_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.book_at('SA', null)$q$, 'booking_slot_invalid', '422');
-- Modes while video is closed (A3): standard only for 'off' and 'optional', 'video' is refused everywhere.
select pg_temp.expect_hint($q$select pg_temp.book('SOPT', pg_temp.day('D2'), '10:00', 'video')$q$, 'booking_mode_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D2'), '10:00', 'video')$q$, 'booking_mode_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.book('SONLY', pg_temp.day('D2'), '10:00', 'standard')$q$, 'booking_mode_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D2'), '10:00', 'bogus')$q$, 'booking_mode_invalid', '422');
-- Notes: at most 500 characters, text_is_clean; a blank note is no note and an unreadable zone is no zone (never an error).
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D2'), '10:00', 'standard', repeat('n', 501))$q$, 'booking_note_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D2'), '10:00', 'standard', 'Nota' || chr(8238))$q$, 'booking_note_invalid', '422');
select set_config('test.b_c2', (pg_temp.book('SA', pg_temp.day('D1'), '16:00', 'standard', '   ', 'posix/Europe/Madrid'))->>'id', false);
reset role;
select pg_temp.check(not exists (select 1 from public.booking_notes where booking_id = pg_temp.id('b_c2')),
  'a blank note is stored nowhere');
select pg_temp.check((select customer_time_zone is null from public.bookings where id = pg_temp.id('b_c2')),
  'an unreadable customer zone is dropped, not refused');
select pg_temp.act('C2'); set local role authenticated;
-- Refusals by who is asking (A9, A27): own service, unknown or unlisted services, unlisted or ownerless or banned businesses,
-- no schedule, blocks, banned customers.
reset role;
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D1'), '13:00')$q$, 'booking_own_service', '403');
reset role;
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.book('NOSUCH', pg_temp.day('D1'), '10:00')$q$, 'booking_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.book('SPEND', pg_temp.day('D1'), '10:00')$q$, 'booking_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.book('SPAUS', pg_temp.day('D1'), '10:00')$q$, 'booking_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.book('SARC', pg_temp.day('D1'), '10:00')$q$, 'booking_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.book('SREJ', pg_temp.day('D1'), '10:00')$q$, 'booking_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.book('SU', pg_temp.day('D1'), '10:00')$q$, 'booking_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.book('SOWN', pg_temp.day('D1'), '10:00')$q$, 'booking_unavailable', '404');
-- C2 holds a request on this very slot, so the replay (step 3) would answer with it; C4 has none there.
select pg_temp.expect_hint($q$select pg_temp.book('SBB', pg_temp.day('D2'), '10:00')$q$, 'booking_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.book('SN', pg_temp.day('D1'), '10:00')$q$, 'booking_unavailable', '404');
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D1'), '10:00')$q$, 'booking_slot_taken', '409');
reset role;
select pg_temp.act('BL'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D2'), '10:00')$q$, 'booking_unavailable', '404');
reset role;
select pg_temp.act('BM'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D2'), '10:00')$q$, 'booking_unavailable', '404');
reset role;
select pg_temp.act('BAN'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D2'), '10:00')$q$, 'account_blocked', '403');
reset role;
-- Compliance is checked before anything else (A9): a pending compliance answers 423 for every request.
select set_config('test.pending_compliance', 'true', false);
select pg_temp.act('C3'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D2'), '10:00')$q$, 'compliance_pending', '423');
reset role;
select set_config('test.pending_compliance', 'false', false);

-- Per-customer caps at one business (A5): three pending requests, a fourth is refused while another business accepts.
select pg_temp.act('C3'); set local role authenticated;
select set_config('test.b_c3a', (pg_temp.book('SA', pg_temp.day('D1'), '11:00'))->>'id', false);
select set_config('test.b_c3b', (pg_temp.book('SA', pg_temp.day('D1'), '12:00'))->>'id', false);
select set_config('test.b_c3c', (pg_temp.book('SA', pg_temp.day('D1'), '13:00'))->>'id', false);
select pg_temp.expect_hint($q$select pg_temp.book('SA', pg_temp.day('D1'), '14:00')$q$, 'booking_limit_reached', '409', 'pending');
select pg_temp.check((select (pg_temp.book('SB2', pg_temp.day('D1'), '10:00'))->>'status') = 'pending', 'another business still accepts a request');
select pg_temp.check((select (pg_temp.cancel('b_c3a'))->>'cancelled_by') = 'customer', 'cancelling one request frees a place');
select set_config('test.b_c3d', (pg_temp.book('SA', pg_temp.day('D1'), '14:00'))->>'id', false);
reset role;
-- An auto-confirmed service is limited only by the open cap of ten (A5). C4 has nine on D2 and a tenth on D3.
select pg_temp.act('C4'); set local role authenticated;
do $$
begin
  for h in 9 .. 17 loop
    perform pg_temp.book('SAUTO', pg_temp.day('D2'), lpad(h::text, 2, '0') || ':00');
  end loop;
end $$;
select set_config('test.b_c4a', (pg_temp.book('SAUTO', pg_temp.day('D3'), '14:00'))->>'id', false);
select pg_temp.check((select status = 'approved' and decided_at is not null from public.bookings where id = pg_temp.id('b_c4a')),
  'an auto-confirmed request is approved at once, with its decision time');
select pg_temp.expect_hint($q$select pg_temp.book('SAUTO', pg_temp.day('D3'), '12:00')$q$, 'booking_limit_reached', '409', 'open');
select pg_temp.check((select (pg_temp.book('SB2', pg_temp.day('D2'), '09:00'))->>'status') = 'pending', 'the open cap is per business');
reset role;

-- Video (A3) is closed here: the menu reports every video mode as off and an 'only' service is not bookable.
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.check((select (pg_temp.menu('B'))->>'video_available') = 'false', 'video is closed for the business');
select pg_temp.check((select s->>'video_mode' from jsonb_array_elements(pg_temp.menu('B')->'services') s where s->>'id' = pg_temp.id('SOPT')::text) = 'off',
  'an optional service reports video off while video is closed');
select pg_temp.check((select (s->>'bookable')::boolean = false from jsonb_array_elements(pg_temp.menu('B')->'services') s where s->>'id' = pg_temp.id('SONLY')::text),
  'a video-only service is not bookable while video is closed');
reset role;

-- ── BOOKINGS: decide (§1.7.4) and cancel (§1.7.5) ──────────────────────────────────────────
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((select pg_temp.decide('b_c1', 'approve')->>'status') = 'approved', 'the specialist approves a request');
select pg_temp.expect_hint($q$select pg_temp.decide('b_c1', 'approve')$q$, 'booking_state_invalid', '409');
select pg_temp.expect_hint($q$select pg_temp.decide('b_c2', 'maybe')$q$, 'booking_decision_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.decide('b_c2', 'reject', repeat('r', 301))$q$, 'booking_reason_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.decide('b_c2', 'reject', 'Motivo' || chr(8238))$q$, 'booking_reason_invalid', '422');
select pg_temp.check((select pg_temp.decide('b_c2', 'reject', '  Sem disponibilidade  ')->>'decision_reason') = 'Sem disponibilidade', 'a rejection keeps its trimmed reason');
select pg_temp.check((select (pg_temp.decide('b_c3b', 'approve', 'ignorado'))->>'decision_reason') is null, 'an approval never stores a reason');
select pg_temp.check((select (pg_temp.decide('b_c3c', 'reject', 'Sem disponibilidade'))->>'status') = 'rejected', 'a request is rejected');
select pg_temp.check((select (pg_temp.decide('b_c3d', 'reject', '   '))->>'decision_reason') is null, 'a blank rejection reason is no reason');
-- A refused decision costs nothing from the limiter: the counter moved only for the decisions that were made.
reset role;
select pg_temp.check(
  (select coalesce(sum(hits), 0) from public.community_rate_limits where actor_id = pg_temp.id('OW') and action = 'booking.approve') = 2
  and (select coalesce(sum(hits), 0) from public.community_rate_limits where actor_id = pg_temp.id('OW') and action = 'booking.reject') = 3,
  'only decisions made count, approvals and rejections each against their own budget');
select pg_temp.act('OW'); set local role authenticated;
-- A request whose start has passed is expired: approve and reject are both refused (E11).
select pg_temp.expect_hint($q$select pg_temp.decide('F_EXP', 'approve')$q$, 'booking_expired', '409');
select pg_temp.expect_hint($q$select pg_temp.decide('F_EXP', 'reject')$q$, 'booking_expired', '409');
-- The customer blocked the specialist, or the customer is banned: approve is refused, reject is not refused (A9).
select pg_temp.expect_hint($q$select pg_temp.decide('F_BM', 'approve')$q$, 'booking_unavailable', '409');
select pg_temp.expect_hint($q$select pg_temp.decide('F_BAN', 'approve')$q$, 'booking_unavailable', '409');
-- Compliance pending on the specialist: approve refused (423), reject allowed.
select set_config('test.pending_compliance', 'true', false);
select pg_temp.expect_hint($q$select pg_temp.decide('F_OK', 'approve')$q$, 'compliance_pending', '423');
select pg_temp.check((select (pg_temp.decide('F_OK', 'reject', 'Sem vaga'))->>'status') = 'rejected', 'rejecting is not refused by compliance');
select set_config('test.pending_compliance', 'false', false);
reset role;
-- Strangers and the customer themselves cannot decide: the same answer as a missing booking.
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.decide('F_TRANS', 'approve')$q$, 'booking_unavailable', '404');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.decide('F_TRANS', 'approve')$q$, 'booking_unavailable', '404');
select pg_temp.expect_hint($q$select public.booking_decide(gen_random_uuid(), 'approve', null)$q$, 'booking_unavailable', '404');
reset role;
-- A banned owner can still reject (no ban gate on reject) but cannot approve (403, its own gate).
select pg_temp.act('OB'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.decide('F_BB', 'approve')$q$, 'account_blocked', '403');
select pg_temp.check((select (pg_temp.decide('F_BB', 'reject', 'Conta em análise'))->>'status') = 'rejected', 'a banned owner may still decline');
reset role;

-- Cancel: the customer until the start (reason optional), the specialist only an approved one with a reason of 3 to 300 characters.
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.check((select (pg_temp.cancel('F_C2A'))->>'cancelled_by') = 'customer', 'the customer cancels an approved future booking');
select pg_temp.expect_hint($q$select pg_temp.cancel('F_PAST')$q$, 'booking_state_invalid', '409');
select pg_temp.expect_hint($q$select pg_temp.cancel('F_OK', repeat('c', 301))$q$, 'booking_reason_invalid', '422');
reset role;
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.cancel('F_C2B')$q$, 'booking_reason_required', '422');
select pg_temp.expect_hint($q$select pg_temp.cancel('F_C2B', 'ab')$q$, 'booking_reason_required', '422');
select pg_temp.expect_hint($q$select pg_temp.cancel('F_PEND_SPEC', 'Motivo qualquer')$q$, 'booking_state_invalid', '409');
select pg_temp.check((select (pg_temp.cancel('F_C2B', 'abc'))->>'cancelled_by') = 'specialist', 'the specialist cancels an approved booking with a reason');
select pg_temp.check((select cancel_reason = 'abc' and cancelled_at is not null from public.bookings where id = pg_temp.id('F_C2B')), 'the reason and the time are stored');
reset role;
select pg_temp.act('BAN'); set local role authenticated;
select pg_temp.check((select (pg_temp.cancel('F_BAN'))->>'status') = 'cancelled', 'a banned customer may still withdraw (cancel is never refused)');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.cancel('b_c1')$q$, 'booking_unavailable', '404');
reset role;
select pg_temp.check((select coalesce(sum(hits), 0) from public.community_rate_limits where actor_id = pg_temp.id('C2') and action = 'booking.cancel') = 1,
  'only accepted cancellations count against booking.cancel');

-- ── BOOKINGS: the reads (§1.7.1, §1.7.6) ───────────────────────────────────────────────────
-- A read writes nothing: the limiter's table is the same before and after every read below.
select set_config('test.rl_before', (select count(*)::text from public.community_rate_limits), false);
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.check(pg_temp.has_keys(pg_temp.menu('B'), array['business','bookable','reason','video_available','services'])
  and pg_temp.menu('B')->'business'->>'name' = 'Negócio B' and pg_temp.menu('B')->'business'->>'time_zone' = 'Europe/Lisbon'
  and (pg_temp.menu('B')->>'bookable')::boolean and pg_temp.menu('B')->>'reason' is null,
  'a customer may book with B, and the menu says so');
select pg_temp.check(
  (select array_agg(s->>'id' order by s->>'id') from jsonb_array_elements(pg_temp.menu('B')->'services') s)
  = (select array_agg(x::text order by x::text) from unnest(array[pg_temp.id('SA'), pg_temp.id('SAUTO'), pg_temp.id('SOPT'), pg_temp.id('SONLY'), pg_temp.id('SLONG')]) x),
  'a customer sees the listed services and no others');
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.list_bookings('customer', 'upcoming')->'items') i
  where i->>'id' = current_setting('test.b_c1') and (i->'can'->>'cancel')::boolean and (i->'can'->>'calendar')::boolean),
  'the approved request is cancellable and can go to a calendar');
select pg_temp.check(pg_temp.list_bookings('customer', 'upcoming')->>'next_cursor' is null, 'a short list has no next page');
select pg_temp.expect_hint($q$select pg_temp.list_bookings('customer', 'requests')$q$, 'booking_list_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.list_bookings('admin', 'upcoming')$q$, 'booking_list_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.list_bookings('specialist', 'past')$q$, 'booking_list_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.list_bookings(null, null)$q$, 'booking_list_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.list_bookings('customer', 'upcoming', 30, null, 'OW')$q$, 'booking_list_invalid', '422');
select pg_temp.expect_hint($q$select pg_temp.list_bookings('customer', 'upcoming', 30, 'garbage')$q$, 'booking_list_invalid', '422');
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.list_bookings(null, null, null, null, 'OW')->'items') i
  where i->>'id' = current_setting('test.b_c1') and i->>'viewer_role' = 'customer'),
  'the counterpart scope lists every booking with one business, as the customer sees it');
reset role;
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.check(jsonb_array_length(pg_temp.list_bookings('customer', 'upcoming')->'items') = 0, 'a stranger has no bookings');
select pg_temp.check(jsonb_array_length(pg_temp.list_bookings(null, null, null, null, 'C1')->'items') = 0, 'a stranger sees no booking between two other people');
select pg_temp.expect_hint($q$select pg_temp.menu('BU')$q$, 'booking_unavailable', '404');
select pg_temp.expect_state($q$select customer_note from public.booking_notes$q$, '42501');
reset role;
-- The menus of the other cases: the owner of an unlisted business, a business without a zone, a banned owner,
-- an ownerless business and a blocked customer each get their reason and never more.
select pg_temp.act('OU'); set local role authenticated;
select pg_temp.check((pg_temp.menu('BU')->>'reason') = 'own_service' and not (pg_temp.menu('BU')->>'bookable')::boolean,
  'the owner of an unlisted business is told it is their own page (own_service comes first)');
reset role;
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.check((pg_temp.menu('BU')->>'reason') = 'unavailable' and not (pg_temp.menu('BU')->>'bookable')::boolean,
  'an administrator sees the business state of an unlisted business');
reset role;
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((pg_temp.menu('B')->>'reason') = 'own_service' and not (pg_temp.menu('B')->>'bookable')::boolean,
  'the owner sees the own-service reason');
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.menu('B')->'services') s where s->>'id' = pg_temp.id('SPEND')::text)
  and exists (select 1 from jsonb_array_elements(pg_temp.menu('B')->'services') s where s->>'id' = pg_temp.id('SPAUS')::text)
  and exists (select 1 from jsonb_array_elements(pg_temp.menu('B')->'services') s where s->>'id' = pg_temp.id('SREJ')::text)
  and not exists (select 1 from jsonb_array_elements(pg_temp.menu('B')->'services') s where s->>'id' = pg_temp.id('SARC')::text),
  'the owner sees pending, paused and rejected services, never archived ones');
select pg_temp.check(
  (select array_agg(t.s->>'id' order by t.o) from jsonb_array_elements(pg_temp.menu('B')->'services') with ordinality as t(s, o))
  = (select array_agg(id::text order by created_at desc, id desc) from public.services where business_id = pg_temp.id('B') and archived_at is null),
  'the services are ordered newest first, id as the tie-break');
select pg_temp.check(pg_temp.list_bookings('specialist', 'requests')->'items' is not null and
  exists (select 1 from jsonb_array_elements(pg_temp.list_bookings('specialist', 'requests')->'items') i
  where i->>'id' = pg_temp.id('F_PEND_SPEC')::text and (i->'can'->>'approve')::boolean and (i->'can'->>'reject')::boolean
    and not (i->'can'->>'cancel')::boolean and i->>'viewer_role' = 'specialist'),
  'a pending request is approved or rejected by the specialist, never cancelled');
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.list_bookings('specialist', 'upcoming')->'items') i
  where i->>'id' = current_setting('test.b_c1') and (i->'can'->>'cancel')::boolean and (i->'can'->>'calendar')::boolean
    and i->'customer'->>'id' = pg_temp.id('C1')::text and i->>'customer_note' = 'Quero falar de vistos'),
  'the specialist sees the customer, the note and the can flags of an approved booking');
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.list_bookings('specialist', 'history')->'items') i
  where i->>'id' = pg_temp.id('F_EXP')::text and i->>'status' = 'cancelled' and i->>'cancelled_by' = 'system' and i->>'cancel_reason' = 'expired'),
  'an expired request is reported as cancelled by the system (A25)');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.list_bookings('specialist', 'requests')->'items') i where i->>'status' <> 'pending'),
  'the requests scope holds only pending requests');
select pg_temp.check((select count(*) from jsonb_array_elements(pg_temp.list_bookings('specialist', 'requests')->'items') i) >= 1,
  'the requests scope is not empty for this business');
reset role;
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.menu('BU')$q$, 'booking_unavailable', '404');
select pg_temp.check((pg_temp.menu('BN')->>'reason') = 'no_schedule' and not (pg_temp.menu('BN')->>'bookable')::boolean,
  'a business without a zone is no_schedule');
select pg_temp.check((pg_temp.menu('BB')->>'reason') = 'unavailable', 'a business whose owner is banned is unavailable');
select pg_temp.check((pg_temp.menu('BOWN')->>'reason') = 'unavailable', 'a business without an owner is unavailable');
select pg_temp.check((pg_temp.menu('BD')->>'reason') is null and (pg_temp.menu('BD')->>'bookable')::boolean, 'a business with a schedule is bookable');
reset role;
select pg_temp.act('BL'); set local role authenticated;
select pg_temp.check((pg_temp.menu('B')->>'reason') = 'unavailable', 'a customer blocked by the owner is unavailable');
reset role;
select pg_temp.act('BM'); set local role authenticated;
select pg_temp.check((pg_temp.menu('B')->>'reason') = 'unavailable', 'a customer who blocked the owner is unavailable too (symmetric)');
reset role;
-- Refusals of the staff and owner paths: compliance answers 423, a stranger has no business.
select set_config('test.pending_compliance', 'true', false);
select pg_temp.act('OR'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon'))$q$, 'compliance_pending', '423');
reset role;
select set_config('test.pending_compliance', 'false', false);
select pg_temp.act('ST'); set local role authenticated;
select pg_temp.expect_hint($q$select public.availability_get()$q$, 'business_required', '404');
reset role;
select pg_temp.check((select count(*)::text from public.community_rate_limits) = current_setting('test.rl_before'),
  'the reads and the refused calls wrote no limiter row');

-- The customer who was refused a cancellation still sees the past and the declined request with its reason.
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.list_bookings('customer', 'past')->'items') i
  where i->>'id' = pg_temp.id('F_PAST')::text and not (i->'can'->>'cancel')::boolean),
  'a past booking cannot be cancelled');
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.list_bookings('customer', 'past')->'items') i
  where i->>'id' = current_setting('test.b_c2') and i->>'decision_reason' = 'Sem disponibilidade' and (i->'can'->>'book_again')::boolean),
  'a declined request keeps its reason and can be booked again');
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.list_bookings('customer', 'past')->'items') i
  where i->>'id' = current_setting('test.b_c2') and i->>'customer_note' is null and i->'service'->>'title' = 'Sessão de orientação'),
  'a blank note is shown as no note');
reset role;

-- A customer with more upcoming bookings than one page is read page by page, every booking once (cursor, A26).
select pg_temp.act('C4'); set local role authenticated;
do $$
declare
  cur text := null;
  page jsonb;
  seen text[] := '{}';
  n integer := 0;
begin
  loop
    page := pg_temp.list_bookings('customer', 'upcoming', 2, cur);
    n := n + 1;
    seen := seen || array(select i->>'id' from jsonb_array_elements(page->'items') i);
    cur := page->>'next_cursor';
    exit when cur is null or n > 20;
  end loop;
  if cardinality(seen) <> 11 or (select count(distinct x) from unnest(seen) x) <> 11 then
    raise exception 'PAGINATION: % rows over % pages, % distinct (wanted 11 each once)', cardinality(seen), n,
      (select count(distinct x) from unnest(seen) x);
  end if;
end $$;
select pg_temp.check(jsonb_array_length(pg_temp.list_bookings('customer', 'upcoming', 0)->'items') = 1
  and pg_temp.list_bookings('customer', 'upcoming', 0)->>'next_cursor' is not null,
  'a limit below one reads one row, with a cursor for the next');
select pg_temp.check(jsonb_array_length(pg_temp.list_bookings('customer', 'upcoming', null)->'items') = 11,
  'an absent limit reads thirty rows, which is all eleven here');
-- A cancellation that would be refused for compliance is not refused for a customer (§1.0.3).
select set_config('test.pending_compliance', 'true', false);
select pg_temp.check((pg_temp.cancel('b_c4a'))->>'status' = 'cancelled', 'a customer may cancel under compliance');
select set_config('test.pending_compliance', 'false', false);
reset role;

-- ── HUB (§1.10) ────────────────────────────────────────────────────────────────────────────
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check(pg_temp.has_keys(pg_temp.j($q$public.hub_overview()$q$),
  array['today_appointments', 'pending_requests', 'services_count', 'upcoming_appointments']), 'hub_overview keeps its keys');
select pg_temp.check((pg_temp.j($q$public.hub_overview()$q$)->>'pending_requests')::int =
  (select count(*) from public.bookings where business_id = pg_temp.id('B') and status = 'pending' and starts_at > now()),
  'pending_requests counts the requests still ahead');
select pg_temp.check((pg_temp.j($q$public.hub_overview()$q$)->>'services_count')::int =
  (select count(*) from public.services where business_id = pg_temp.id('B') and archived_at is null),
  'services_count leaves out the archived services');
select pg_temp.check((select pg_temp.has_keys(i, array['id', 'status', 'starts_at', 'ends_at', 'time_zone', 'zone_assumed', 'mode',
                              'client_id', 'client_name', 'client_avatar', 'service_title'])
                        from jsonb_array_elements(pg_temp.j($q$public.hub_overview()$q$)->'upcoming_appointments') i limit 1),
  'an upcoming appointment carries the Hub keys');
select pg_temp.check(pg_temp.has_keys(pg_temp.j($q$public.hub_finance_summary()$q$),
  array['currency_totals', 'free_bookings', 'pending_requests', 'recent']), 'hub_finance_summary keeps its keys');
select pg_temp.check(not (pg_temp.j($q$public.hub_finance_summary()$q$) ? 'unpriced_bookings'), 'the unpriced count is gone');
select pg_temp.check(position('booking_date' in pg_temp.j($q$public.hub_finance_summary()$q$)::text) = 0
  and position('service_price' in pg_temp.j($q$public.hub_overview()$q$)::text) = 0
  and position('service_currency' in pg_temp.j($q$public.hub_client_detail(pg_temp.id('C2'))$q$)::text) = 0,
  'no Hub payload carries the legacy booking_date or the service snapshots');
reset role;
-- Earnings are read from the booking's own price (the snapshot), never from the service's price today (§1.10).
select pg_temp.act_none();
update public.services set price = 99 where id = pg_temp.id('SAUTO');
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((select (e->>'all_time_total')::numeric from jsonb_array_elements(pg_temp.j($q$public.hub_finance_summary()$q$)->'currency_totals') e
                      where e->>'currency' = 'EUR') = 49.90,
  'earnings are the price each booking was made at, not the price the service has today');
select pg_temp.check((pg_temp.j($q$public.hub_finance_summary()$q$)->>'free_bookings')::int =
  (select count(*) from public.bookings where business_id = pg_temp.id('B') and status = 'completed' and (price is null or price = 0)),
  'free bookings are counted apart from the currency totals');
select pg_temp.check((select pg_temp.has_keys(i, array['id', 'status', 'starts_at', 'ends_at', 'time_zone', 'zone_assumed', 'mode', 'service_title',
                              'price', 'currency', 'created_at'])
                        from jsonb_array_elements(pg_temp.j($q$public.hub_client_detail(pg_temp.id('C2'))$q$)->'bookings') i limit 1),
  'a client''s bookings carry the Hub keys');
select pg_temp.check(jsonb_typeof(pg_temp.j($q$public.hub_analytics()$q$)) = 'object', 'hub_analytics answers');
select pg_temp.check((select count(*) from public.hub_clients()) >= 1, 'hub_clients lists the client of the business');
reset role;

-- ── VIDEO (A3): the switch and the pilot list, and every rule that depends on them ─────────
select pg_temp.act_none();
update public.platform_settings set bool_value = true where key = 'mentoring_video_bookings';
insert into public.mentoring_video_pilot (business_id) values (pg_temp.id('B2'));
select pg_temp.check(not public.video_bookings_open(pg_temp.id('B')) and public.video_bookings_open(pg_temp.id('B2')),
  'with a pilot list only the listed business is open');
delete from public.mentoring_video_pilot;
select pg_temp.check(public.video_bookings_open(pg_temp.id('B')) and public.video_bookings_open(pg_temp.id('BS')),
  'with the switch on and no pilot list, every business is open');
update public.platform_settings set bool_value = false where key = 'mentoring_video_bookings';
insert into public.mentoring_video_pilot (business_id) values (pg_temp.id('B2'));
select pg_temp.check(not public.video_bookings_open(pg_temp.id('B2')), 'a switch that is off closes the pilot list too');
delete from public.mentoring_video_pilot;
update public.platform_settings set bool_value = true where key = 'mentoring_video_bookings';
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.check((pg_temp.menu('B')->>'video_available')::boolean, 'video is open for the business');
select pg_temp.check((select s->>'video_mode' from jsonb_array_elements(pg_temp.menu('B')->'services') s where s->>'id' = pg_temp.id('SOPT')::text) = 'optional',
  'an optional service shows its mode while video is open');
select pg_temp.check((select (s->>'bookable')::boolean from jsonb_array_elements(pg_temp.menu('B')->'services') s where s->>'id' = pg_temp.id('SONLY')::text),
  'a video-only service is bookable while video is open');
select set_config('test.b_c1v', (pg_temp.book('SONLY', pg_temp.day('D1'), '17:00', 'video'))->>'id', false);
select pg_temp.check((select mode = 'video' and status = 'pending' from public.bookings where id = pg_temp.id('b_c1v')),
  'a video-only service takes a video booking');
select pg_temp.expect_hint($q$select pg_temp.book('SONLY', pg_temp.day('D1'), '15:00', 'standard')$q$, 'booking_mode_invalid', '422');
select set_config('test.b_c1o', (pg_temp.book('SOPT', pg_temp.day('D1'), '15:00', 'video'))->>'id', false);
select pg_temp.check((select mode = 'video' from public.bookings where id = pg_temp.id('b_c1o')), 'an optional service takes the video mode');
reset role;
select pg_temp.act('OS'); set local role authenticated;
select pg_temp.check((pg_temp.save_service('{"title":"Vídeo aberto","video_mode":"optional"}'::jsonb)->>'video_mode') = 'optional',
  'an owner may offer video once it is open');
reset role;
-- A pilot list that leaves the owner's business out closes video for that business again.
select pg_temp.act_none();
insert into public.mentoring_video_pilot (business_id) values (pg_temp.id('B'));
select pg_temp.act('OS'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.save_service('{"title":"Vídeo fechado","video_mode":"optional"}'::jsonb)$q$, 'service_field_invalid', '422', 'video_mode');
reset role;
select pg_temp.act_none();
delete from public.mentoring_video_pilot;
update public.platform_settings set bool_value = false where key = 'mentoring_video_bookings';

-- ── STATE: the transition trigger, the constraints and the deletes (A16, A17) ──────────────
select pg_temp.act_none();
-- Legal moves, all made by the database: a request is decided, then completed.
update public.bookings set status = 'approved', decided_at = now() where id = pg_temp.id('F_TRANS');
update public.bookings set status = 'completed' where id = pg_temp.id('F_TRANS');
select pg_temp.check((select status = 'completed' from public.bookings where id = pg_temp.id('F_TRANS')), 'an approved booking may be completed');
-- Illegal status moves, even for the definer and the trusted path.
select pg_temp.expect_any_error($q$update public.bookings set status = 'pending' where id = pg_temp.id('b_c1')$q$);
select pg_temp.expect_any_error($q$update public.bookings set status = 'approved' where id = pg_temp.id('b_c2')$q$);
select pg_temp.expect_any_error($q$update public.bookings set status = 'approved' where id = pg_temp.id('F_BAN')$q$);
-- Nothing that describes the slot or the customer's terms may change (a).
select pg_temp.expect_any_error($q$update public.bookings set mode = 'video' where id = pg_temp.id('b_c1')$q$);
select pg_temp.expect_any_error($q$update public.bookings set price = 1 where id = pg_temp.id('b_c1')$q$);
select pg_temp.expect_any_error($q$update public.bookings set currency = 'USD' where id = pg_temp.id('F_DONE')$q$);
select pg_temp.expect_any_error($q$update public.bookings set duration_minutes = 30 where id = pg_temp.id('b_c1')$q$);
select pg_temp.expect_any_error($q$update public.bookings set customer_time_zone = 'Europe/Paris' where id = pg_temp.id('b_c1')$q$);
select pg_temp.expect_any_error($q$update public.bookings set user_id = pg_temp.id('C3') where id = pg_temp.id('b_c1')$q$);
select pg_temp.expect_any_error($q$update public.bookings set created_at = created_at - interval '1 day' where id = pg_temp.id('b_c1')$q$);
select pg_temp.expect_any_error($q$update public.bookings set time_zone = 'Europe/Madrid' where id = pg_temp.id('b_c1')$q$);
-- A move of the slot is only the one-time re-anchor (c): this one moves the start without it.
select pg_temp.expect_any_error($q$update public.bookings set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour', busy_until = busy_until + interval '1 hour' where id = pg_temp.id('b_c1')$q$);
select pg_temp.expect_any_error($q$update public.bookings set zone_assumed = true where id = pg_temp.id('b_c1')$q$);
-- A decision time without a change of status (f).
select pg_temp.expect_any_error($q$update public.bookings set decided_at = now() where id = pg_temp.id('F_PEND_SPEC')$q$);
-- A service may leave a booking only through the foreign key's own actions (b).
select pg_temp.expect_any_error($q$update public.bookings set service_id = pg_temp.id('SAUTO') where id = pg_temp.id('b_c1')$q$);
-- A customer cannot hard-delete a booking (the grant is gone) and no one may write booking_notes directly.
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.expect_state($q$delete from public.bookings where id = pg_temp.id('b_c1')$q$, '42501');
reset role;
select pg_temp.act_none();
-- Deleting a service that has bookings keeps them, without the service (the foreign key's ON DELETE SET NULL).
delete from public.services where id = pg_temp.id('SDEL');
select pg_temp.check((select service_id is null and status = 'approved' from public.bookings where id = pg_temp.id('F_DEL')),
  'deleting a service keeps its bookings, without the service');
-- Deleting a business with services and bookings succeeds: the cascade removes its bookings.
delete from public.business_profiles where id = pg_temp.id('BDEL');
select pg_temp.check(not exists (select 1 from public.bookings where id = pg_temp.id('F_DEL')), 'deleting a business removes its bookings');
-- The exclusion constraint is the last guard: a second pending row over a held slot is refused (23P01) even with the guard out of the way.
select pg_temp.expect_state($q$insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes)
  values (pg_temp.id('C3'), pg_temp.id('B'), pg_temp.id('SA'), 'pending', pg_temp.at_local(pg_temp.day('D1'), '10:30'), pg_temp.at_local(pg_temp.day('D1'), '11:30'),
          pg_temp.at_local(pg_temp.day('D1'), '11:30'), 'Europe/Lisbon', 60)$q$, '23P01');
select pg_temp.expect_state($q$insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes)
  values (pg_temp.id('C3'), pg_temp.id('B'), pg_temp.id('SA'), 'approved', pg_temp.at_local(pg_temp.day('D1'), '15:30'), pg_temp.at_local(pg_temp.day('D1'), '16:30'),
          pg_temp.at_local(pg_temp.day('D1'), '16:30'), 'Europe/Lisbon', 60)$q$, '23P01');
select pg_temp.check((select count(*) from public.bookings where business_id = pg_temp.id('B') and status = 'rejected' and starts_at = pg_temp.at_local(pg_temp.day('D1'), '13:00')) = 1,
  'a rejected request never holds a slot');
-- The exclusion covers pending and approved rows only: a rejected row may sit over a held slot.
insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes, decided_at)
values (pg_temp.id('C3'), pg_temp.id('B'), pg_temp.id('SA'), 'rejected', pg_temp.at_local(pg_temp.day('D1'), '10:30'), pg_temp.at_local(pg_temp.day('D1'), '11:30'),
        pg_temp.at_local(pg_temp.day('D1'), '11:30'), 'Europe/Lisbon', 60, now());
select pg_temp.check((select count(*) from public.bookings where business_id = pg_temp.id('B') and status = 'rejected'
                        and starts_at = pg_temp.at_local(pg_temp.day('D1'), '10:30')) = 1, 'a rejected row over a held slot is allowed');

-- ── STATE: housekeeping (§1.7.12): bounded, one statement per action, idempotent ───────────
do $$
declare
  x0 bigint;
  x1 bigint;
  c0 bigint;
  r1 jsonb;
  r2 jsonb;
  r3 jsonb;
begin
  select count(*) into x0 from public.bookings where status = 'pending' and starts_at <= now();
  -- What housekeeping must complete: F_HDONE and F_PAST, plus — once the real clock has passed them — the
  -- two approved bookings the SLOTS section pins to 2026-10-27 and 2026-10-29 (its candidates run at a
  -- fixed "now", this does not). Counted here so the check holds on any date; F_HNOT stays out (below).
  select count(*) into c0 from public.bookings
   where status = 'approved' and starts_at <= now() - interval '30 minutes' and ends_at + interval '30 minutes' <= now();
  if c0 < 2 then
    raise exception 'HOUSEKEEPING fixture: % finished appointments, wanted at least F_HDONE and F_PAST', c0;
  end if;
  r1 := public.booking_housekeeping();
  if (r1->>'expired')::bigint <> least(500, x0) then
    raise exception 'HOUSEKEEPING first run expired % wanted % (500 per run)', r1->>'expired', least(500, x0);
  end if;
  select count(*) into x1 from public.bookings where status = 'pending' and starts_at <= now();
  r2 := public.booking_housekeeping();
  if (r2->>'expired')::bigint <> least(500, x1) then
    raise exception 'HOUSEKEEPING second run expired % wanted %', r2->>'expired', least(500, x1);
  end if;
  if exists (select 1 from public.bookings where status = 'pending' and starts_at <= now()) then
    raise exception 'HOUSEKEEPING left expired requests behind';
  end if;
  if (r1->>'specialist_unavailable')::int + (r2->>'specialist_unavailable')::int <> 2 then
    raise exception 'HOUSEKEEPING cancelled % ownerless bookings, wanted 2', (r1->>'specialist_unavailable')::int + (r2->>'specialist_unavailable')::int;
  end if;
  if (r1->>'completed')::int + (r2->>'completed')::int <> c0 then
    raise exception 'HOUSEKEEPING completed % appointments, wanted %', (r1->>'completed')::int + (r2->>'completed')::int, c0;
  end if;
  r3 := public.booking_housekeeping();
  if r3 <> '{"expired": 0, "completed": 0, "specialist_unavailable": 0}'::jsonb then
    raise exception 'HOUSEKEEPING is not idempotent: %', r3;
  end if;
end $$;
select pg_temp.check((select status = 'cancelled' and cancelled_by = 'system' and cancel_reason = 'expired' from public.bookings where id = pg_temp.id('F_EXP')),
  'an expired request is cancelled by the system with the expired code');
select pg_temp.check((select status = 'completed' from public.bookings where id = pg_temp.id('F_HDONE')), 'a finished appointment is completed');
select pg_temp.check((select status = 'completed' from public.bookings where id = pg_temp.id('F_PAST')), 'a past appointment is completed after its 30 minutes');
select pg_temp.check((select status = 'approved' from public.bookings where id = pg_temp.id('F_HNOT')), 'an appointment still inside its 30 minutes is kept');
select pg_temp.check((select status = 'cancelled' and cancel_reason = 'specialist_unavailable' and cancelled_by = 'system'
                        from public.bookings where id = pg_temp.id('F_OWNLESS_P')), 'a business without an owner cancels its requests');

-- ── VISIBILITY (A13, A34): the suggestions read states its own predicates ──────────────────
-- The suggested businesses are BSRC (lawyer, the same category). Its paused and archived services must not appear.
select pg_temp.check(position(pg_temp.id('SRC_OK')::text in public.get_cached_business_suggestions(pg_temp.id('BSUB'))::text) > 0,
  'a listed service of a suggested business is offered');
select pg_temp.check(position(pg_temp.id('SRC_PAUSED')::text in public.get_cached_business_suggestions(pg_temp.id('BSUB'))::text) = 0,
  'a paused service is not offered');
select pg_temp.check(position(pg_temp.id('SRC_ARC')::text in public.get_cached_business_suggestions(pg_temp.id('BSUB'))::text) = 0,
  'an archived service is not offered');

-- ── SECURITY REVIEW (2026-10-17) ───────────────────────────────────────────────────────────
-- Fresh people and pages, so no count above moves.
select pg_temp.act_none();
do $$
begin
  perform pg_temp.usr('SEC_C'); perform pg_temp.usr('SEC_V'); perform pg_temp.usr('SEC_O'); perform pg_temp.usr('SEC_X');
  perform pg_temp.usr('SEC_M'); perform pg_temp.usr('SEC_Z'); perform pg_temp.usr('SEC_Y');
  perform pg_temp.biz('BSEC', 'SEC_O', 'active', 'Europe/Lisbon');
  perform pg_temp.svc('SSEC', 'BSEC', 'Sessão segura');
  perform pg_temp.svc('SSECV', 'BSEC', 'Sessão por vídeo', 'active', 60, 0, null, 'auto', 'optional');
end $$;

-- Booking and withdrawing in a loop stops after three withdrawals a day with one specialist.
select pg_temp.act('SEC_C'); set local role authenticated;
do $$
declare v jsonb;
begin
  for i in 1 .. 3 loop
    v := pg_temp.book('SSEC', pg_temp.day('D1'), lpad((8 + i)::text, 2, '0') || ':00');
    perform public.booking_cancel((v->>'id')::uuid, null);
  end loop;
end $$;
select pg_temp.expect_hint($q$select pg_temp.book('SSEC', pg_temp.day('D1'), '15:00')$q$, 'booking_limit_reached', '409', 'withdrawn');
select pg_temp.check((select (pg_temp.book('SB2', pg_temp.day('D2'), '11:00'))->>'status') = 'pending', 'the withdrawal cap is per specialist');
reset role;

-- The same request twice returns the same booking (the replay), never a second one.
select pg_temp.act('SEC_Y'); set local role authenticated;
select pg_temp.check((select (pg_temp.book('SSEC', pg_temp.day('D2'), '16:00'))->>'id' = (pg_temp.book('SSEC', pg_temp.day('D2'), '16:00'))->>'id'),
  'a repeated request returns the booking already made');
reset role;

-- Face-to-face sessions: three made a day per person, cancelled ones included; standard ones are not counted.
update public.platform_settings set bool_value = true where key = 'mentoring_video_bookings';
select pg_temp.act('SEC_V'); set local role authenticated;
select set_config('test.v1', (pg_temp.book('SSECV', pg_temp.day('D2'), '09:00', 'video'))->>'id', false);
select pg_temp.book('SSECV', pg_temp.day('D2'), '10:00', 'video');
select pg_temp.book('SSECV', pg_temp.day('D2'), '11:00', 'video');
select pg_temp.check((public.booking_cancel(current_setting('test.v1')::uuid, null))->>'status' = 'cancelled', 'a face-to-face session is cancelled');
select pg_temp.expect_hint($q$select pg_temp.book('SSECV', pg_temp.day('D2'), '12:00', 'video')$q$, 'booking_limit_reached', '409', 'video_daily');
select pg_temp.check((select (pg_temp.book('SSECV', pg_temp.day('D2'), '13:00', 'standard'))->>'status') = 'approved',
  'the face-to-face cap leaves standard sessions alone');
reset role;
update public.platform_settings set bool_value = false where key = 'mentoring_video_bookings';

-- Moderation: a member who is not staff is refused before anything happens — no notice, no charge.
select set_config('test.notes_before', (select count(*)::text from public.notifications), false);
select pg_temp.act('SEC_M'); set local role authenticated;
select pg_temp.expect_state($q$select public.moderate_service(pg_temp.id('SSEC'), 'rejected', 'Mensagem falsa')$q$, '42501');
select pg_temp.expect_state($q$select public.moderate_service(pg_temp.id('SSEC'), 'active', null, now())$q$, '42501');
select pg_temp.expect_state($q$select * from public.fin_pending_approval_modules()$q$, '42501');
reset role;
select pg_temp.check((select count(*)::text from public.notifications) = current_setting('test.notes_before'),
  'a refused moderation writes no notification');
-- The moderator decides only on the version they reviewed: any other answers 409 service_changed.
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.expect_hint(format($q$select public.moderate_service(pg_temp.id('SSEC'), 'rejected', null, %L::timestamptz)$q$,
  (select updated_at - interval '1 second' from public.services where id = pg_temp.id('SSEC'))), 'service_changed', '409');
select pg_temp.check((select (public.moderate_service(s.id, 'rejected', 'Reveja o texto', s.updated_at))->>'status' = 'rejected'
                        from public.services s where s.id = pg_temp.id('SSEC')),
  'the version the moderator reviewed is decided');
reset role;

-- A ban and a block read the same in the flags: neither approve nor message.
select pg_temp.check((select bool_and(not (i.item->'can'->>'message')::boolean)
                        from public.booking_items(array[pg_temp.id('F_BAN'), pg_temp.id('F_BM')], pg_temp.id('OW'), 'specialist') i),
  'a banned customer and a customer who blocked the specialist read the same');
select pg_temp.check((select (i.item->'can'->>'message')::boolean
                        from public.booking_items(array[pg_temp.id('F_OK')], pg_temp.id('OW'), 'specialist') i),
  'any other customer can be messaged');

-- Pages: created only through specialist_register, for the caller; a direct UPDATE is an administrator's
-- (20261023100000). A page whose id is the caller's own id was never theirs to edit.
select pg_temp.act_none();
alter table public.business_profiles enable row level security;
grant select, insert, update on public.business_profiles to authenticated;
create policy t_bp_select on public.business_profiles for select using (true);
insert into public.business_profiles (id, owner_id, name, status) values (pg_temp.id('SEC_M'), pg_temp.id('SEC_V'), 'Página antiga', 'active');
-- Registering needs a photo on the profile (decision 8 of 2026-10-22); the fixture member has a name.
update public.profiles set avatar_url = '/media/avatars/sec-x.png' where id = pg_temp.id('SEC_X');
select pg_temp.act('SEC_X'); set local role authenticated;
select pg_temp.expect_state(format($q$insert into public.business_profiles (id, owner_id, name) values (%L, %L, 'Página alheia')$q$,
  pg_temp.id('SEC_X'), pg_temp.id('SEC_C')), '42501');
select pg_temp.expect_state(format($q$insert into public.business_profiles (owner_id, name) values (%L, 'Página própria')$q$, pg_temp.id('SEC_X')), '42501');
select public.specialist_register(array['lawyer'], (select id from public.continents where name = 'Europa'), '00000000-0000-0000-0000-00000000c0a1', null, null, null);
reset role;
select pg_temp.act('SEC_M'); set local role authenticated;
update public.business_profiles set name = 'Tomada' where id = pg_temp.id('SEC_M');
reset role;
select pg_temp.check((select name = 'Página antiga' from public.business_profiles where id = pg_temp.id('SEC_M')),
  'a page whose id is the caller''s own id is not theirs to edit');
select pg_temp.check(exists (select 1 from public.business_profiles where owner_id = pg_temp.id('SEC_X') and status = 'pending'),
  'a member creates their own page through specialist_register, pending');
drop policy t_bp_select on public.business_profiles;
alter table public.business_profiles disable row level security;

-- The schedule: a number that is not written as an integer is refused with the field's hint, not a cast error.
select pg_temp.act('SEC_O'); set local role authenticated;
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon', null, '[]',
  jsonb_build_object('min_notice_minutes', 240.0, 'max_advance_days', 90, 'buffer_minutes', 0, 'slot_step_minutes', 30)))$q$,
  'availability_settings_invalid', '422', 'min_notice_minutes');
select pg_temp.expect_hint($q$select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon',
  '[{"weekday": 1, "start_minute": 540.0, "end_minute": 600}]'::jsonb))$q$, 'availability_rules_invalid', '422');
-- The zone list is read by members and written by nobody.
select pg_temp.expect_state($q$insert into public.time_zone_names (name) values ('Mars/Olympus')$q$, '42501');
select pg_temp.check(public.is_supported_time_zone('Europe/Lisbon') and not public.is_supported_time_zone('Mars/Olympus'),
  'a member checks a zone against the list');
reset role;

-- Two legacy bookings that land on the same time once read in the zone (across the 2027-03-28 change in
-- Lisbon) are not moved: the save succeeds, reports both, and the page takes no new booking until settled.
select pg_temp.act_none();
do $$
begin
  perform pg_temp.biz('BSECZ', 'SEC_Z', 'active', null, 'none');
  perform pg_temp.svc('SSECZ', 'BSECZ', 'Antiga', 'active', 90);
  perform pg_temp.mk_booking('Z_A', 'C1', 'BSECZ', 'SSECZ', 'approved', timestamp '2027-03-28 00:30' at time zone 'UTC', 90, 'UTC', null, null, true);
  perform pg_temp.mk_booking('Z_B', 'C2', 'BSECZ', 'SSECZ', 'approved', timestamp '2027-03-28 02:00' at time zone 'UTC', 60, 'UTC', null, null, true);
end $$;
select pg_temp.act('SEC_Z'); set local role authenticated;
select pg_temp.check((select (select count(*) from jsonb_array_elements(r->'conflicts') c
                               where c->>'booking_id' in (pg_temp.id('Z_A')::text, pg_temp.id('Z_B')::text)) = 2
                        from (select pg_temp.save_avail(pg_temp.avail_with('Europe/Lisbon')) as r) x),
  'two legacy bookings that would collide in the zone are reported');
reset role;
select pg_temp.check((select bool_and(zone_assumed) from public.bookings where id in (pg_temp.id('Z_A'), pg_temp.id('Z_B'))),
  'neither legacy booking moved');
select pg_temp.act('C3'); set local role authenticated;
select pg_temp.check((select (pg_temp.menu('BSECZ'))->>'reason') = 'no_schedule', 'the page takes no new booking until they are settled');
reset role;

do $$ begin raise notice 'ALL SCHEDULING V2 TESTS PASSED'; end $$;
rollback;
