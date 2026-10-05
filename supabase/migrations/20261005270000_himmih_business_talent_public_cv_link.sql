-- HIMMIH Talent — the "My CV" button on a HIMMIH profile.
--
-- talent_profile_public_cv(user) returns the id of that member's Professional Profile only when
-- the member made it PUBLIC (and it is active, and the account is not blocked) — the same rule
-- talent_profile_get_public applies — otherwise null. It reveals nothing else: a private or
-- recruiters-only profile is indistinguishable from no profile. The CV itself still opens only
-- through talent_profile_get_public (signed-in members). Read-only; no table changes.

create or replace function public.talent_profile_public_cv(p_user_id uuid)
returns uuid language sql stable security definer
set search_path = pg_catalog, public
as $$
  select p.id
    from public.talent_profiles p
   where p.user_id = p_user_id
     and p.visibility = 'public'
     and p.status = 'active'
     and not public.business_account_blocked(p.user_id);
$$;

revoke all on function public.talent_profile_public_cv(uuid) from public;
grant execute on function public.talent_profile_public_cv(uuid) to anon, authenticated;

NOTIFY pgrst, 'reload schema';
