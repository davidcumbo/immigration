-- One topic on a profile. The card lives on the profile row the page already reads
-- (session view, get_profile_by_id, get_cached_profile_view, public specialist).
-- No extra query, no join on the profile read. The member writes only pinned_topic_id,
-- through the own-row update that already saves the look. A trigger checks they belong
-- to the topic's group and writes the public card. Pinning another topic replaces this one.
--
-- ROLLBACK (as postgres, in one transaction): drop the triggers and functions below,
-- then drop the two columns. The replaced functions and the view keep the column in
-- their lists; leave them (a view cannot lose a column in place). The client stops
-- reading pinned_topic.

set local lock_timeout = '5s';

alter table public.profiles
  add column if not exists pinned_topic_id uuid references public.group_topics(id) on delete set null,
  add column if not exists pinned_topic jsonb;

create index if not exists profiles_pinned_topic_id_idx
  on public.profiles (pinned_topic_id)
  where pinned_topic_id is not null;

comment on column public.profiles.pinned_topic_id is
  'The one topic this member pins on their profile. NULL = none. Replacing it is the only way to pin another.';
comment on column public.profiles.pinned_topic is
  'Public card of that topic, written by profiles_pin_topic. Profile reads return this column and do not join group_topics.';

create or replace function public.profiles_pin_topic()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_card jsonb;
begin
  if new.pinned_topic_id is not distinct from old.pinned_topic_id
     and new.pinned_topic is not distinct from old.pinned_topic then
    return new;
  end if;
  if new.pinned_topic_id is null then
    new.pinned_topic := null;
    return new;
  end if;
  if new.pinned_topic_id is distinct from old.pinned_topic_id
     and not exists (
       select 1
         from public.group_topics t
         join public.group_members m
           on m.group_id = t.group_id
          and m.user_id = new.id
        where t.id = new.pinned_topic_id
          and t.deleted_at is null
          and t.expires_at > now()
     ) then
    raise exception 'topic_not_pinnable' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'color', coalesce(t.color, '#000000'),
    'group_id', g.id,
    'group_name', g.name,
    'expires_at', t.expires_at
  )
    into v_card
    from public.group_topics t
    join public.community_groups g on g.id = t.group_id
   where t.id = new.pinned_topic_id
     and t.deleted_at is null
     and t.expires_at > now();
  if v_card is null then
    new.pinned_topic_id := null;
    new.pinned_topic := null;
    return new;
  end if;
  new.pinned_topic := v_card;
  return new;
end;
$$;

revoke all on function public.profiles_pin_topic() from public, anon, authenticated;

drop trigger if exists profiles_pin_topic on public.profiles;
create trigger profiles_pin_topic
  before update of pinned_topic_id, pinned_topic on public.profiles
  for each row execute function public.profiles_pin_topic();

-- A renamed, recoloured, deleted or expired topic refreshes the few profiles that pin it.
create or replace function public.profiles_pin_topic_refresh()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.profiles
     set pinned_topic = null
   where pinned_topic_id = new.id;
  return new;
end;
$$;

revoke all on function public.profiles_pin_topic_refresh() from public, anon, authenticated;

drop trigger if exists profiles_pin_topic_refresh on public.group_topics;
create trigger profiles_pin_topic_refresh
  after update of name, color, deleted_at, expires_at on public.group_topics
  for each row execute function public.profiles_pin_topic_refresh();

create or replace function public.profiles_pin_group_rename()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.profiles p
     set pinned_topic = null
    from public.group_topics t
   where t.id = p.pinned_topic_id
     and t.group_id = new.id;
  return new;
end;
$$;

revoke all on function public.profiles_pin_group_rename() from public, anon, authenticated;

drop trigger if exists profiles_pin_group_rename on public.community_groups;
create trigger profiles_pin_group_rename
  after update of name on public.community_groups
  for each row execute function public.profiles_pin_group_rename();

create or replace view public.profiles_private
with (security_barrier = true, security_invoker = false)
as
select
  p.id,
  p.username,
  case when g.email then p.email end as email,
  p.full_name,
  p.created_at,
  p.role,
  p.avatar_url,
  case when g.moderation then p.status end as status,
  case when g.moderation then p.is_banned end as is_banned,
  p.continent,
  p.country,
  p.language,
  p.preferred_language,
  p.theme,
  case when g.full_record then p.gender end as gender,
  case when g.full_record then p.birth_date end as birth_date,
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
  case when g.deactivation then p.deactivated_until end as deactivated_until,
  case when g.full_record then p.deactivation_reason end as deactivation_reason,
  p.poster_url,
  p.poster_background_id,
  p.country_code,
  p.origin_country_code,
  p.current_city_id,
  p.origin_city_id,
  p.destination_country_code,
  p.destination_country,
  -- Added to the view by 20261107200000_account_accessibility: the member's own reading and display
  -- preferences, shown by no staff screen, so the owner and the administrator only.
  case when g.full_record then p.accessibility end as accessibility,
  case when g.full_record then p.content_quality end as content_quality,
  -- The one topic pinned on this profile. Public: whoever can see the row can see the card.
  p.pinned_topic
from public.profiles p
cross join lateral (
  select
    f.full_record,
    f.full_record or f.people or f.reports as moderation,
    f.full_record or f.people as deactivation,
    f.full_record or f.people or f.reports or f.directory as email
  from (
    select
      (p.id = (select auth.uid()) or (select public.is_admin())) as full_record,
      ((select public.worker_has_permission('users'))
        or (select public.worker_has_permission('deactivated'))) as people,
      (select public.worker_has_permission('reports')) as reports,
      ((select public.fin_can_view())
        or (select public.worker_has_permission('approvals'))
        or (select public.worker_has_permission('activations'))
        or (select public.worker_has_permission('messages'))
        or (select public.worker_has_permission('businesses'))
        or (select public.worker_has_permission('leadership'))
        or (select public.worker_has_permission('ai_credits'))
        or (select public.worker_has_permission('badreviews'))) as directory
  ) f
) g
where g.email;

revoke all on public.profiles_private from public, anon, authenticated;
grant select on public.profiles_private to authenticated;

create or replace function public.get_profile_by_id(p_user_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'pg_catalog', 'public'
as $function$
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
  -- (poster_url / poster_background_id). gender and birth_date are the member's own: they are
  -- returned to the member and to nobody else (the dating features read them server-side).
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
      'gender', CASE WHEN v_uid = p_user_id THEN p.gender END,
      'birth_date', CASE WHEN v_uid = p_user_id THEN p.birth_date END,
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
      'pinned_topic', p.pinned_topic,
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

revoke all on function public.get_profile_by_id(uuid) from public, anon;
grant execute on function public.get_profile_by_id(uuid) to authenticated;

create or replace function public.get_cached_profile_view(p_profile_id uuid)
returns jsonb
language sql
stable
set search_path = pg_catalog, public
as $$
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
      'pinned_topic', p.pinned_topic,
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
       where author_id = p_profile_id and status = 'approved'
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
    where p.author_id = p_profile_id and p.status = 'approved'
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
    where author_id = p_profile_id and status = 'approved'
  ),
  business as (
    -- The owner's ACTIVE page: SPECIALIST_SUMMARY_COLUMNS without the owner-only
    -- admin_message/deactivated_until, plus what the header shows (has_menu, rating, reviews).
    select jsonb_build_object(
      'id', b.id, 'owner_id', b.owner_id, 'public_id', b.public_id, 'status', b.status,
      'categories', b.categories, 'category', b.category, 'address', b.address,
      'email', b.email, 'phone', b.phone, 'continent_id', b.continent_id, 'country_id', b.country_id,
      'is_verified', b.is_verified,
      'has_menu', exists (select 1 from public.interactive_menus m where m.business_id = b.id and m.status = 'active'),
      'rating', (select round(avg(r.rating)::numeric, 1) from public.reviews r where r.business_id = b.id),
      'reviews', (select count(*) from public.reviews r where r.business_id = b.id)
    ) as value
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
      'created_at', p.created_at, 'companions_count', p.companions_count,
      'pinned_topic', p.pinned_topic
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
