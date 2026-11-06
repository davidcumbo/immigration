-- profiles_private runs with its OWNER's rights (security_invoker = false), as 20260821170000 designed
-- it: that is how it returns the private columns of public.profiles — which `authenticated` is not
-- granted — to the four principals its WHERE names (your own row, a platform admin, active staff, a
-- financial role holder), with security_barrier keeping a caller's leaky function from seeing rows
-- before that gate.
--
-- Production was found on 2026-10-30 with security_invoker = true, set outside the migrations (the
-- Supabase Security Advisor flags this view as a "Security Definer View"; here that is the design and
-- must not be "fixed"). With it every member's own-account read failed — session_bootstrap and its
-- fallback both read this view — with 42501 "permission denied for table profiles", and the member's
-- own profile page showed the error screen. Other people's profiles kept working: they are read
-- through other paths.
--
-- Owner's rights are restored only over a view that still has its row gate.

do $check$
declare
  v_def text := pg_get_viewdef('public.profiles_private'::regclass, true);
begin
  if v_def !~* 'where\s.*auth\.uid\(\)' or v_def !~* 'is_admin\(\)' or v_def !~* 'is_active_worker\(\)' or v_def !~* 'fin_can_view\(\)' then
    raise exception 'profiles_private lost its row gate: owner''s rights not restored';
  end if;
  if has_table_privilege('anon', 'public.profiles_private', 'select') then
    raise exception 'anon can read profiles_private: owner''s rights not restored';
  end if;
end $check$;

alter view public.profiles_private set (security_invoker = false);

do $check$
declare
  v_opts text[] := (select c.reloptions from pg_class c where c.oid = 'public.profiles_private'::regclass);
begin
  if 'security_invoker=true' = any (v_opts) then
    raise exception 'profiles_private still runs with the caller''s rights';
  end if;
  if not ('security_barrier=true' = any (v_opts)) then
    raise exception 'profiles_private lost security_barrier';
  end if;
end $check$;
