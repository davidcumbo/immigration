-- The profile "cartaz" (profiles.poster_url / poster_background_id) was only readable on
-- the owner's own direct SELECT. Every other read path had fallen behind the two columns
-- (added in 20260917220000 and 20260925090000), which produced two different bugs the owner
-- reported as one — "the cartaz resets after a few days and the profile photo takes over":
--
--   1. VISITORS never saw a cartaz at all. ProfilePage.tsx reads someone ELSE's profile
--      through get_cached_profile_view (the Worker cache behind /api/profile/view) with
--      get_profile_by_id as its direct fallback. Neither returned poster_url or
--      poster_background_id, so the page's `poster_url || avatar_url` fallback painted the
--      avatar as the cartaz for everyone except the owner. Deterministic, from day one.
--
--   2. The OWNER's Canvas cartaz was erased by any later profile save. The session profile
--      (AuthContext → profiles_private, select('*')) seeds /profile/edit's form; the view
--      carried poster_url but not poster_background_id, so the form always held '' for it
--      and the save wrote NULL — a Canvas cartaz survived exactly until the next edit of any
--      field (bio, languages, avatar…). The owner's own row shows the end state:
--      poster_url = '' and poster_background_id = NULL, with no cartaz object left in R2.
--      (The client side of this — a save that spread the whole form instead of patching the
--      changed columns — is fixed in src/lib/profileEditForm.ts in the same change.)
--
-- Everything here is ADDITIVE (new output keys, a view column appended at the end); it
-- narrows no grant, so it is safe to apply before the matching frontend deploys. Both columns
-- are already granted to `authenticated` on the base table (20260917220000, 20260925090000),
-- so nobody gains access to data they could not already select.
--
-- Parity rule from here on, guarded by src/pages/profileHeaderLayout.test.ts: a column the
-- profile page renders must be present in ALL FOUR read paths — ProfilePage's own direct
-- select, get_profile_by_id, get_cached_profile_view and profiles_private.

-- ---------------------------------------------------------------------------
-- 1. profiles_private: the session profile. Same definition as live (20260821170000 plus the
--    poster_url column that was appended live), with poster_background_id appended. CREATE OR
--    REPLACE VIEW only permits appending, so the column order above it is preserved exactly.
-- ---------------------------------------------------------------------------
create or replace view public.profiles_private
with (security_barrier = true) as
select
  p.id,
  p.username,
  p.email,
  p.full_name,
  p.created_at,
  p.role,
  p.avatar_url,
  p.status,
  p.is_banned,
  p.continent,
  p.country,
  p.language,
  p.preferred_language,
  p.theme,
  p.gender,
  p.birth_date,
  p.bio,
  p.origin_continent,
  p.origin_country,
  p.origin_city,
  p.current_city,
  p.spoken_languages,
  p.profession,
  p.interests,
  p.platform_role,
  p.leadership_country_id,
  p.leadership_city,
  p.appointed_at,
  p.appointed_by,
  p.community_visas,
  p.deactivated_until,
  p.deactivation_reason,
  p.poster_url,
  p.poster_background_id
from public.profiles p
-- The four principals allowed to see a profile's private columns (unchanged):
where p.id = (select auth.uid())          -- your own row
   or (select public.is_admin())          -- platform admin
   or (select public.is_active_worker())  -- any active staff member
   or (select public.fin_can_view());     -- any financial role holder

comment on view public.profiles_private is
  'Full profile row — including email, birth_date, gender, the moderation fields and both '
  'cartaz columns (poster_url, poster_background_id) — restricted to the row''s own owner, a '
  'platform admin, any active worker, or any financial role holder. Read this instead of '
  'public.profiles wherever private columns are needed; public.profiles itself is '
  'column-restricted for anon and authenticated. Every column the profile editor can write '
  'must be selectable here, or the editor seeds that field blank.';

revoke all on public.profiles_private from anon, authenticated;
grant select on public.profiles_private to authenticated;

-- ---------------------------------------------------------------------------
-- 2. get_profile_by_id: the direct visitor read (20260910240000), now carrying the same
--    column set ProfilePage.tsx selects for the owner — which is what its own comment promised.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_profile_by_id(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- Self is always viewable — you cannot block yourself (user_blocks_not_self), so this
  -- is just a fast path, not a security-relevant branch.
  IF v_uid <> p_user_id AND public.users_are_blocked(v_uid, p_user_id) THEN
    RETURN NULL;
  END IF;

  -- Same column set ProfilePage.tsx selects directly for the owner — including the cartaz
  -- (poster_url / poster_background_id), which this had fallen behind on.
  RETURN (
    SELECT jsonb_build_object(
      'id', p.id,
      'username', p.username,
      'full_name', p.full_name,
      'created_at', p.created_at,
      'role', p.role,
      'avatar_url', p.avatar_url,
      'poster_url', p.poster_url,
      'poster_background_id', p.poster_background_id,
      'continent', p.continent,
      'country', p.country,
      'language', p.language,
      'preferred_language', p.preferred_language,
      'theme', p.theme,
      'gender', p.gender,
      'birth_date', p.birth_date,
      'bio', p.bio,
      'origin_continent', p.origin_continent,
      'origin_country', p.origin_country,
      'origin_city', p.origin_city,
      'current_city', p.current_city,
      'spoken_languages', p.spoken_languages,
      'profession', p.profession,
      'interests', p.interests,
      'platform_role', p.platform_role,
      'leadership_country_id', p.leadership_country_id,
      'leadership_city', p.leadership_city,
      'appointed_at', p.appointed_at,
      'appointed_by', p.appointed_by,
      'community_visas', p.community_visas,
      'leadership_country', (
        SELECT jsonb_build_object('name', c.name)
          FROM public.countries c
         WHERE c.id = p.leadership_country_id
      )
    )
    FROM public.profiles p
    WHERE p.id = p_user_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_profile_by_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_profile_by_id(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. get_cached_profile_view: the Worker-cached visitor read (last defined in
--    20260926150000). Only `profile_row` changes — username and the two cartaz columns are
--    added; posts/reposts/journeys/business are byte-for-byte the previous definition. Still
--    SECURITY INVOKER and still never conditioned on the caller (it is cached per profile).
--    The Worker cache entries written before this expire on their own TTL (5 minutes).
-- ---------------------------------------------------------------------------
create or replace function public.get_cached_profile_view(p_profile_id uuid)
returns jsonb
language sql
stable
set search_path to 'pg_catalog', 'public'
as $$
  with profile_row as (
    select jsonb_build_object(
      'id', p.id, 'username', p.username, 'full_name', p.full_name, 'created_at', p.created_at, 'role', p.role,
      'avatar_url', p.avatar_url, 'poster_url', p.poster_url, 'poster_background_id', p.poster_background_id,
      'continent', p.continent, 'country', p.country,
      'language', p.language, 'preferred_language', p.preferred_language, 'theme', p.theme,
      'bio', p.bio, 'origin_continent', p.origin_continent, 'origin_country', p.origin_country,
      'origin_city', p.origin_city, 'current_city', p.current_city,
      'spoken_languages', p.spoken_languages, 'profession', p.profession,
      'interests', p.interests, 'platform_role', p.platform_role,
      'leadership_country_id', p.leadership_country_id, 'leadership_city', p.leadership_city,
      'appointed_at', p.appointed_at, 'appointed_by', p.appointed_by,
      'community_visas', p.community_visas,
      'leadership_country', case when c.id is null then null else jsonb_build_object('name', c.name) end
    ) as value
    from public.profiles p
    left join public.countries c on c.id = p.leadership_country_id
    where p.id = p_profile_id
    limit 1
  ),
  profile_posts as (
    select coalesce(jsonb_agg(
      to_jsonb(p) || jsonb_build_object(
        'author', jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role),
        'business', case when b.id is null then null else jsonb_build_object(
          'id', b.id, 'name', b.business_name, 'avatar', b.logo_url, 'is_verified', b.is_verified
        ) end,
        'referenced_article', case when ra.id is null then null else jsonb_build_object(
          'id', ra.id, 'title', ra.title, 'slug', ra.slug,
          'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
        ) end,
        'stamps', coalesce((select jsonb_agg(jsonb_build_object('author_id', s.author_id)) from public.stamps s where s.post_id = p.id), '[]'::jsonb),
        'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id)) from public.comments c where c.post_id = p.id), '[]'::jsonb),
        'reposts', coalesce((select jsonb_agg(jsonb_build_object('author_id', r.author_id)) from public.reposts r where r.post_id = p.id), '[]'::jsonb),
        'slides', coalesce((select jsonb_agg(to_jsonb(ps) order by ps.position) from public.post_slides ps where ps.post_id = p.id), '[]'::jsonb),
        'poll', coalesce((
          select jsonb_build_object(
            'id', pl.id, 'question', pl.question, 'allow_multiple', pl.allow_multiple,
            'expires_at', pl.expires_at, 'delete_at', pl.delete_at, 'creator_id', pl.creator_id,
            'options', (
              select jsonb_agg(jsonb_build_object(
                'id', o.id, 'position', o.position, 'label', o.label, 'votes_count', o.votes_count
              ) order by o.position)
              from public.poll_options o where o.poll_id = pl.id
            )
          )
          from public.polls pl where pl.post_id = p.id
        ), null)
      ) order by p.created_at desc
    ), '[]'::jsonb) as value
    from public.posts p
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
    left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
    -- Same invariance requirement as get_cached_feed_page: this function's result is cached
    -- per p_profile_id, shared across every caller who views that profile — never
    -- conditioned on auth.uid()/is_admin(). ProfilePage.tsx already only routes here when
    -- viewing someone ELSE's profile (isOwnProfile is false); your own profile always uses
    -- the direct, uncached, RLS-backed query instead.
    where p.author_id = p_profile_id and p.business_id is null and p.status = 'approved'
  ),
  profile_reposts as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'created_at', r.created_at,
      'post', to_jsonb(p) || jsonb_build_object(
        'author', jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role),
        'business', case when b.id is null then null else jsonb_build_object(
          'id', b.id, 'name', b.business_name, 'avatar', b.logo_url, 'is_verified', b.is_verified
        ) end,
        'referenced_article', case when ra.id is null then null else jsonb_build_object(
          'id', ra.id, 'title', ra.title, 'slug', ra.slug,
          'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
        ) end,
        'stamps', coalesce((select jsonb_agg(jsonb_build_object('author_id', s.author_id)) from public.stamps s where s.post_id = p.id), '[]'::jsonb),
        'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id)) from public.comments c where c.post_id = p.id), '[]'::jsonb),
        'reposts', coalesce((select jsonb_agg(jsonb_build_object('author_id', rr.author_id)) from public.reposts rr where rr.post_id = p.id), '[]'::jsonb),
        'slides', coalesce((select jsonb_agg(to_jsonb(ps) order by ps.position) from public.post_slides ps where ps.post_id = p.id), '[]'::jsonb),
        'poll', coalesce((
          select jsonb_build_object(
            'id', pl.id, 'question', pl.question, 'allow_multiple', pl.allow_multiple,
            'expires_at', pl.expires_at, 'delete_at', pl.delete_at, 'creator_id', pl.creator_id,
            'options', (
              select jsonb_agg(jsonb_build_object(
                'id', o.id, 'position', o.position, 'label', o.label, 'votes_count', o.votes_count
              ) order by o.position)
              from public.poll_options o where o.poll_id = pl.id
            )
          )
          from public.polls pl where pl.post_id = p.id
        ), null)
      )
    ) order by r.created_at desc), '[]'::jsonb) as value
    from public.reposts r
    join public.posts p on p.id = r.post_id and p.status = 'approved'
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
    left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
    where r.author_id = p_profile_id
  ),
  profile_journeys as (
    select coalesce(jsonb_agg(
      to_jsonb(j) || jsonb_build_object('profiles', jsonb_build_object(
        'full_name', p.full_name, 'avatar_url', p.avatar_url, 'role', p.role
      )) order by j.created_at desc
    ), '[]'::jsonb) as value
    from public.turismo_journeys j
    left join public.profiles p on p.id = j.user_id
    where j.user_id = p_profile_id and (j.status = 'published' or j.status is null)
  ),
  business as (
    select jsonb_build_object('id', b.id, 'public_id', b.public_id, 'status', b.status, 'owner_id', b.owner_id) as value
    from public.business_profiles b
    where b.owner_id = p_profile_id and b.status = 'active'
    limit 1
  )
  select jsonb_build_object(
    'profile', (select value from profile_row),
    'posts', profile_posts.value,
    'reposts', profile_reposts.value,
    'journeys', profile_journeys.value,
    'businessProfile', (select value from business)
  )
  from profile_posts, profile_reposts, profile_journeys;
$$;

-- ---------------------------------------------------------------------------
-- 4. Specialist profile media: the same host-baked-URL repair 20260924180000 made for
--    profiles, which business_profiles never received. Covers and logos stored as
--    https://immitrip.com/..., https://www.immitrip.com/... or https://immi7.pages.dev/...
--    only render while that exact host stays in the CSP img-src allowlist; the object itself
--    is permanent and served by every deployment at its /media/ path. Only this
--    application's own hosts are stripped (a foreign URL is left alone).
-- ---------------------------------------------------------------------------
update public.business_profiles
set cover_url = regexp_replace(
  cover_url,
  '^https?://(immitrip\.com|www\.immitrip\.com|[a-z0-9.-]+\.pages\.dev)(/media/.+)$',
  E'\\2',
  'i'
)
where cover_url ~* '^https?://(immitrip\.com|www\.immitrip\.com|[a-z0-9.-]+\.pages\.dev)/media/.';

update public.business_profiles
set logo_url = regexp_replace(
  logo_url,
  '^https?://(immitrip\.com|www\.immitrip\.com|[a-z0-9.-]+\.pages\.dev)(/media/.+)$',
  E'\\2',
  'i'
)
where logo_url ~* '^https?://(immitrip\.com|www\.immitrip\.com|[a-z0-9.-]+\.pages\.dev)/media/.';
