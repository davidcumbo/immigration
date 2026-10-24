-- The specialist's public surface is the profile: /profile/<owner> for anonymous visitors and
-- Google, /specialists/<page id> only redirects (owner's decisions of 2026-10-22, decision 8:
-- the specialist profile stays public like today's page).
--
-- WHAT CHANGES
--   1. public_specialist_profile(p_id): the profile and the professional summary of an ACTIVE
--      page whose owner is an active, unbanned member — by profile id or by the legacy page id.
--      Served by the Worker at GET /api/public/specialist?id=<uuid>. Never the professional email
--      or phone (as public_business_profile never did).
--   2. public_sitemap_data: the specialists entries carry the owner's id (the sitemap lists
--      /profile/<owner>) and only owners public_specialist_profile answers for — never a banned,
--      deactivated or non-active member, whose /profile/<id> the Worker serves as 404.
--      public_business_profile is NOT dropped: a rolled-back Worker keeps working.
--
-- BEFORE APPLYING: md5(pg_get_functiondef(...)) of the live definition this replaces, read on
-- production on 2026-10-22 (equal to its last migration body, 20261004220000):
--   public_sitemap_data()  5a0b6a29de7aacad6a0befd9bfdde740
--
-- ROLLBACK: docs/runbooks/specialist-profile-rollback.sql, section "C down".

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 0. Nothing someone changed since is overwritten
-- ---------------------------------------------------------------------------
do $$
declare
  v_found text := md5(pg_get_functiondef(to_regprocedure('public.public_sitemap_data()')));
begin
  -- The definition this was written against, then the one this file writes.
  if v_found is not null and not (v_found = any (array['5a0b6a29de7aacad6a0befd9bfdde740', '9d96a86d40a7f544b63401881d063a94'])) then
    raise exception 'public.public_sitemap_data() is not the definition 20261023102000 was written against (md5 %), refusing to replace it', v_found;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. The specialist profile, for anyone
-- ---------------------------------------------------------------------------
-- has_menu means an ACTIVE menu, the one a visitor can open.
create or replace function public.public_specialist_profile(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'profile', jsonb_build_object(
      'id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url,
      'poster_url', p.poster_url, 'poster_background_id', p.poster_background_id,
      'bio', p.bio, 'profession', p.profession, 'country', p.country, 'current_city', p.current_city,
      'created_at', p.created_at, 'companions_count', p.companions_count
    ),
    'specialist', jsonb_build_object(
      'id', b.id, 'owner_id', b.owner_id, 'public_id', b.public_id,
      'categories', b.categories, 'category', b.category, 'address', b.address,
      'continent_id', b.continent_id, 'country_id', b.country_id,
      'is_verified', b.is_verified, 'status', b.status,
      'has_menu', exists (select 1 from public.interactive_menus m where m.business_id = b.id and m.status = 'active'),
      'rating', (select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = b.id),
      'reviews', (select count(*) from public.reviews r where r.business_id = b.id)
    )
  )
  from public.business_profiles b
  join public.profiles p on p.id = b.owner_id
  where (b.id = p_id or b.owner_id = p_id)
    and b.status = 'active'
    and (b.deactivated_until is null or b.deactivated_until <= now())
    and not coalesce(p.is_banned, false)
    and coalesce(p.status, 'active') = 'active'
    and (p.deactivated_until is null or p.deactivated_until < now())
  limit 1;
$$;

revoke all on function public.public_specialist_profile(uuid) from public;
grant execute on function public.public_specialist_profile(uuid) to anon, authenticated;

comment on function public.public_specialist_profile(uuid) is
  'The specialist profile for anonymous visitors: profile + professional summary of an active page whose owner is active, by profile id or legacy page id. No email or phone. Served at /api/public/specialist.';

-- ---------------------------------------------------------------------------
-- 2. The sitemap lists /profile/<owner>
-- ---------------------------------------------------------------------------
-- The live body (= 20261004220000) with one change: a specialist entry is the owner of an
-- active page who is an active, unbanned member — the same owner predicates as
-- public_specialist_profile, so every listed /profile/<owner> answers.
CREATE OR REPLACE FUNCTION public.public_sitemap_data()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT jsonb_build_object(
    'specialists', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', s.id, 'lastmod', s.updated_at) ORDER BY s.updated_at DESC NULLS LAST)
      FROM (SELECT bp.owner_id AS id, bp.updated_at FROM public.business_profiles bp
            JOIN public.profiles p ON p.id = bp.owner_id
            WHERE bp.status = 'active' AND (bp.deactivated_until IS NULL OR bp.deactivated_until <= now())
              AND NOT COALESCE(p.is_banned, false)
              AND COALESCE(p.status, 'active') = 'active'
              AND (p.deactivated_until IS NULL OR p.deactivated_until < now())
            ORDER BY bp.updated_at DESC NULLS LAST LIMIT 500) s), '[]'::jsonb),
    'accommodations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'lastmod', a.created_at) ORDER BY a.created_at DESC NULLS LAST)
      FROM (SELECT ac.id, ac.created_at FROM public.accommodations ac
            WHERE ac.status = 'active' ORDER BY ac.created_at DESC NULLS LAST LIMIT 500) a), '[]'::jsonb),
    'blog_posts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('slug', b.slug, 'lastmod', b.created_at) ORDER BY b.created_at DESC NULLS LAST)
      FROM (SELECT bl.slug, bl.created_at FROM public.blog_posts bl
            WHERE bl.is_published = true AND bl.slug IS NOT NULL
            ORDER BY bl.created_at DESC NULLS LAST LIMIT 500) b), '[]'::jsonb),
    'jobs', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', j.id, 'lastmod', j.updated_at) ORDER BY j.published_at DESC NULLS LAST)
      FROM (SELECT jo.id, jo.updated_at, jo.published_at FROM public.talent_jobs jo
            WHERE public.talent_job_publicly_open(jo.organization_id, jo.status, jo.closes_at)
            ORDER BY jo.published_at DESC NULLS LAST LIMIT 500) j), '[]'::jsonb),
    'events', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', e.id, 'lastmod', e.created_at) ORDER BY e.event_date ASC)
      FROM (SELECT ev.id, ev.created_at, ev.event_date FROM public.events ev
            WHERE ev.event_date >= current_date ORDER BY ev.event_date ASC LIMIT 500) e), '[]'::jsonb)
  );
$$;

revoke all on function public.public_sitemap_data() from public;
grant execute on function public.public_sitemap_data() to anon, authenticated;

notify pgrst, 'reload schema';
