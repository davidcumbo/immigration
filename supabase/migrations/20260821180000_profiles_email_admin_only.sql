-- Step 2: make profile PII actually private.
--
-- APPLY ONLY AFTER the frontend that reads public.profiles_private is deployed.
-- This migration NARROWS what the live site may read; applying it early takes
-- production down until the deploy lands (see the qr_code incident, 2026-08-21).
--
-- Until now any authenticated user could read every other user's email,
-- is_banned and status straight off public.profiles: the RLS policy is
-- `USING (true)` and `authenticated` held a table-wide SELECT grant. Verified on
-- 2026-08-21 — one ordinary member could read all 17 email addresses.
--
-- RLS cannot fix this on its own: it filters rows, not columns. Column-level
-- GRANTs can, but they are per-ROLE and an admin is also `authenticated`. So the
-- split is: the base table loses the private columns for everyone, and
-- public.profiles_private (a view owned by postgres, added in 20260821170000)
-- hands the full row back to the row's owner, a platform admin, or a worker
-- holding the 'users' permission.
--
-- Deliberately still granted: gender and birth_date. Namoro & Amizade genuinely
-- needs them to render a candidate (age, who you are looking for), and the
-- profiles they are shown from are opt-in via dating_profiles.participating.
-- Narrowing those is a product decision, not a mechanical one.

-- ---------------------------------------------------------------------------
-- 1. Support contact lookup, so Messages stops needing to query by email
-- ---------------------------------------------------------------------------

-- Every user opening Messages used to run
--   profiles.select('id').eq('email', '<hardcoded admin address>')
-- which needs SELECT on profiles.email. Resolve it server-side instead, and
-- prefer the canonical admin source (user_roles) over a hardcoded address.
create or replace function public.support_contact_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    (select ur.user_id from public.user_roles ur where ur.role = 'admin'
      order by ur.updated_at nulls last limit 1),
    (select p.id from public.profiles p where p.email = 'edximmigration7@gmail.com' limit 1)
  );
$$;

revoke all on function public.support_contact_id() from public, anon;
grant execute on function public.support_contact_id() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Column-restrict public.profiles for `authenticated`
-- ---------------------------------------------------------------------------

-- A column-level REVOKE is a no-op while a table-level grant exists, so the
-- table grant is dropped and re-issued per column. Anything absent from this
-- list is now unreadable from a session: email, is_banned, status,
-- deactivated_until, deactivation_reason.
--
-- NOTE: this makes `supabase.from('profiles').select('*')` fail with 42501 for
-- authenticated sessions. Always name the columns, or read profiles_private.
revoke select on public.profiles from authenticated;

grant select (
  id,
  username,
  full_name,
  created_at,
  role,
  avatar_url,
  continent,
  country,
  language,
  preferred_language,
  theme,
  gender,
  birth_date,
  bio,
  origin_continent,
  origin_country,
  origin_city,
  current_city,
  spoken_languages,
  profession,
  interests,
  platform_role,
  leadership_country_id,
  leadership_city,
  appointed_at,
  appointed_by,
  community_visas
) on public.profiles to authenticated;

comment on column public.profiles.email is
  'Admin-only. Not granted to anon or authenticated — read it through '
  'public.profiles_private, which returns it for the row''s own owner, a '
  'platform admin, or a worker holding the ''users'' permission.';
