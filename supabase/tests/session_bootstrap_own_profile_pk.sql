-- session_bootstrap own-profile PK helper (after 20261208170000)
\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;

select pg_temp.check(
  to_regprocedure('public.session_bootstrap_own_profile()') is not null,
  'session_bootstrap_own_profile exists');

select pg_temp.check(
  pg_get_functiondef('public.session_bootstrap()'::regprocedure)
    like '%session_bootstrap_own_profile%',
  'session_bootstrap calls the PK helper');

select pg_temp.check(
  pg_get_functiondef('public.session_bootstrap()'::regprocedure)
    not like '%from public.profiles_private%',
  'session_bootstrap no longer reads profiles_private');

select pg_temp.check(
  (select prosecdef from pg_proc where oid = 'public.session_bootstrap_own_profile()'::regprocedure),
  'session_bootstrap_own_profile is SECURITY DEFINER');

select pg_temp.check(
  not (select prosecdef from pg_proc where oid = 'public.session_bootstrap()'::regprocedure),
  'session_bootstrap stays SECURITY INVOKER');

rollback;
\echo ALL SESSION BOOTSTRAP OWN PROFILE PK TESTS PASSED
