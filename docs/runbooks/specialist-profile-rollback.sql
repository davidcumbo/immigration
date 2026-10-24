-- ROLLBACK of the specialist profile unification: 20261023102000 (C), 20261023101000 (B) and
-- 20261023100000 (A), in that order. Built from production as it was on 2026-10-22, before the
-- release (scratchpad db/live/*.sql = pg_get_functiondef of every replaced function). Run in ONE
-- transaction, only with the owner's go, after the Worker and Pages have been rolled back.
--
-- What comes back: the four replaced functions (live bodies below), the two business_profiles
-- policies, the business_followers grants and policies, the business_followers rows, the migrated
-- user_follows rows, posts.business_id, the pages' old identity columns and the deleted page with
-- its two reviews. What does NOT come back (the owner's decisions, kept on purpose): the profile
-- backfill of A step 3 — an avatar, cartaz or bio the profile received from its page stays on the
-- profile (the page's own copy of each is restored from the backup, so nothing is lost).
-- The backup tables stay until phase 2 drops them.
begin;
set local lock_timeout = '5s';

-- ============================================================================
-- C down (20261023102000_specialist_public_profile.sql)
-- ============================================================================
drop function if exists public.public_specialist_profile(uuid);

-- public_sitemap_data as production had it (md5 5a0b6a29de7aacad6a0befd9bfdde740)
CREATE OR REPLACE FUNCTION public.public_sitemap_data()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT jsonb_build_object(
    'specialists', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', s.id, 'lastmod', s.updated_at) ORDER BY s.updated_at DESC NULLS LAST)
      FROM (SELECT bp.id, bp.updated_at FROM public.business_profiles bp
            WHERE bp.status = 'active' AND (bp.deactivated_until IS NULL OR bp.deactivated_until <= now())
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
$function$;

revoke all on function public.public_sitemap_data() from public;
grant execute on function public.public_sitemap_data() to anon, authenticated;

-- ============================================================================
-- B down (20261023101000_specialist_follow_unification.sql)
-- ============================================================================
drop trigger if exists user_follows_mirror_page on public.user_follows;
drop function if exists public.user_follows_mirror_page();
drop trigger if exists business_profiles_mirror_followers on public.business_profiles;
drop function if exists public.business_profiles_mirror_followers();

-- The companions the migration created: the backup's (follower, owner) pairs that carry the
-- page follow's own created_at (a relation that existed before keeps its own time and stays).
-- sync_user_follows_count brings companions_count/accompanying_count back down.
delete from public.user_follows uf
 using public.business_followers_backup_20261023 bf
  join public.business_profiles bp on bp.id = bf.business_id
 where uf.follower_id = bf.user_id
   and uf.followed_id = bp.owner_id
   and uf.created_at = bf.created_at;

-- The page follows as they were (business_followers_count_sync restores followers_count).
delete from public.business_followers;
insert into public.business_followers (id, business_id, user_id, created_at)
select k.id, k.business_id, k.user_id, k.created_at
  from public.business_followers_backup_20261023 k
 where exists (select 1 from public.business_profiles bp where bp.id = k.business_id)
   and exists (select 1 from public.profiles p where p.id = k.user_id);

-- Grants and the three write policies, in the form production had on 2026-10-22 (the two
-- permissive ones live with role public and a bare is_admin(); 20260726000004 had written
-- them "to authenticated" with (select public.is_admin())).
grant insert, delete on public.business_followers to authenticated;
drop policy if exists "Users follow as themselves" on public.business_followers;
create policy "Users follow as themselves"
    on public.business_followers for insert to public
    with check ((select auth.uid()) = user_id);
drop policy if exists "Users unfollow their own follow" on public.business_followers;
create policy "Users unfollow their own follow"
    on public.business_followers for delete to public
    using ((select auth.uid()) = user_id or public.is_admin());
drop policy if exists compliance_gate_insert_business_followers on public.business_followers;
create policy compliance_gate_insert_business_followers
    on public.business_followers as restrictive for insert to authenticated
    with check (not (select public.has_pending_compliance()));

-- ============================================================================
-- A down (20261023100000_specialist_profile_identity.sql)
-- ============================================================================
drop trigger if exists profiles_specialist_identity_required on public.profiles;
drop function if exists public.profiles_specialist_identity_required();
drop trigger if exists business_profiles_identity_guard on public.business_profiles;
drop function if exists public.business_profiles_identity_guard();
drop trigger if exists business_profiles_orphaned on public.business_profiles;
drop function if exists public.business_profiles_orphaned();
drop trigger if exists profiles_mirror_specialist_identity on public.profiles;
drop function if exists public.profiles_mirror_specialist_identity();
drop function if exists public.specialist_identity_from_profile(uuid);
drop function if exists public.specialist_identity_of(uuid);
drop function if exists public.specialist_register(text[], uuid, uuid, text, text, text);
drop function if exists public.specialist_update(jsonb);
drop function if exists public.specialist_validate_patch(jsonb);

-- The two policies as production had them on 2026-10-22 (both with role public).
drop policy if exists business_profiles_insert on public.business_profiles;
create policy business_profiles_insert on public.business_profiles
  for insert to public
  with check (owner_id = (select auth.uid()));
drop policy if exists business_profiles_update on public.business_profiles;
create policy business_profiles_update on public.business_profiles
  for update to public
  using (owner_id = (select auth.uid()) or (select public.is_admin()))
  with check (owner_id = (select auth.uid()) or (select public.is_admin()));

-- The deleted ownerless page, whole, then its two reviews.
insert into public.business_profiles (
  id, owner_id, name, category, reviews_count, created_at, address, bio, business_name, cover_url,
  is_verified, logo_url, status, admin_message, categories, email, phone, deactivated_until,
  deactivation_reason, updated_at, continent_id, country_id, public_id, followers_count,
  moderated_by, moderated_at, cover_background_id, timezone)
select k.id, k.owner_id, k.name, k.category, k.reviews_count, k.created_at, k.address, k.bio, k.business_name, k.cover_url,
       k.is_verified, k.logo_url, k.status, k.admin_message, k.categories, k.email, k.phone, k.deactivated_until,
       k.deactivation_reason, k.updated_at, k.continent_id, k.country_id, k.public_id, k.followers_count,
       k.moderated_by, k.moderated_at, k.cover_background_id, k.timezone
  from public.business_profiles_identity_backup_20261023 k
 where k.owner_id is null
   and not exists (select 1 from public.business_profiles b where b.id = k.id);

-- While 20261024140000 (verified reviews) stands, the table refuses a review no confirmed session
-- backs — and these two never had one: they go to its unverified backup instead
-- (docs/runbooks/verified-reviews-rollback.sql returns that backup to the table).
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'reviews' and column_name = 'booking_id') then
    insert into public.reviews_unverified_20261024 (id, business_id, user_id, rating, comment, created_at)
    select k.id, k.business_id, k.user_id, k.rating, k.comment, k.created_at
      from public.reviews_ownerless_page_backup_20261023 k
     where not exists (select 1 from public.reviews_unverified_20261024 r where r.id = k.id);
  else
    insert into public.reviews (id, business_id, user_id, rating, comment, created_at)
    select k.id, k.business_id, k.user_id, k.rating, k.comment, k.created_at
      from public.reviews_ownerless_page_backup_20261023 k
     where not exists (select 1 from public.reviews r where r.id = k.id);
  end if;
end $$;

-- Every page's own name, logo, cover and bio.
update public.business_profiles b
   set business_name = k.business_name,
       name = k.name,
       logo_url = k.logo_url,
       cover_url = k.cover_url,
       cover_background_id = k.cover_background_id,
       bio = k.bio
  from public.business_profiles_identity_backup_20261023 k
 where k.id = b.id;

-- posts.business_id (4 rows).
update public.posts p
   set business_id = k.business_id
  from public.posts_business_id_backup_20261023 k
 where k.post_id = p.id
   and exists (select 1 from public.business_profiles b where b.id = k.business_id);

-- The three functions as production had them (md5 085bc5cb74573e1391d4fff39d24e656,
-- 7da114fb5d38d0cc0dd14aae3a5756b8, 793d7d7f0bd58e542aee503718eb5bc6).
CREATE OR REPLACE FUNCTION public.get_cached_profile_view(p_profile_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  -- The only post columns a profile view shares: a column joins only by being named here.
  with post_rows as not materialized (
    select id, author_id, business_id, title, content, image_url, background_id, youtube_url,
           text_align, vertical_align, is_turismo, status, likes_count, comments_count, reposts_count,
           created_at, referenced_article_id, hashtags, route_phrase, route_origin_country_id,
           route_destination_country_id
      from public.posts
  ),
  profile_row as (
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
      select * from post_rows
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
    join post_rows p on p.id = r.post_id and p.status = 'approved'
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
$function$;

revoke all on function public.get_cached_profile_view(uuid) from public, anon;
grant execute on function public.get_cached_profile_view(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.hub_analytics()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_business_id uuid := public.hub_require_business();
  v_zone text := (select coalesce(bp.timezone, 'UTC') from public.business_profiles bp where bp.id = v_business_id);
begin
  return jsonb_build_object(
    'followers', (
      select count(*) from public.business_followers f where f.business_id = v_business_id
    ),
    'posts', (
      select count(*) from public.posts po where po.business_id = v_business_id
    ),
    'services', (
      select count(*) from public.services s where s.business_id = v_business_id
    ),
    'bookings_total', (
      select count(*) from public.bookings b where b.business_id = v_business_id
    ),
    'bookings_approved', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status in ('approved', 'completed')
    ),
    'bookings_pending', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'distinct_clients', (
      select count(distinct b.user_id) from public.bookings b
       where b.business_id = v_business_id and b.user_id is not null
    ),
    'reviews_count', (
      select count(*) from public.reviews r where r.business_id = v_business_id
    ),
    'rating', (
      select round(avg(r.rating)::numeric, 1) from public.reviews r
       where r.business_id = v_business_id and r.rating is not null
    ),
    'bookings_by_month', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select to_char(date_trunc('month', b.starts_at at time zone v_zone), 'YYYY-MM') as month,
               count(*) as total,
               count(*) filter (where b.status in ('approved', 'completed')) as approved
          from public.bookings b
         where b.business_id = v_business_id
           and b.starts_at >= ((now() at time zone v_zone)::date - interval '6 months') at time zone v_zone
         group by 1 order by 1
      ) x
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.hub_analytics() from public, anon;
grant execute on function public.hub_analytics() to authenticated;

CREATE OR REPLACE FUNCTION public.rec_surface_specialists(p_limit integer DEFAULT 12, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  s public.recommendation_settings;
  p jsonb; w jsonb; lim jsonb;
  v_limit integer := greatest(1, least(COALESCE(p_limit, 12), 50));
  v_offset integer := greatest(0, least(COALESCE(p_offset, 0), 500));
  v_pool integer; v_fatigue integer; v_cooldown integer; v_per_country integer;
  v_personalized boolean;
  v_items jsonb;
  v_fatigued uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.recommendation_settings WHERE id;
  p := public.rec_viewer_profile(v_uid);
  w := COALESCE(s.weights->'specialists', '{}'::jsonb);
  lim := COALESCE(s.limits, '{}'::jsonb);
  v_pool := greatest(20, least(COALESCE((lim->>'candidate_pool')::integer, 300), 1000));
  v_fatigue := COALESCE((lim->>'max_impressions_before_fatigue')::integer, 4);
  v_cooldown := COALESCE((lim->>'fatigue_cooldown_hours')::integer, 72);
  v_per_country := greatest(1, COALESCE((lim->>'max_per_country')::integer, 6));
  v_personalized := COALESCE((p->>'personalized')::boolean, false)
                    AND COALESCE((s.surfaces->>'specialists')::boolean, true);

  -- Hoisted once instead of one rec_is_fatigued() call per candidate: everything the
  -- check needs (user, kind, thresholds) is known before candidates exist.
  SELECT COALESCE(array_agg(x.entity_id), '{}'::uuid[]) INTO v_fatigued
    FROM public.recommendation_exposures x
   WHERE x.user_id = v_uid AND x.entity_kind = 'specialist' AND x.engagements = 0
     AND x.impressions >= v_fatigue
     AND x.last_seen_at > now() - make_interval(hours => v_cooldown);

  WITH candidates AS (
    SELECT b.id, b.business_name, b.name, b.logo_url, b.category, b.is_verified,
           b.public_id, b.country_id, b.owner_id, b.bio, b.created_at,
           t.topics AS topics, t.language AS lang,
           COALESCE(rv.avg_rating, 0) AS avg_rating, COALESCE(rv.n, 0) AS review_count
      FROM public.business_profiles b
      LEFT JOIN public.path_content_tags t ON t.kind = 'specialist' AND t.target_id = b.id
      LEFT JOIN LATERAL (
        SELECT avg(r.rating)::numeric AS avg_rating, count(*) AS n
          FROM public.reviews r WHERE r.business_id = b.id
      ) rv ON true
     WHERE b.status = 'active'
       AND (b.deactivated_until IS NULL OR b.deactivated_until < now())
     ORDER BY b.created_at DESC
     LIMIT v_pool
  ),
  scored AS (
    SELECT c.*,
      (CASE WHEN v_personalized THEN
          public.paths_knob(w, 'w_interest', 3.0, 0, 20) * public.rec_topic_match(p, c.topics)
        + public.paths_knob(w, 'w_country', 4.0, 0, 20)
          * COALESCE((p->'country'->>c.country_id::text)::numeric, 0)
        + public.paths_knob(w, 'w_language', 1.5, 0, 20)
          * public.rec_dim_match(p, 'language', c.lang)
        ELSE 0 END)
      -- Trust and completeness apply whether or not personalization is on: they are
      -- properties of the listing, not of the viewer.
      + public.paths_knob(w, 'w_verified', 2.0, 0, 20) * (CASE WHEN c.is_verified THEN 1 ELSE 0 END)
      + public.paths_knob(w, 'w_completeness', 1.0, 0, 20)
        * ((CASE WHEN COALESCE(btrim(c.bio), '') <> '' THEN 0.34 ELSE 0 END)
         + (CASE WHEN c.logo_url IS NOT NULL THEN 0.33 ELSE 0 END)
         + (CASE WHEN c.category IS NOT NULL THEN 0.33 ELSE 0 END))
      -- Rating damped by review count, so one five-star review cannot outrank a real
      -- track record. Zero-review pages score 0 here rather than being penalised.
      + public.paths_knob(w, 'w_rating', 1.5, 0, 20)
        * (COALESCE(c.avg_rating, 0) / 5.0)
        * (c.review_count::numeric / (c.review_count + 3))
      + public.paths_knob(w, 'w_freshness', 0.5, 0, 20)
        * public.rec_freshness(c.created_at, 720) AS score
      FROM candidates c
     WHERE NOT public.rec_blocked(p, v_uid, c.id, c.owner_id, c.country_id, c.topics)
       AND c.id <> ALL (v_fatigued)
  ),
  ranked AS (
    SELECT sc.*, row_number() OVER (
             PARTITION BY COALESCE(sc.country_id, '00000000-0000-0000-0000-000000000000'::uuid)
             ORDER BY sc.score DESC, sc.created_at DESC) AS country_rank
      FROM scored sc
  )
  SELECT COALESCE(jsonb_agg(q.obj ORDER BY q.diverse DESC, q.score DESC, q.created_at DESC),
                  '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'score', round(r.score::numeric, 4),
               'reason', public.rec_reason(p, 'specialist', r.topics, r.country_id,
                                           r.owner_id, r.id, false, NOT v_personalized),
               'display', jsonb_build_object(
                 'name', COALESCE(r.business_name, r.name), 'logoUrl', r.logo_url,
                 'category', r.category, 'isVerified', r.is_verified,
                 'publicId', r.public_id, 'countryId', r.country_id)
             ) AS obj,
             -- Diversity as a sort key, so a thin directory still fills the page.
             (r.country_rank <= v_per_country) AS diverse,
             r.score, r.created_at
        FROM ranked r
       ORDER BY diverse DESC, r.score DESC, r.created_at DESC
       OFFSET v_offset LIMIT v_limit
    ) q;

  RETURN jsonb_build_object('surface', 'specialists',
                            'personalized', v_personalized, 'items', v_items);
END;
$function$;

revoke all on function public.rec_surface_specialists(integer, integer) from public, anon;
grant execute on function public.rec_surface_specialists(integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
