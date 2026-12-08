-- session_bootstrap: own profile via profiles PK (not security_barrier profiles_private).
--
-- Staff accounts see ~every row through profiles_private (directory/email gate). The view is
-- security_barrier, so `where id = auth.uid()` does not push down → Seq Scan of hundreds of
-- thousands of rows → authenticated statement_timeout (57014) → Auth profile null → own
-- Profile / Settings stuck on error. Members were fine (view already one row). Language
-- changes only made this visible (Lingala errorGeneric on the retry screen).
--
-- Fix: SECURITY DEFINER helper reads public.profiles by primary key for auth.uid() only.
-- session_bootstrap stays SECURITY INVOKER for worker + pulse (RLS intact).

set local lock_timeout = '5s';

create or replace function public.session_bootstrap_own_profile()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select to_jsonb(p)
    from public.profiles p
   where p.id = (select auth.uid());
$function$;

comment on function public.session_bootstrap_own_profile() is
  'Own profiles row as jsonb via PK — used by session_bootstrap so staff avoid a profiles_private seq scan.';

revoke all on function public.session_bootstrap_own_profile() from public, anon;
grant execute on function public.session_bootstrap_own_profile() to authenticated, service_role;

create or replace function public.session_bootstrap()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  select jsonb_build_object(
    -- PK lookup (definer helper). Do not select from profiles_private here: security_barrier
    -- + staff visibility prevents pushing id = auth.uid() and times out.
    'profile', public.session_bootstrap_own_profile(),
    'worker', (
      select jsonb_build_object('permissions', coalesce(w.permissions, '[]'::jsonb))
        from public.workers w
       where w.id = viewer.id and w.is_active
    ),
    'pulse', public.session_pulse()
  )
  from (select auth.uid() as id) viewer
  where viewer.id is not null;
$function$;

comment on function public.session_bootstrap() is
  'Everything the app needs about the signed-in account at startup (profile, staff permissions, first pulse) in one read; own profile via session_bootstrap_own_profile() PK lookup.';

revoke all on function public.session_bootstrap() from public, anon;
grant execute on function public.session_bootstrap() to authenticated;

NOTIFY pgrst, 'reload schema';
