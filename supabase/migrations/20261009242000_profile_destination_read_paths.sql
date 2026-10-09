-- =====================================================================================
-- profile_destination_read_paths — every read path of the profile page carries the destination
-- (step 4 of the geography work; the column itself is 20261009240000)
--
-- The four-path rule (20261005140000): a column the profile page renders must exist in ALL of
-- profiles_private (the session profile and the editor's fallback seed), get_profile_by_id
-- (someone else's profile, direct), get_cached_profile_view (someone else's profile through the
-- Worker cache) and ProfilePage's own select. destination_country joins all four.
-- profiles_private also gains the four geography codes the editor has written since
-- 20261009210000 — its own comment: "every column the profile editor can write must be
-- selectable here, or the editor seeds that field blank".
--
-- Separate from 20261009240000 because these definitions read most of the schema (posts, polls,
-- reposts, business profiles…), which the local PGlite suite of the destination does not have.
-- Applied right after it, and before the frontend that selects destination_country.
-- =====================================================================================

-- ── Every read path of the profile page ────────────────────────────────────────────────
-- The session profile (AuthContext) and the editor's fallback seed. New columns go at the end:
-- CREATE OR REPLACE VIEW can only append.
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
  p.poster_background_id,
  p.country_code,
  p.origin_country_code,
  p.current_city_id,
  p.origin_city_id,
  p.destination_country_code,
  p.destination_country
from public.profiles p
-- The four principals allowed to see a profile's private columns (unchanged):
where p.id = (select auth.uid())          -- your own row
   or (select public.is_admin())          -- platform admin
   or (select public.is_active_worker())  -- any active staff member
   or (select public.fin_can_view());     -- any financial role holder

revoke all on public.profiles_private from anon, authenticated;
grant select on public.profiles_private to authenticated;

-- Someone else's profile, read directly (the fallback when the Worker cache is off or misses).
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
      'destination_country', p.destination_country,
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

-- Someone else's profile through the Worker's shared cache (/api/profile/view). SECURITY
-- INVOKER: the visitor's own column grants apply, and destination_country is granted above.
create or replace function public.get_cached_profile_view(p_profile_id uuid)
returns jsonb
language sql
stable
set search_path = pg_catalog, public
as $$
  with profile_row as (
    select jsonb_build_object(
      'id', p.id, 'username', p.username, 'full_name', p.full_name, 'created_at', p.created_at, 'role', p.role,
      'avatar_url', p.avatar_url, 'poster_url', p.poster_url, 'poster_background_id', p.poster_background_id,
      'continent', p.continent, 'country', p.country,
      'language', p.language, 'preferred_language', p.preferred_language, 'theme', p.theme,
      'bio', p.bio, 'origin_continent', p.origin_continent, 'origin_country', p.origin_country,
      'origin_city', p.origin_city, 'current_city', p.current_city,
      'destination_country', p.destination_country,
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
      ) order by p.created_at desc, p.id desc
    ), '[]'::jsonb) as value
    -- The newest page only (PROFILE_GRID_PAGE_SIZE in ProfilePage.tsx); older posts are read
    -- directly, under the visitor's own RLS, as they ask for them.
    from (
      select * from public.posts
       where author_id = p_profile_id and business_id is null and status = 'approved'
       order by created_at desc, id desc
       limit 30
    ) p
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
    -- Likewise the newest page only.
    from (
      select rp.* from public.reposts rp
        join public.posts vp on vp.id = rp.post_id and vp.status = 'approved'
       where rp.author_id = p_profile_id
       order by rp.created_at desc
       limit 30
    ) r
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
  posts_count as (
    select count(*) as value
    from public.posts
    where author_id = p_profile_id and business_id is null and status = 'approved'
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
    'postsCount', (select value from posts_count),
    'reposts', profile_reposts.value,
    'journeys', profile_journeys.value,
    'businessProfile', (select value from business)
  )
  from profile_posts, profile_reposts, profile_journeys;
$$;

revoke all on function public.get_cached_profile_view(uuid) from public, anon;
grant execute on function public.get_cached_profile_view(uuid) to authenticated;

NOTIFY pgrst, 'reload schema';
