-- Lets the profile "cartaz" (profiles.poster_url, always 9:16) and the specialist
-- profile's cover (business_profiles.cover_url) be set from the Canvas photo catalog
-- instead of only an upload — same background_id pattern already used by
-- posts.background_id / turismo_posts.background_id (src/lib/canvas/).

-- profiles grants SELECT column by column (see 20260917220000_profiles_poster_url.sql's
-- own comment) — a new column is invisible to authenticated until granted explicitly.
alter table public.profiles add column if not exists poster_background_id text;
alter table public.profiles drop constraint if exists profiles_poster_background_id_check;
alter table public.profiles add constraint profiles_poster_background_id_check
  check (poster_background_id is null or poster_background_id ~ '^[a-z0-9-]{1,40}$');
grant select (poster_background_id) on public.profiles to authenticated;
comment on column public.profiles.poster_background_id is
  'Optional: names a photo in the static Canvas catalog (src/lib/canvas/) used as the cartaz instead of an upload. Never a URL/CSS/arbitrary text. NULL means poster_url (an upload) is used instead, if set.';

-- business_profiles is not column-granted (plain table-level grant + RLS), so no
-- extra GRANT is needed here.
alter table public.business_profiles add column if not exists cover_background_id text;
alter table public.business_profiles drop constraint if exists business_profiles_cover_background_id_check;
alter table public.business_profiles add constraint business_profiles_cover_background_id_check
  check (cover_background_id is null or cover_background_id ~ '^[a-z0-9-]{1,40}$');
comment on column public.business_profiles.cover_background_id is
  'Optional: names a photo in the static Canvas catalog (src/lib/canvas/) used as the specialist profile cover instead of an upload. Never a URL/CSS/arbitrary text. NULL means cover_url (an upload) is used instead, if set.';

-- The anonymous-visitor SEO surface (public_business_profile, called via the Worker's
-- /api/public/specialist route) has its own explicit jsonb column list, so the new
-- column doesn't reach it automatically either — otherwise a Canvas-backed cover would
-- render for a signed-in visitor and silently vanish for an anonymous one.
create or replace function public.public_business_profile(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  SELECT jsonb_build_object(
    'id', bp.id,
    'name', bp.name,
    'business_name', bp.business_name,
    'category', bp.category,
    'categories', bp.categories,
    'bio', bp.bio,
    'address', bp.address,
    'logo_url', bp.logo_url,
    'cover_url', bp.cover_url,
    'cover_background_id', bp.cover_background_id,
    'is_verified', bp.is_verified,
    'reviews_count', bp.reviews_count,
    'followers_count', bp.followers_count,
    'continent_id', bp.continent_id,
    'country_id', bp.country_id,
    'public_id', bp.public_id,
    'created_at', bp.created_at,
    'updated_at', bp.updated_at
  )
  FROM public.business_profiles bp
  WHERE bp.id = p_id
    AND bp.status = 'active'
    AND (bp.deactivated_until IS NULL OR bp.deactivated_until <= now());
$function$;

-- CREATE FUNCTION hands EXECUTE to the PUBLIC pseudo-role by default; revoke first,
-- then grant exactly what the original migration granted (anon, authenticated — this
-- is one of the platform's intentional public SEO surfaces).
revoke all on function public.public_business_profile(uuid) from public;
grant execute on function public.public_business_profile(uuid) to anon, authenticated;
