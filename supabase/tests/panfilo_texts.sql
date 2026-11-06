-- Modo PANFILO.ai — the rules of 20261031100000_panfilo_request_texts.sql as executable checks: the
-- specialist reads the request in the language of their own account.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh), after
-- every Panfilo migration was applied twice (the runner then proves the drift refusal).
--
--   ACL        the new functions and the two rewritten ones (definer, pinned search_path, exact callers,
--              volatility); the table and the rollback closed to every client role
--   LANGUAGE   an account's language as the notices read it (preferred, else language, two letters, one
--              the platform speaks, else pt)
--   LANGUAGES  the languages of the pages the member may ask, distinct and sorted, never an ineligible
--              page's; no session 401; bounds 422
--   WRITE      only the member's own open request, within 15 minutes; only a language its specialists
--              read and not its own; the original's checks (link, phone, the member's name); once per
--              language; written once (no update); bounds
--   READ       the specialist reads their language with the original beside it; another reads the
--              original; nothing once the specialist may no longer act; redaction and erasure take the
--              translations; the export carries them, the member's only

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
create function pg_temp.age(p_sql text) returns void language plpgsql as $$
begin
  perform set_config('session_replication_role', 'replica', true);
  execute p_sql;
  perform set_config('session_replication_role', 'origin', true);
end $$;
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
create function pg_temp.texts(p_req uuid) returns bigint language sql stable security definer as $$
  select count(*) from public.panfilo_request_texts t where t.request_id = p_req
$$;
-- The English text Panfilo.ai writes for the English-speaking specialist.
create function pg_temp.en(p_over jsonb default '{}') returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object(
    'language', 'en',
    'title', 'Work visa in Portugal',
    'brief', 'I have a job offer in Lisbon and need to understand which visa to apply for and which documents to gather.') || p_over)
$$;
create function pg_temp.add(p_req uuid, p_texts jsonb) returns integer language sql as $$ select public.panfilo_request_texts_add(p_req, p_texts) $$;

create function pg_temp.usr(p_key text, p_name text, p_lang text default 'pt', p_ui text default null) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, full_name, preferred_language, language) values (v, p_name, p_lang, p_ui);
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
create function pg_temp.page(p_key text, p_owner text, p_verified boolean default true) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.business_profiles (owner_id, business_name, name, status, timezone, is_verified)
  values (pg_temp.id(p_owner), 'Pagina ' || p_key, 'Pagina ' || p_key, 'active', 'Europe/Lisbon', p_verified)
  returning id into v;
  insert into public.availability_rules (business_id, weekday, start_minute, end_minute) select v, d, 540, 1080 from generate_series(1, 7) d;
  perform pg_temp.reg(p_key, v);
  return v;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- ── fixtures (postgres, trusted path) ──────────────────────────────────────────────────────
-- Members M1 (the flow), M2 (a stranger to M1's request), ME (erasure). Owners: O1 pt, O2 en, O3 fr (as
-- 'fr-FR'), O4 de (spoken by no screen of the platform: pt), O5 en but unverified (ineligible).
select pg_temp.act_none();
do $$
begin
  perform pg_temp.usr('M1', 'Marta Silva');
  perform pg_temp.usr('M2', 'Miguel Costa');
  perform pg_temp.usr('ME', 'Elsa Apaga');
  perform pg_temp.usr('O1', 'Dono Um', 'pt');
  perform pg_temp.usr('O2', 'Dono Dois', 'en');
  perform pg_temp.usr('O3', 'Dono Tres', 'fr-FR');
  perform pg_temp.usr('O4', 'Dono Quatro', 'de');
  perform pg_temp.usr('O7', 'Mmiliki Saba', 'sw');
  perform pg_temp.usr('O5', 'Dono Cinco', 'en');
  perform pg_temp.usr('O6', 'Dono Seis', '', 'es');
  perform pg_temp.page('S1', 'O1');
  perform pg_temp.page('S2', 'O2');
  perform pg_temp.page('S3', 'O3');
  perform pg_temp.page('S4', 'O4');
  perform pg_temp.page('S5', 'O5', false);
  update public.platform_settings set bool_value = true, jsonb_value = '{"audience": "all"}'::jsonb where key = 'panfilo_negotiation';
end $$;

-- ── ACL ────────────────────────────────────────────────────────────────────────────────────
do $$
declare
  g_client text[] := array['authenticated', 'postgres', 'service_role'];
  g_server text[] := array['postgres', 'service_role'];
begin
  perform pg_temp.fn_is('public.panfilo_recipient_languages(uuid[], text)', g_client, 's');
  perform pg_temp.fn_is('public.panfilo_request_texts_add(uuid, jsonb)', g_client, 'v');
  perform pg_temp.fn_is('public.panfilo_requests_export_mine()', g_client, 's');
  perform pg_temp.fn_is('public.panfilo_inbox_item(uuid, boolean)', g_server, 's');
  perform pg_temp.fn_is('public.panfilo_account_language(uuid)', g_server, 's');
  perform pg_temp.fn_is('public.panfilo_request_texts_frozen()', g_server, 'v');
  perform pg_temp.fn_is('public.panfilo_request_texts_redact()', g_server, 'v');
  perform pg_temp.check((select relrowsecurity from pg_class where oid = 'public.panfilo_request_texts'::regclass)
                        and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'panfilo_request_texts')
                        and not has_table_privilege('anon', 'public.panfilo_request_texts', 'select, insert, update, delete, truncate, references, trigger')
                        and not has_table_privilege('authenticated', 'public.panfilo_request_texts', 'select, insert, update, delete, truncate, references, trigger'),
    'the translations: row security on, no policy, nothing for any client role');
  perform pg_temp.check((select count(*) from public.panfilo_rollback_20261031100000) = 2
                        and (select bool_and((definition #>> '{}') like 'CREATE OR REPLACE FUNCTION public.%') from public.panfilo_rollback_20261031100000)
                        and (select relrowsecurity from pg_class where oid = 'public.panfilo_rollback_20261031100000'::regclass)
                        and not has_table_privilege('authenticated', 'public.panfilo_rollback_20261031100000', 'select')
                        and not has_table_privilege('service_role', 'public.panfilo_rollback_20261031100000', 'select'),
    'the rollback holds the two replaced definitions, closed to every client');
end $$;

-- ── LANGUAGE ───────────────────────────────────────────────────────────────────────────────
select pg_temp.check(public.panfilo_account_language(pg_temp.id('O1')) = 'pt', 'pt stays pt');
select pg_temp.check(public.panfilo_account_language(pg_temp.id('O2')) = 'en', 'en stays en');
select pg_temp.check(public.panfilo_account_language(pg_temp.id('O3')) = 'fr', 'fr-FR reads fr');
select pg_temp.check(public.panfilo_account_language(pg_temp.id('O4')) = 'pt', 'a language no screen speaks reads pt');
select pg_temp.check(public.panfilo_account_language(pg_temp.id('O6')) = 'es', 'no preferred language: the account language');
select pg_temp.check(public.panfilo_account_language(gen_random_uuid()) = 'pt', 'no profile: pt');
-- Kiswahili (20261106170000): read, translated into and stored like the four others.
select pg_temp.check(public.panfilo_account_language(pg_temp.id('O7')) = 'sw', 'sw stays sw');
select pg_temp.check((select bool_and(pg_get_constraintdef(c.oid) like '%''sw''%') from pg_constraint c
                       where c.conname in ('panfilo_requests_language_check', 'panfilo_request_texts_language_check')) and
                     (select count(*) from pg_constraint c where c.conname in ('panfilo_requests_language_check', 'panfilo_request_texts_language_check')) = 2,
  'both language checks accept sw');
select pg_temp.check((select count(*) from public.platform_rollback_20261106170000) = 2
                     and not has_table_privilege('authenticated', 'public.platform_rollback_20261106170000', 'select'),
  'the two replaced definitions kept for rollback, closed to clients');
select pg_temp.check(position($l$('pt', 'en', 'fr', 'es', 'sw')$l$ in pg_get_functiondef('public.panfilo_request_create(jsonb)'::regprocedure)) > 0,
  'a request may be written in sw');

-- ── LANGUAGES ──────────────────────────────────────────────────────────────────────────────
select pg_temp.expect_hint(format('select public.panfilo_recipient_languages(array[%L::uuid], %L)', pg_temp.id('S2'), 'no_listed_service'), 'auth_required', '401');
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check(public.panfilo_recipient_languages(array[pg_temp.id('S1'), pg_temp.id('S2'), pg_temp.id('S3')], 'no_listed_service') = array['en', 'fr', 'pt'],
  'the languages the request will be read in, distinct and sorted');
select pg_temp.check(public.panfilo_recipient_languages(array[pg_temp.id('S1'), pg_temp.id('S4')], 'no_listed_service') = array['pt'],
  'two pages read in the same language count once');
select pg_temp.check(public.panfilo_recipient_languages(array[pg_temp.id('S5')], 'no_listed_service') = '{}'::text[],
  'an unverified page is absent: its owner''s language is never told');
select pg_temp.expect_hint(format('select public.panfilo_recipient_languages(array[%L::uuid, %L::uuid, %L::uuid, %L::uuid], %L)',
  pg_temp.id('S1'), pg_temp.id('S2'), pg_temp.id('S3'), pg_temp.id('S4'), 'no_listed_service'), 'panfilo_request_invalid', '422', 'business_ids');
select pg_temp.expect_hint(format('select public.panfilo_recipient_languages(array[%L::uuid], %L)', pg_temp.id('S2'), 'visa'), 'panfilo_request_invalid', '422', 'case_type');
reset role;

-- ── WRITE ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.reg('R1', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S1'), pg_temp.id('S2')]))));
reset role;
-- A stranger, and no session.
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.expect_hint(format('select pg_temp.add(%L::uuid, pg_temp.en())', pg_temp.id('R1')), 'panfilo_request_unavailable', '404');
reset role;
select pg_temp.act_none();
select pg_temp.expect_hint(format('select pg_temp.add(%L::uuid, pg_temp.en())', pg_temp.id('R1')), 'auth_required', '401');
select pg_temp.act('M1'); set local role authenticated;
-- Members never touch the table itself.
select pg_temp.expect_state('select count(*) from public.panfilo_request_texts', '42501');
select pg_temp.expect_state(format($q$insert into public.panfilo_request_texts (request_id, language, title, brief) values (%L, 'en', 'Work visa', 'I have a job offer in Lisbon and need help.')$q$, pg_temp.id('R1')), '42501');
-- Bounds and languages.
select pg_temp.expect_hint(format('select pg_temp.add(%L::uuid, %L::jsonb)', pg_temp.id('R1'), '{}'), 'panfilo_request_invalid', '422', 'texts');
select pg_temp.expect_hint(format('select pg_temp.add(%L::uuid, %L::jsonb)', pg_temp.id('R1'), '[]'), 'panfilo_request_invalid', '422', 'texts');
select pg_temp.expect_hint(format('select pg_temp.add(%L::uuid, pg_temp.en() || pg_temp.en() || pg_temp.en() || pg_temp.en())', pg_temp.id('R1')), 'panfilo_request_invalid', '422', 'texts');
select pg_temp.expect_hint(format($q$select pg_temp.add(%L::uuid, pg_temp.en('{"language": "pt"}'))$q$, pg_temp.id('R1')), 'panfilo_request_invalid', '422', 'language');
select pg_temp.expect_hint(format($q$select pg_temp.add(%L::uuid, pg_temp.en('{"language": "fr"}'))$q$, pg_temp.id('R1')), 'panfilo_request_invalid', '422', 'language');
select pg_temp.expect_hint(format($q$select pg_temp.add(%L::uuid, pg_temp.en('{"language": 7}'))$q$, pg_temp.id('R1')), 'panfilo_request_invalid', '422', 'language');
-- The original's checks.
select pg_temp.expect_hint(format($q$select pg_temp.add(%L::uuid, pg_temp.en('{"title": "Visa: see www.example.com"}'))$q$, pg_temp.id('R1')), 'panfilo_text_contact', '422', 'title');
select pg_temp.expect_hint(format($q$select pg_temp.add(%L::uuid, pg_temp.en('{"title": "No"}'))$q$, pg_temp.id('R1')), 'panfilo_text_contact', '422', 'title');
select pg_temp.expect_hint(format($q$select pg_temp.add(%L::uuid, pg_temp.en('{"brief": "Call me on 912 345 678 about the work visa, please."}'))$q$, pg_temp.id('R1')), 'panfilo_text_contact', '422', 'brief');
select pg_temp.expect_hint(format($q$select pg_temp.add(%L::uuid, pg_temp.en('{"brief": "Write to marta@example.com about the work visa, please."}'))$q$, pg_temp.id('R1')), 'panfilo_text_contact', '422', 'brief');
select pg_temp.expect_hint(format($q$select pg_temp.add(%L::uuid, pg_temp.en('{"brief": "My name is Marta Silva and I have a job offer in Lisbon."}'))$q$, pg_temp.id('R1')), 'panfilo_text_contact', '422', 'brief');
select pg_temp.check(pg_temp.texts(pg_temp.id('R1')) = 0, 'a refused call writes nothing');
-- Written, once per language: the second call changes nothing.
select pg_temp.check(pg_temp.add(pg_temp.id('R1'), pg_temp.en()) = 1, 'the English text is written');
select pg_temp.check(pg_temp.add(pg_temp.id('R1'), pg_temp.en('{"title": "Another title for the visa"}')) = 0, 'a language already written stays as it is');
reset role;
select pg_temp.check((select t.title from public.panfilo_request_texts t where t.request_id = pg_temp.id('R1') and t.language = 'en') = 'Work visa in Portugal',
  'the first text stands');
-- Written once: not even the trusted path rewrites it.
select pg_temp.expect_hint(format($q$update public.panfilo_request_texts set title = 'Changed later' where request_id = %L$q$, pg_temp.id('R1')), 'panfilo_state_invalid', '409');
-- 15 minutes after sending (M1's second request, to the French-speaking page), or a closed request (M2's,
-- withdrawn): no more texts. One open request per member and page, two open per member: hence the pages.
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.reg('R2', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S3')], '{"title": "Autorizacao de residencia"}'))));
reset role;
select pg_temp.age(format($q$update public.panfilo_requests set created_at = now() - interval '16 minutes' where id = %L$q$, pg_temp.id('R2')));
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.expect_hint(format($q$select pg_temp.add(%L::uuid, pg_temp.en('{"language": "fr"}'))$q$, pg_temp.id('R2')), 'panfilo_request_closed', '409');
reset role;
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.reg('R3', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S2')], '{"title": "Reagrupamento familiar"}'))));
select public.panfilo_request_withdraw(pg_temp.id('R3'));
select pg_temp.expect_hint(format('select pg_temp.add(%L::uuid, pg_temp.en())', pg_temp.id('R3')), 'panfilo_request_closed', '409');
reset role;

-- ── READ ───────────────────────────────────────────────────────────────────────────────────
-- The English-speaking specialist: their language, with the original and its language beside it.
select pg_temp.act('O2'); set local role authenticated;
select pg_temp.check((select i ->> 'title' = 'Work visa in Portugal' and i ->> 'translated_from' = 'pt' and i ->> 'title_original' = 'Visto de trabalho em Portugal'
                             and not (i ? 'brief')
                        from jsonb_array_elements(public.panfilo_inbox('new') -> 'items') i
                       where i ->> 'recipient_id' = pg_temp.recipient(pg_temp.id('R1'), 'S2')::text),
  'the list: the title in English, the original beside it, never the brief');
select pg_temp.check((select o ->> 'brief' like 'I have a job offer in Lisbon%' and o ->> 'brief_original' like 'Tenho uma proposta de emprego%'
                             and o ->> 'title' = 'Work visa in Portugal' and o ->> 'translated_from' = 'pt'
                        from public.panfilo_request_open(pg_temp.recipient(pg_temp.id('R1'), 'S2')) o),
  'opened: the brief in English, the original beside it');
reset role;
-- The Portuguese-speaking specialist of the same request reads the original, and is told nothing more.
select pg_temp.act('O1'); set local role authenticated;
select pg_temp.check((select o ->> 'title' = 'Visto de trabalho em Portugal' and o ->> 'brief' like 'Tenho uma proposta de emprego%'
                             and o -> 'translated_from' = 'null'::jsonb and o -> 'title_original' = 'null'::jsonb and o -> 'brief_original' = 'null'::jsonb
                        from public.panfilo_request_open(pg_temp.recipient(pg_temp.id('R1'), 'S1')) o),
  'a specialist who reads the request''s language: the original, no translation fields filled');
reset role;
-- Once the specialist may no longer act (here: they declined), neither the text nor its translation.
select pg_temp.act('O2'); set local role authenticated;
select public.panfilo_recipient_decline(pg_temp.recipient(pg_temp.id('R1'), 'S2'), 'no_availability', false);
reset role;
select pg_temp.check((select o -> 'title' = 'null'::jsonb and o -> 'translated_from' = 'null'::jsonb and o -> 'title_original' = 'null'::jsonb
                        from public.panfilo_inbox_item(pg_temp.recipient(pg_temp.id('R1'), 'S2'), true) o),
  'declined: no text and no translation');
-- The export carries the member's own translations, and nobody else's.
select pg_temp.act('M1'); set local role authenticated;
select pg_temp.check((select jsonb_array_length(e -> 'translations') = 1 and e -> 'translations' -> 0 ->> 'language' = 'en'
                             and e -> 'translations' -> 0 ->> 'title' = 'Work visa in Portugal' and e -> 'translations' -> 0 ? 'request_ref'
                        from public.panfilo_requests_export_mine() e),
  'the export carries the member''s translation');
reset role;
select pg_temp.act('M2'); set local role authenticated;
select pg_temp.check((select e -> 'translations' = '[]'::jsonb from public.panfilo_requests_export_mine() e), 'another member''s export carries none');
reset role;
-- Redaction takes the translations with the text.
select pg_temp.act_none();
update public.panfilo_requests set title = null, brief = null, redacted_at = now() where id = pg_temp.id('R1');
select pg_temp.check(pg_temp.texts(pg_temp.id('R1')) = 0, 'redacted: the translations are gone');
-- Erasure (a request that never led to a booking is deleted) takes them too.
select pg_temp.act('ME'); set local role authenticated;
select pg_temp.reg('RE', pg_temp.req_of(pg_temp.create_req(pg_temp.payload(array[pg_temp.id('S2')], '{"title": "Visto de estudante"}'))));
select pg_temp.check(pg_temp.add(pg_temp.id('RE'), pg_temp.en('{"title": "Student visa"}')) = 1, 'ME''s text is written');
select public.panfilo_requests_erase_mine();
reset role;
select pg_temp.check(pg_temp.texts(pg_temp.id('RE')) = 0, 'erased: the translations are gone with the request');

select 'ALL PANFILO TEXTS TESTS PASSED';
do $$ begin raise notice 'ALL PANFILO TEXTS TESTS PASSED'; end $$;
rollback;
