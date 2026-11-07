-- Read-only checks for 20261107192000_database_performance.sql. Run against a database where that
-- migration is applied, inside a transaction that is rolled back:
--   psql -v ON_ERROR_STOP=1 -1 -f supabase/tests/database_performance.sql
-- It changes nothing; it raises on the first check that fails.

do $test$
declare
  v_re constant text := $re$(?<!SELECT )(?<![.\w])(auth\.uid\(\)|(?:public\.)?(?:is_admin|worker_has_permission|current_user_id)\((?:'[^']*'::text)?\))$re$;
  v_bad text;
  v_def text;
begin
  -- No row policy in public calls a session-only predicate once per row.
  perform set_config('search_path', 'pg_catalog', true);
  select string_agg(format('%s.%s', p.tablename, p.policyname), ', ') into v_bad
    from pg_catalog.pg_policies p
   where p.schemaname = 'public'
     and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~ v_re;
  if v_bad is not null then
    raise exception 'policies still evaluate a predicate per row: %', v_bad;
  end if;

  -- The classification sweep is throttled and closed to clients.
  if has_table_privilege('authenticated', 'public.rec_classify_sweeps', 'select')
     or has_table_privilege('anon', 'public.rec_classify_sweeps', 'select') then
    raise exception 'rec_classify_sweeps is readable by a client role';
  end if;
  v_def := pg_get_functiondef('public.rec_recommend(text,integer,integer)'::regprocedure);
  if position('for update skip locked' in v_def) = 0 then
    raise exception 'rec_recommend classifies on every request';
  end if;

  -- The story counter writes the row only when the number changes.
  v_def := pg_get_functiondef('public.increment_turismo_views(uuid)'::regprocedure);
  if position('views_count is distinct from c.n' in v_def) = 0 then
    raise exception 'increment_turismo_views writes the story row on every open';
  end if;

  -- The dispatcher's queue index matches its query.
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'notifications_email_pending_idx'
                  and indexdef like '%(created_at) WHERE (email_status = ''pending''::text)%') then
    raise exception 'notifications_email_pending_idx is missing or does not match the dispatcher';
  end if;

  -- Foreign keys with an ON DELETE action have a leading-column index.
  if not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                  where i.indrelid = 'public.ad_delivery_events'::regclass and a.attname = 'ad_unit_id')
     or not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                     where i.indrelid = 'public.path_signal_events'::regclass and a.attname = 'post_id')
     or not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                     where i.indrelid = 'public.short_view_events'::regclass and a.attname = 'user_id')
     or not exists (select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                     where i.indrelid = 'public.short_view_events'::regclass and a.attname = 'business_page_id') then
    raise exception 'a foreign key lost its index';
  end if;

  -- group_members has no two indexes on the same column list.
  select string_agg(k, ', ') into v_bad from (
    select indkey::text as k from pg_index where indrelid = 'public.group_members'::regclass and indpred is null
     group by indkey::text having count(*) > 1) d;
  if v_bad is not null then
    raise exception 'group_members has duplicate indexes on columns %', v_bad;
  end if;

  raise notice 'database_performance: all checks passed';
end
$test$;
