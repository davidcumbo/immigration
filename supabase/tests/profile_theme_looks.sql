-- The account's look (profiles.theme) — the rules of 20261106200000_profile_theme_pink_mono.sql as
-- executable checks. Runs in BEGIN ... ROLLBACK on a DISPOSABLE database
-- (supabase/tests/run_platform_db_tests.sh), after the original theme column
-- (20260727000000_profile_theme_preference.sql) and the new migration applied twice.
--
--   VALUES   dark, light, pink and mono are accepted; anything else is refused; the default is dark
--   ROWS     rows written before the migration keep their value

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.usr() returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id) values (v);
  return v;
end $$;

-- One constraint, with the four looks.
select pg_temp.check(
  (select count(*) = 1 and bool_and(pg_get_constraintdef(oid) like '%pink%' and pg_get_constraintdef(oid) like '%mono%')
     from pg_constraint where conrelid = 'public.profiles'::regclass and pg_get_constraintdef(oid) ilike '%theme%'),
  'one theme constraint, with pink and mono');

-- VALUES
do $$
declare v uuid := pg_temp.usr(); t text;
begin
  perform pg_temp.check((select theme = 'dark' from public.profiles where id = v), 'default is dark');
  foreach t in array array['light', 'pink', 'mono', 'dark'] loop
    update public.profiles set theme = t where id = v;
    perform pg_temp.check((select theme = t from public.profiles where id = v), 'accepts ' || t);
  end loop;
  begin
    update public.profiles set theme = 'neon' where id = v;
    raise exception 'ASSERTION FAILED: an unknown look was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.profiles set theme = null where id = v;
    raise exception 'ASSERTION FAILED: a null look was accepted';
  exception when not_null_violation then null;
  end;
end $$;

-- ROWS
select pg_temp.check((select theme = 'light' from public.profiles where id = '00000000-0000-4000-8000-0000000000ee'), 'a row from before keeps light');

\echo ALL PROFILE THEME TESTS PASSED
rollback;
