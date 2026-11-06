-- profiles_private must keep running with its owner's rights (20260821170000, restored by
-- 20261030102000). It was switched to the caller's rights out-of-band twice — 2026-09-14 and
-- 2026-10-30 — which is exactly what the Supabase Security Advisor suggests for a "Security Definer
-- View", and each time every member's own account stopped loading (42501 on profiles). This guard
-- refuses, with the reason in its message, any DDL that leaves the view with security_invoker on.
-- To change the design on purpose, drop this event trigger in the migration that does it.

create or replace function public.guard_profiles_private_owner_rights()
returns event_trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if to_regclass('public.profiles_private') is not null
     and exists (select 1 from pg_class c
                  where c.oid = 'public.profiles_private'::regclass and 'security_invoker=true' = any (c.reloptions)) then
    raise exception 'profiles_private must run with its owner''s rights (security_invoker = false): its WHERE is the only gate to the private columns of profiles, which members cannot read otherwise. The Security Advisor''s "Security Definer View" warning is expected here. See supabase/migrations/20260821170000_profiles_private_view.sql.'
      using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.guard_profiles_private_owner_rights() from public, anon, authenticated, service_role;

drop event trigger if exists guard_profiles_private_owner_rights;
create event trigger guard_profiles_private_owner_rights on ddl_command_end
  when tag in ('ALTER VIEW', 'CREATE VIEW', 'ALTER TABLE')
  execute function public.guard_profiles_private_owner_rights();

-- Proven where it runs: the change it exists to stop is refused, and the view keeps its owner's rights.
do $check$
begin
  begin
    alter view public.profiles_private set (security_invoker = true);
    raise exception 'GUARD_MISSED: profiles_private accepted security_invoker = true';
  exception when insufficient_privilege then
    null;
  end;
  if exists (select 1 from pg_class c
              where c.oid = 'public.profiles_private'::regclass and 'security_invoker=true' = any (c.reloptions)) then
    raise exception 'profiles_private runs with the caller''s rights after the guard';
  end if;
end $check$;
