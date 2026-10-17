-- Search directory text — the rules of 20261006130000_search_directory_text.sql, as executable checks.
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_platform_db_tests.sh).
-- search_doc_upsert is a recorder here (platform_local_shim.sql): each check reads the text a
-- document would be indexed with.
--
--   CATEGORY   A specialist is found by the name of their category, in the four languages.
--   SERVICE    A service is found by the name of the business that offers it — also after a rename.
--   MARKET     A listing is found by its seller's name — also after a rename — and its
--              "[cat:…][cur:…]" bookkeeping suffix is neither indexed nor shown.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
-- The text the latest projection of a document carried.
create function pg_temp.indexed(p_type text, p_name text) returns public.search_projection_log language sql as $$
  select * from public.search_projection_log
   where entity_type = p_type and entity_id = pg_temp.id(p_name)
   order by id desc limit 1
$$;

do $$
declare
  v uuid;
begin
  v := gen_random_uuid();
  perform set_config('test.OW', v::text, false);
  insert into auth.users (id, email) values (v, 'ow-' || left(v::text, 8) || '@search-test.invalid');
  insert into public.profiles (id, full_name, username) values (v, 'Maria Castro', 'mcastro');

  insert into public.business_profiles (owner_id, business_name, status, categories, category)
  values (v, 'Silva & Associados', 'active', array['lawyer', 'Advogados de Imigração'], 'taxAdvisor') returning id into v;
  perform set_config('test.B', v::text, false);
  insert into public.services (business_id, title, status, duration) values (v, 'Consulta inicial', 'active', '60') returning id into v;
  perform set_config('test.S', v::text, false);
  insert into public.market_items (seller_id, name, description, category)
  values (pg_temp.id('OW'), 'Guia de vistos', E'Tudo sobre vistos.\n\n[cat:guias_digitais][cur:E]', 'guides') returning id into v;
  perform set_config('test.M', v::text, false);
end $$;

-- ── CATEGORY ────────────────────────────────────────────────────────────────────────────────
select public.search_project_entity('business', pg_temp.id('B'));
select pg_temp.check((pg_temp.indexed('business', 'B')).extra ~ 'Advogado' and (pg_temp.indexed('business', 'B')).extra ~ 'Avocat'
                     and (pg_temp.indexed('business', 'B')).extra ~ 'Lawyer' and (pg_temp.indexed('business', 'B')).extra ~ 'Abogado',
  'the category key `lawyer` is indexed with its names in pt, en, es and fr');
select pg_temp.check((pg_temp.indexed('business', 'B')).extra ~ 'Consultor Fiscal',
  'the single legacy category is named too');
select pg_temp.check((pg_temp.indexed('business', 'B')).extra ~ 'Advogados de Imigração',
  'a free-text category stays as it was written');
select pg_temp.check(public.search_business_category_terms(array['lawyer', 'lawyer', null, 'notAKey']) = 'Advogado Lawyer Abogado Avocat',
  'each key named once; unknown keys and nulls add nothing');
select pg_temp.check(public.search_business_category_terms(null) is null, 'no categories, no names');

-- ── SERVICE ─────────────────────────────────────────────────────────────────────────────────
select public.search_project_entity('service', pg_temp.id('S'));
select pg_temp.check((pg_temp.indexed('service', 'S')).extra ~ 'Silva & Associados',
  'a service is indexed with the name of its business');
update public.business_profiles set business_name = 'Silva Advogados' where id = pg_temp.id('B');
select pg_temp.check((pg_temp.indexed('service', 'S')).extra ~ 'Silva Advogados',
  'renaming the business re-projects its services');
-- Changing anything else does not touch them: the projections of the service do not grow.
select set_config('test.projections_before', (select count(*)::text from public.search_projection_log where entity_type = 'service' and entity_id = pg_temp.id('S')), false);
update public.business_profiles set address = 'Lisboa' where id = pg_temp.id('B');
select pg_temp.check((select count(*)::text from public.search_projection_log where entity_type = 'service' and entity_id = pg_temp.id('S')) = current_setting('test.projections_before'),
  'an address change does not re-project the services');

-- Visibility (A34): a paused or archived service leaves the index, and a resumed one comes back.
select pg_temp.check((pg_temp.indexed('service', 'S')).removed is not true, 'a listed service is indexed before the pause');
update public.services set paused = true where id = pg_temp.id('S');
select pg_temp.check((pg_temp.indexed('service', 'S')).removed is true, 'pausing a service removes its search document');
update public.services set paused = false where id = pg_temp.id('S');
select pg_temp.check((pg_temp.indexed('service', 'S')).removed is not true, 'resuming a service indexes it again');
update public.services set archived_at = now() where id = pg_temp.id('S');
select pg_temp.check((pg_temp.indexed('service', 'S')).removed is true, 'archiving a service removes its search document');

-- ── MARKET ──────────────────────────────────────────────────────────────────────────────────
select public.search_project_entity('market_item', pg_temp.id('M'));
select pg_temp.check((pg_temp.indexed('market_item', 'M')).extra ~ 'Maria Castro' and (pg_temp.indexed('market_item', 'M')).extra ~ 'mcastro',
  'a listing is indexed with its seller''s name');
select pg_temp.check((pg_temp.indexed('market_item', 'M')).summary = 'Tudo sobre vistos.',
  'the bookkeeping suffix is not part of the summary');
update public.profiles set full_name = 'Maria C. Castro' where id = pg_temp.id('OW');
select pg_temp.check((pg_temp.indexed('market_item', 'M')).extra ~ 'Maria C\. Castro',
  'renaming the seller re-projects their listings');
update public.profiles set full_name = 'Maria C. Castro' where id = pg_temp.id('OW');
select pg_temp.check((select count(*) from public.search_projection_log where entity_type = 'market_item' and entity_id = pg_temp.id('M')) = 2,
  'saving the same name again re-projects nothing');

-- ── CLOSED ──────────────────────────────────────────────────────────────────────────────────
select pg_temp.check(not has_function_privilege('authenticated', 'public.search_business_category_terms(text[])', 'execute'),
  'the category names are an internal helper');
select pg_temp.check(not has_function_privilege('authenticated', 'public.search_sync_business_services()', 'execute')
                     and not has_function_privilege('authenticated', 'public.search_sync_seller_listings()', 'execute'),
  'the cascade triggers are not callable');

do $$ begin raise notice 'ALL SEARCH DIRECTORY TEXT TESTS PASSED'; end $$;
rollback;
