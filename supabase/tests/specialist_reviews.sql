-- Verified specialist reviews — the rules of 20261024140000_verified_specialist_reviews.sql (the
-- owner, 2026-10-24: only a customer with a confirmed booking may review; everyone may read), as
-- executable checks. Runs in BEGIN ... ROLLBACK on a DISPOSABLE database
-- (supabase/tests/run_platform_db_tests.sh), after the migration was applied twice on the committed
-- rows of reviews_legacy_rows.sql.
--
--   ACL        the RPCs, the reader, the guard; the trigger is attached; the backup is closed
--   LEGACY     the legacy reviews a confirmed session backs stay, linked to it; the rest moved aside
--   TABLE      nobody with a session writes the table: no insert, no update, no own delete; an
--              administrator still deletes; every member reads; anon reads nothing
--   GUARD      the table's own rule, whoever writes: the booking, its owner, its status, its time,
--              never one's own page; author, page, session and date never change; the server's clock
--   SUBMIT     review_submit: the confirmed session that has come, every refusal, one row per customer
--              (a second call edits), a block changes nothing, the limiter counts refused calls
--   READ       specialist_reviews: summary, viewer states, pages by cursor (ties included), the item
--              shape (never the booking), null for a page the caller may not see
--   DELETE     review_delete: only the caller's own review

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
-- No JWT: the trusted server-side path (a migration, the service role).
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
create function pg_temp.rows_of(p_sql text) returns integer language plpgsql as $$
declare n integer;
begin execute p_sql; get diagnostics n = row_count; return n; end $$;
create function pg_temp.keys_of(p jsonb) returns text[] language sql immutable as $$
  select array_agg(k order by k) from jsonb_object_keys(p) k
$$;
-- A refusal of review_submit / review_delete: a payload, never an exception.
create function pg_temp.refused(p jsonb, p_reason text) returns boolean language sql immutable as $$
  select jsonb_typeof(p) = 'object' and p -> 'ok' = 'false'::jsonb and p ->> 'reason' = p_reason
$$;
create function pg_temp.grantees(p_oid oid) returns text[] language sql stable as $$
  select array_agg(distinct coalesce(r.rolname, 'public') order by coalesce(r.rolname, 'public'))
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    left join pg_roles r on r.oid = a.grantee
   where p.oid = p_oid and a.privilege_type = 'EXECUTE'
$$;
create function pg_temp.fn_is(p_sig text, p_definer boolean, p_grantees text[], p_vol text) returns void language plpgsql as $$
declare v_oid oid; v_def boolean; v_vol text; v_acl text[]; v_path boolean;
begin
  v_oid := to_regprocedure(p_sig)::oid;
  if v_oid is null then raise exception 'MISSING FUNCTION %', p_sig; end if;
  select p.prosecdef, p.provolatile::text, pg_temp.grantees(p.oid),
         exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=%pg_catalog%')
    into v_def, v_vol, v_acl, v_path
    from pg_proc p where p.oid = v_oid;
  if v_def is distinct from p_definer then raise exception 'SECURITY of % is definer=% wanted %', p_sig, v_def, p_definer; end if;
  if v_vol is distinct from p_vol then raise exception 'VOLATILITY of % is % wanted %', p_sig, v_vol, p_vol; end if;
  if v_acl is distinct from p_grantees then raise exception 'ACL of % is % wanted %', p_sig, v_acl, p_grantees; end if;
  if v_path is not true then raise exception 'SEARCH_PATH of % is not pinned', p_sig; end if;
end $$;

-- Fixture makers, run as postgres with no JWT (the trusted path).
create function pg_temp.usr(p_key text, p_name text, p_role text default 'user') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, full_name, avatar_url, role) values (v, p_name, '/media/avatars/' || lower(p_key) || '.png', p_role);
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
create function pg_temp.page(p_key text, p_owner text, p_status text default 'active', p_deactivated timestamptz default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.business_profiles (owner_id, business_name, name, status, deactivated_until)
  values (pg_temp.id(p_owner), 'Pagina ' || p_key, 'Pagina ' || p_key, p_status, p_deactivated)
  returning id into v;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
-- A one-hour booking in the specialist's zone (times never overlap within a page).
create function pg_temp.booking(p_key text, p_user text, p_page text, p_status text, p_starts timestamptz, p_service text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.bookings (user_id, business_id, service_id, status, starts_at, ends_at, busy_until, time_zone, duration_minutes)
  values (pg_temp.id(p_user), pg_temp.id(p_page), case when p_service is null then null else pg_temp.id(p_service) end,
          p_status, p_starts, p_starts + interval '1 hour', p_starts + interval '1 hour', 'Europe/Lisbon', 60)
  returning id into v;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- OW owns P. C1 had a confirmed session three days ago, C2 a completed one ten days ago (of the
-- service SV), C3 has one in five days, C4 none, C5 only refused / cancelled / requested ones, C6
-- a confirmed past session with another page. CB is banned and CD deactivated, both with past
-- sessions. CK, blocked by OW, had a past session. RL has nothing and hammers the limiter. AD is an
-- administrator. P2 is pending (O2), P3's owner is banned, P4 is deactivated for a day; C1 had a
-- past session with each. PQ (OQ) receives 21 reviews for the pages.
select pg_temp.act_none();
do $$
declare v uuid; i integer;
begin
  perform pg_temp.usr('OW', 'Olivia Wanga');
  perform pg_temp.usr('O2', 'Oscar Dois');
  perform pg_temp.usr('O3', 'Otavio Banido');
  perform pg_temp.usr('O4', 'Odete Quatro');
  perform pg_temp.usr('OQ', 'Orlanda Quinze');
  perform pg_temp.usr('C1', 'Carla Um');
  perform pg_temp.usr('C2', 'Cesar Dois');
  perform pg_temp.usr('C3', 'Celia Tres');
  perform pg_temp.usr('C4', 'Cicero Quatro');
  perform pg_temp.usr('C5', 'Clara Cinco');
  perform pg_temp.usr('C6', 'Caio Seis');
  perform pg_temp.usr('CB', 'Celso Banido');
  perform pg_temp.usr('CD', 'Cintia Desativada');
  perform pg_temp.usr('CK', 'Celina Bloqueada');
  perform pg_temp.usr('RL', 'Rui Limite');
  perform pg_temp.usr('AD', 'Admin Revisora', 'admin');
  update public.profiles set is_banned = true where id in (pg_temp.id('CB'), pg_temp.id('O3'));
  update public.profiles set deactivated_until = now() + interval '7 days' where id = pg_temp.id('CD');

  perform pg_temp.page('P', 'OW');
  perform pg_temp.page('P2', 'O2', 'pending');
  perform pg_temp.page('P3', 'O3');
  perform pg_temp.page('P4', 'O4', 'active', now() + interval '1 day');
  perform pg_temp.page('PQ', 'OQ');
  insert into public.services (business_id, title, status, session_minutes)
  values (pg_temp.id('P'), 'Consulta de vistos', 'active', 60) returning id into v;
  perform pg_temp.reg('SV', v);

  perform pg_temp.booking('B1', 'C1', 'P', 'approved', date_trunc('hour', now()) - interval '3 days');
  perform pg_temp.booking('B2', 'C2', 'P', 'completed', date_trunc('hour', now()) - interval '10 days', 'SV');
  perform pg_temp.booking('B3', 'C3', 'P', 'approved', date_trunc('hour', now()) + interval '5 days');
  perform pg_temp.booking('B5a', 'C5', 'P', 'rejected', date_trunc('hour', now()) - interval '2 days');
  perform pg_temp.booking('B5b', 'C5', 'P', 'cancelled', date_trunc('hour', now()) - interval '4 days');
  perform pg_temp.booking('B5c', 'C5', 'P', 'pending', date_trunc('hour', now()) + interval '2 days');
  perform pg_temp.booking('B6', 'C6', 'PQ', 'approved', date_trunc('hour', now()) - interval '6 days');
  perform pg_temp.booking('BB', 'CB', 'P', 'approved', date_trunc('hour', now()) - interval '7 days');
  perform pg_temp.booking('BD', 'CD', 'P', 'approved', date_trunc('hour', now()) - interval '8 days');
  perform pg_temp.booking('BK', 'CK', 'P', 'approved', date_trunc('hour', now()) - interval '9 days');
  perform pg_temp.booking('B12', 'C1', 'P2', 'approved', date_trunc('hour', now()) - interval '3 days');
  perform pg_temp.booking('B13', 'C1', 'P3', 'approved', date_trunc('hour', now()) - interval '3 days');
  perform pg_temp.booking('B14', 'C1', 'P4', 'approved', date_trunc('hour', now()) - interval '3 days');
  -- The owner as a customer of their own page (only the trusted path could write this).
  perform pg_temp.booking('BO', 'OW', 'P', 'approved', date_trunc('hour', now()) - interval '11 days');
  insert into public.user_blocks (blocker_id, blocked_id, kind) values (pg_temp.id('OW'), pg_temp.id('CK'), 'block');

  for i in 1..21 loop
    perform pg_temp.usr('Q' || i, 'Cliente ' || i);
    perform pg_temp.booking('BQ' || i, 'Q' || i, 'PQ', 'completed', date_trunc('hour', now()) - make_interval(days => 20 + i));
  end loop;
end $$;

-- ── ACL ────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  g_client text[] := array['authenticated', 'postgres', 'service_role'];
begin
  perform pg_temp.fn_is('public.review_submit(uuid,integer,text)', true, g_client, 'v');
  perform pg_temp.fn_is('public.review_delete(uuid)', true, g_client, 'v');
  perform pg_temp.fn_is('public.specialist_reviews(uuid,timestamp with time zone,uuid,integer)', false, g_client, 's');
  perform pg_temp.fn_is('public.review_json(uuid)', false, g_client, 's');
  perform pg_temp.check(not has_function_privilege('anon', 'public.reviews_integrity_guard()', 'execute')
                    and not has_function_privilege('authenticated', 'public.reviews_integrity_guard()', 'execute'),
    'the guard is nobody''s to call');
  perform pg_temp.check((select prosecdef from pg_proc where oid = 'public.reviews_integrity_guard()'::regprocedure),
    'the guard reads bookings with its own rights');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'reviews_integrity_guard' and tgrelid = 'public.reviews'::regclass
                                   and tgtype & 2 = 2 and tgtype & 4 = 4 and tgtype & 16 = 16),
    'the guard is a BEFORE INSERT OR UPDATE trigger on reviews');
  perform pg_temp.check(exists (select 1 from pg_trigger where tgname = 'enforce_platform_text_safety_trigger' and tgrelid = 'public.reviews'::regclass),
    'the platform text guard still watches reviews.comment');
  perform pg_temp.check((select relrowsecurity from pg_class where oid = 'public.reviews_unverified_20261024'::regclass)
                    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reviews_unverified_20261024')
                    and not has_table_privilege('anon', 'public.reviews_unverified_20261024', 'select,insert,update,delete')
                    and not has_table_privilege('authenticated', 'public.reviews_unverified_20261024', 'select,insert,update,delete'),
    'the backup of the unverified reviews is closed to the client roles');
  perform pg_temp.check(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reviews'
                                      and policyname in ('reviews_insert_own', 'reviews_update_own', 'reviews_delete_own',
                                                         'compliance_gate_insert_reviews', 'compliance_gate_update_reviews')),
    'the member write policies are gone');
  perform pg_temp.check(not has_table_privilege('authenticated', 'public.reviews', 'insert')
                    and not has_table_privilege('authenticated', 'public.reviews', 'update')
                    and not has_table_privilege('anon', 'public.reviews', 'select,insert,update,delete')
                    and has_table_privilege('authenticated', 'public.reviews', 'select')
                    and has_table_privilege('authenticated', 'public.reviews', 'delete'),
    'members read and (as administrators) delete; nobody with a session inserts or updates');
end $$;

-- ── LEGACY ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.check((select count(*) from public.reviews where business_id = '0e000000-0000-4000-8000-0000000000bb') = 2,
  'two of the four legacy reviews stay: the ones a confirmed session backs');
select pg_temp.check((select booking_id = '0e000000-0000-4000-8000-0000000000e1' and session_month = date '2026-09-01'
                             and created_at = timestamptz '2026-03-29 12:40:28+00' and edited_at is null and rating = 5
                        from public.reviews where id = '0e000000-0000-4000-8000-0000000000f1'),
  'a confirmed session that has passed backs its legacy review, which keeps its date');
select pg_temp.check((select booking_id = '0e000000-0000-4000-8000-0000000000e4' and session_month = date '2026-08-01'
                        from public.reviews where id = '0e000000-0000-4000-8000-0000000000f4'),
  'the completed session, not the later cancelled one, and the month in the specialist''s zone (31 Jul 23:30Z = 1 Aug in Lisbon)');
select pg_temp.check((select array_agg(id order by id) from public.reviews_unverified_20261024)
                     = array['0e000000-0000-4000-8000-0000000000f2', '0e000000-0000-4000-8000-0000000000f3']::uuid[],
  'a session still ahead and no booking at all: both moved aside');
select pg_temp.check((select comment = 'Ainda nao tive a sessao.' and created_at = timestamptz '2026-04-12 23:56:49+00'
                        from public.reviews_unverified_20261024 where id = '0e000000-0000-4000-8000-0000000000f2'),
  'the backup keeps the review as it was');
select pg_temp.check(not exists (select 1 from public.reviews where id in ('0e000000-0000-4000-8000-0000000000f2', '0e000000-0000-4000-8000-0000000000f3')),
  'and the public table no longer has them');
select pg_temp.check((select bool_and(not attnotnull) is false from pg_attribute
                       where attrelid = 'public.reviews'::regclass and attname in ('business_id', 'user_id', 'booking_id', 'session_month', 'rating', 'comment', 'created_at')),
  'every column a review needs is NOT NULL');
select pg_temp.check((select convalidated from pg_constraint where conrelid = 'public.reviews'::regclass and conname = 'reviews_rating_security_check'),
  'the rating range is validated, not just declared');

-- ── TABLE ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.expect_state(format($q$insert into public.reviews (business_id, user_id, booking_id, rating, comment) values (%L, %L, %L, 5, 'Directo para a tabela.')$q$,
  pg_temp.id('P'), pg_temp.id('C1'), pg_temp.id('B1')), '42501');
select pg_temp.expect_state(format($q$update public.reviews set rating = 1 where business_id = %L$q$, '0e000000-0000-4000-8000-0000000000bb'), '42501');
select pg_temp.check(pg_temp.rows_of($q$delete from public.reviews where true$q$) = 0, 'a member deletes no review directly, not even one of their own');
select pg_temp.check((select count(*) from public.reviews where business_id = '0e000000-0000-4000-8000-0000000000bb') = 2, 'every member reads every review');
reset role;
select pg_temp.act_none(); set local role anon;
select pg_temp.expect_state('select count(*) from public.reviews', '42501');
select pg_temp.expect_state(format($q$select public.specialist_reviews(%L)$q$, pg_temp.id('P')), '42501');
select pg_temp.expect_state(format($q$select public.review_submit(%L, 5, 'Sem sessao nenhuma aqui.')$q$, pg_temp.id('P')), '42501');
select pg_temp.expect_state(format($q$select public.review_delete(%L)$q$, pg_temp.id('P')), '42501');
reset role;

-- ── GUARD ──────────────────────────────────────────────────────────────────────────────────
-- As postgres with no JWT — the most privileged writer there is — the table still refuses.
select pg_temp.act_none();
select pg_temp.expect_state(format($q$insert into public.reviews (business_id, user_id, booking_id, rating, comment) values (%L, %L, %L, 5, 'A sessao de outra pessoa.')$q$,
  pg_temp.id('P'), pg_temp.id('C4'), pg_temp.id('B1')), '42501');
select pg_temp.expect_state(format($q$insert into public.reviews (business_id, user_id, booking_id, rating, comment) values (%L, %L, %L, 5, 'A sessao ainda nao chegou.')$q$,
  pg_temp.id('P'), pg_temp.id('C3'), pg_temp.id('B3')), '42501');
select pg_temp.expect_state(format($q$insert into public.reviews (business_id, user_id, booking_id, rating, comment) values (%L, %L, %L, 5, 'Um pedido recusado nao conta.')$q$,
  pg_temp.id('P'), pg_temp.id('C5'), pg_temp.id('B5a')), '42501');
select pg_temp.expect_state(format($q$insert into public.reviews (business_id, user_id, booking_id, rating, comment) values (%L, %L, %L, 5, 'Uma sessao cancelada nao conta.')$q$,
  pg_temp.id('P'), pg_temp.id('C5'), pg_temp.id('B5b')), '42501');
select pg_temp.expect_state(format($q$insert into public.reviews (business_id, user_id, booking_id, rating, comment) values (%L, %L, %L, 5, 'Sessao de outra pagina aqui.')$q$,
  pg_temp.id('P'), pg_temp.id('C6'), pg_temp.id('B6')), '42501');
select pg_temp.expect_state(format($q$insert into public.reviews (business_id, user_id, booking_id, rating, comment) values (%L, %L, %L, 5, 'A minha propria pagina.')$q$,
  pg_temp.id('P'), pg_temp.id('OW'), pg_temp.id('BO')), '42501');
select pg_temp.expect_state(format($q$insert into public.reviews (business_id, user_id, rating, comment) values (%L, %L, 5, 'Sem reserva nenhuma.')$q$,
  pg_temp.id('P'), pg_temp.id('C1')), '42501');
-- The trusted path with a real session: the server's clock and the session's month, whatever it sends.
insert into public.reviews (business_id, user_id, booking_id, rating, comment, created_at, session_month, edited_at)
values (pg_temp.id('P'), pg_temp.id('CK'), pg_temp.id('BK'), 4, 'Sessao util e bem preparada.', '2001-01-01', '2001-01-01', '2001-01-01');
select pg_temp.check((select created_at = now() and edited_at is null
                             and session_month = (date_trunc('month', (date_trunc('hour', now()) - interval '9 days') at time zone 'Europe/Lisbon'))::date
                        from public.reviews where user_id = pg_temp.id('CK')),
  'created_at is the server''s clock, session_month the session''s, edited_at empty — whatever the writer sent');
select pg_temp.expect_state(format($q$update public.reviews set business_id = %L where user_id = %L$q$, pg_temp.id('PQ'), pg_temp.id('CK')), '42501');
select pg_temp.expect_state(format($q$update public.reviews set user_id = %L where user_id = %L$q$, pg_temp.id('C4'), pg_temp.id('CK')), '42501');
select pg_temp.expect_state(format($q$update public.reviews set created_at = created_at - interval '1 year' where user_id = %L$q$, pg_temp.id('CK')), '42501');
select pg_temp.expect_state(format($q$update public.reviews set booking_id = %L where user_id = %L$q$, pg_temp.id('B1'), pg_temp.id('CK')), '42501');
select pg_temp.expect_state(format($q$update public.reviews set session_month = date '2001-01-01' where user_id = %L$q$, pg_temp.id('CK')), '42501');
select pg_temp.expect_state(format($q$update public.reviews set comment = 'curto' where user_id = %L$q$, pg_temp.id('CK')), '23514');
select pg_temp.expect_state(format($q$update public.reviews set rating = 6 where user_id = %L$q$, pg_temp.id('CK')), '23514');
update public.reviews set rating = 4 where user_id = pg_temp.id('CK');
select pg_temp.check((select edited_at is null from public.reviews where user_id = pg_temp.id('CK')), 'an update that changes nothing is not an edit');
update public.reviews set rating = 3 where user_id = pg_temp.id('CK');
select pg_temp.check((select edited_at = now() from public.reviews where user_id = pg_temp.id('CK')), 'a new rating is an edit');
delete from public.reviews where user_id = pg_temp.id('CK');

-- ── SUBMIT ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('C1'); set local role authenticated;
-- The request's own shape.
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 0, 'Texto suficiente aqui.'), 'review_invalid'), 'a rating of 0');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 6, 'Texto suficiente aqui.'), 'review_invalid'), 'a rating of 6');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), null, 'Texto suficiente aqui.'), 'review_invalid'), 'no rating');
select pg_temp.check(pg_temp.refused(public.review_submit(null, 5, 'Texto suficiente aqui.'), 'review_invalid'), 'no specialist');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 5, '   curto   '), 'review_comment_length'), 'five letters, once trimmed');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 5, null), 'review_comment_length'), 'no comment');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 5, repeat('a', 1001)), 'review_comment_length'), '1001 letters');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 5, 'Texto com ' || chr(7) || ' controlo.'), 'review_comment_invalid'), 'a control character');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 5, 'Texto com ' || U&'\202E' || ' invertido.'), 'review_comment_invalid'), 'a bidi override');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 5, 'Veja em HTTPS://exemplo.com agora'), 'review_links_not_allowed'), 'a link');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 5, 'Veja em www.exemplo.com agora'), 'review_links_not_allowed'), 'a www address');
-- The specialist's side.
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P2'), 5, 'Pagina ainda pendente.'), 'specialist_unavailable'), 'a pending page');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P3'), 5, 'Dono da pagina banido.'), 'specialist_unavailable'), 'a banned owner');
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P4'), 5, 'Pagina desactivada hoje.'), 'specialist_unavailable'), 'a deactivated page');
select pg_temp.check(pg_temp.refused(public.review_submit(gen_random_uuid(), 5, 'Pagina que nao existe.'), 'specialist_unavailable'), 'no such page');
-- The session that entitles.
select pg_temp.check((select r ->> 'ok' = 'true'
                             and pg_temp.keys_of(r -> 'review') = array['author', 'comment', 'created_at', 'edited_at', 'id', 'rating', 'session_month']
                             and r -> 'review' ->> 'comment' = 'Explicou tudo com calma e clareza.'
                             and (r -> 'review' ->> 'rating')::int = 5
                             and r -> 'review' -> 'author' ->> 'name' = 'Carla Um'
                        from (select public.review_submit(pg_temp.id('P'), 5, '  Explicou tudo com calma e clareza.  ') as r) s),
  'C1, whose confirmed session has passed, reviews: trimmed, with her public name');
reset role;
select pg_temp.check((select booking_id = pg_temp.id('B1') and created_at = now() and edited_at is null
                        from public.reviews where business_id = pg_temp.id('P') and user_id = pg_temp.id('C1')),
  'the review is linked to her confirmed session');
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.check(pg_temp.rows_of(format($q$delete from public.reviews where user_id = %L$q$, pg_temp.id('C1'))) = 0,
  'not even the author deletes her review straight from the table');
select pg_temp.check((public.review_submit(pg_temp.id('P'), 4, 'Afinal, quatro estrelas e meia.')) ->> 'ok' = 'true', 'a second submission edits');
reset role;
select pg_temp.check((select count(*) = 1 and min(rating) = 4 and bool_and(edited_at is not null) and bool_and(booking_id = pg_temp.id('B1'))
                        from public.reviews where business_id = pg_temp.id('P') and user_id = pg_temp.id('C1')),
  'one review per customer: the second call edited the first, same session');

select pg_temp.act('C2'); set local role authenticated;
select pg_temp.check((public.review_submit(pg_temp.id('P'), 5, 'Sessao completa e muito util.')) ->> 'ok' = 'true', 'a completed session entitles too');
reset role;
select pg_temp.act('C3'); set local role authenticated;
select pg_temp.check((select pg_temp.refused(r, 'session_pending') and (r ->> 'available_at')::timestamptz = date_trunc('hour', now()) + interval '5 days'
                        from (select public.review_submit(pg_temp.id('P'), 5, 'Ainda antes da sessao.') as r) s),
  'a confirmed session still ahead: refused, with the moment it opens');
reset role;
select pg_temp.act('C4'); set local role authenticated;
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 1, 'Nunca reservei nada.'), 'booking_required'), 'no booking at all');
reset role;
select pg_temp.act('C5'); set local role authenticated;
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 1, 'So pedidos sem sessao.'), 'booking_required'),
  'refused, cancelled and still-pending requests entitle to nothing');
reset role;
select pg_temp.act('C6'); set local role authenticated;
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 1, 'Sessao com outra pessoa.'), 'booking_required'), 'a session with another specialist');
reset role;
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 5, 'A minha propria pagina.'), 'own_profile'), 'never one''s own page');
reset role;
select pg_temp.act('CB'); set local role authenticated;
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 1, 'Conta banida a tentar.'), 'account_restricted'), 'a banned account');
reset role;
select pg_temp.act('CD'); set local role authenticated;
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 1, 'Conta desactivada aqui.'), 'account_restricted'), 'a deactivated account');
reset role;
select pg_temp.act('C2'); set local role authenticated;
set local test.pending_compliance = 'true';
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 1, 'Com pendencia de conformidade.'), 'compliance_pending'), 'a pending compliance demand');
set local test.pending_compliance = 'false';
reset role;
-- A block is not a way to silence a customer (and blocking does not hide history).
select pg_temp.act('CK'); set local role authenticated;
select pg_temp.check((public.review_submit(pg_temp.id('P'), 2, 'Fui bloqueada mas a sessao aconteceu.')) ->> 'ok' = 'true',
  'a customer the specialist blocked still reviews the session that happened');
reset role;
-- The limiter counts every call past the shape checks, refused or not: ten refusals, then the limit.
select pg_temp.act('RL'); set local role authenticated;
do $$
declare i integer;
begin
  for i in 1..10 loop
    perform pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 3, 'Tentativa numero ' || i || '.'), 'booking_required'), 'a refused call ' || i);
  end loop;
end $$;
select pg_temp.check(pg_temp.refused(public.review_submit(pg_temp.id('P'), 3, 'A decima primeira tentativa.'), 'rate_limited'),
  'the eleventh call in the hour is limited, though every earlier one was refused');
reset role;

-- ── READ ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('C4'); set local role authenticated;
select pg_temp.check((select pg_temp.keys_of(r) = array['items', 'next', 'summary', 'viewer']
                             and (r -> 'summary' ->> 'count')::int = 3
                             and (r -> 'summary' ->> 'average')::numeric = 3.7
                             and r -> 'summary' -> 'distribution' = '[0, 1, 0, 1, 1]'::jsonb
                             and r -> 'viewer' ->> 'state' = 'booking_required'
                             and r -> 'viewer' -> 'review' = 'null'::jsonb
                             and jsonb_array_length(r -> 'items') = 3
                             and r -> 'next' = 'null'::jsonb
                        from (select public.specialist_reviews(pg_temp.id('P')) as r) s),
  'a member with no booking reads everything: count, average, distribution by star, no review of their own');
select pg_temp.check((select array_agg(i ->> 'id' order by n) = array(select r.id::text from public.reviews r where r.business_id = pg_temp.id('P') order by r.created_at desc, r.id desc)
                        from (select public.specialist_reviews(pg_temp.id('P')) as r) s,
                             jsonb_array_elements(s.r -> 'items') with ordinality as e(i, n)),
  'newest first, ties by id');
select pg_temp.check((select bool_and(pg_temp.keys_of(i) = array['author', 'comment', 'created_at', 'edited_at', 'id', 'rating', 'session_month']
                                      and pg_temp.keys_of(i -> 'author') = array['avatar_url', 'id', 'name']
                                      and i ->> 'session_month' ~ '^\d{4}-\d{2}$')
                        from (select public.specialist_reviews(pg_temp.id('P')) as r) s, jsonb_array_elements(s.r -> 'items') i),
  'each item: the review, its session month and the author''s public name and photo — nothing else');
select pg_temp.check((select position(pg_temp.id('B1')::text in r::text) = 0 and position(pg_temp.id('B2')::text in r::text) = 0
                        from (select public.specialist_reviews(pg_temp.id('P')) as r) s),
  'no booking id ever leaves the reader');
reset role;
select pg_temp.act('C1'); set local role authenticated;
select pg_temp.check((select r -> 'viewer' ->> 'state' = 'reviewed'
                             and (r -> 'viewer' -> 'review' ->> 'rating')::int = 4
                             and (r -> 'viewer' ->> 'session_at')::timestamptz = date_trunc('hour', now()) - interval '3 days'
                        from (select public.specialist_reviews(pg_temp.id('P')) as r) s),
  'the author sees their own review and their session');
reset role;
select pg_temp.act('C3'); set local role authenticated;
select pg_temp.check((select r -> 'viewer' ->> 'state' = 'session_pending'
                             and (r -> 'viewer' ->> 'available_at')::timestamptz = date_trunc('hour', now()) + interval '5 days'
                        from (select public.specialist_reviews(pg_temp.id('P')) as r) s),
  'a customer whose session is ahead learns when reviewing opens');
reset role;
select pg_temp.act('OW'); set local role authenticated;
select pg_temp.check((select r -> 'viewer' = '{"state": "own_profile"}'::jsonb from (select public.specialist_reviews(pg_temp.id('P')) as r) s),
  'the specialist reads their reviews, never as a reviewer');
reset role;
-- C2 removes and comes back eligible, with the service of the session.
select pg_temp.act('C2'); set local role authenticated;
select pg_temp.check((public.review_delete(pg_temp.id('P'))) = '{"ok": true, "deleted": true}'::jsonb, 'the author removes their review');
select pg_temp.check((public.review_delete(pg_temp.id('P'))) = '{"ok": true, "deleted": false}'::jsonb, 'removing twice removes nothing');
select pg_temp.check((select r -> 'viewer' ->> 'state' = 'eligible' and r -> 'viewer' ->> 'service_title' = 'Consulta de vistos'
                             and (r -> 'summary' ->> 'count')::int = 2
                        from (select public.specialist_reviews(pg_temp.id('P')) as r) s),
  'without a review the customer is eligible again, and sees which session');
reset role;
-- Pages: 21 reviews written in one transaction share created_at; the id orders the ties.
do $$
declare i integer;
begin
  for i in 1..21 loop
    perform pg_temp.act('Q' || i);
    execute 'set local role authenticated';
    perform pg_temp.check((public.review_submit(pg_temp.id('PQ'), 1 + i % 5, 'Avaliacao numero ' || i || ' da Orlanda.')) ->> 'ok' = 'true', 'Q' || i || ' reviews');
    execute 'reset role';
  end loop;
end $$;
select pg_temp.act('C4'); set local role authenticated;
do $$
declare p1 jsonb; p2 jsonb; big jsonb; all_ids text[];
begin
  big := public.specialist_reviews(pg_temp.id('PQ'), null, null, 1000);
  perform pg_temp.check(jsonb_array_length(big -> 'items') = 20 and big -> 'next' <> 'null'::jsonb, 'a page is at most 20, however many are asked for');
  p1 := public.specialist_reviews(pg_temp.id('PQ'), null, null, 15);
  p2 := public.specialist_reviews(pg_temp.id('PQ'), (p1 -> 'next' ->> 'created_at')::timestamptz, (p1 -> 'next' ->> 'id')::uuid, 15);
  perform pg_temp.check(jsonb_array_length(p1 -> 'items') = 15 and jsonb_array_length(p2 -> 'items') = 6 and p2 -> 'next' = 'null'::jsonb,
    '15 then 6, and the end');
  perform pg_temp.check(p2 -> 'summary' = 'null'::jsonb and p2 -> 'viewer' = 'null'::jsonb, 'summary and viewer ride on the first page only');
  select array_agg(i ->> 'id') into all_ids
    from (select jsonb_array_elements(p1 -> 'items') i union all select jsonb_array_elements(p2 -> 'items')) x;
  perform pg_temp.check(cardinality(all_ids) = 21 and (select count(distinct v) from unnest(all_ids) v) = 21,
    'the two pages together are every review once, ties included');
  perform pg_temp.check((p1 -> 'summary' ->> 'count')::int = 21, 'the count is every review, not the page');
end $$;
select pg_temp.expect_state(format($q$select public.specialist_reviews(%L, now(), null)$q$, pg_temp.id('PQ')), '22023');
-- A page the caller may not see.
select pg_temp.check(public.specialist_reviews(pg_temp.id('P2')) is null, 'a pending page has no public reviews');
select pg_temp.check(public.specialist_reviews(pg_temp.id('P4')) is null, 'a deactivated page has no public reviews');
select pg_temp.check(public.specialist_reviews(gen_random_uuid()) is null, 'no such page');
reset role;
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.check((public.specialist_reviews(pg_temp.id('P2')) -> 'viewer' ->> 'state') = 'own_profile', 'but its owner reads them');
reset role;

-- ── DELETE ─────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('C4'); set local role authenticated;
select pg_temp.check((public.review_delete(pg_temp.id('P'))) = '{"ok": true, "deleted": false}'::jsonb, 'nothing of C4''s to remove');
reset role;
select pg_temp.check((select count(*) from public.reviews where business_id = pg_temp.id('P')) = 2, 'and nobody else''s review went');
-- An administrator still deletes any review (the moderation path).
select pg_temp.act('AD'); set local role authenticated;
select pg_temp.check(pg_temp.rows_of(format($q$delete from public.reviews where business_id = %L and user_id = %L$q$, pg_temp.id('P'), pg_temp.id('CK'))) = 1,
  'an administrator removes a review');
reset role;

select pg_temp.act_none();
do $$ begin raise notice 'ALL SPECIALIST REVIEWS TESTS PASSED'; end $$;

rollback;
