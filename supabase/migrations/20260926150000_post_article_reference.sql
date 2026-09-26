-- Lets an author attach a published blog ARTICLE to a post as a "read more" reference.
-- Shows up in the feed as a small button beside the slide-carousel dots (or, on a post
-- with no slides, alone in the cover's corner), linking through to /blog?slug=...
--
-- One nullable FK column on `posts`, not a join table: a post references at most one
-- article, and the relationship carries no data of its own (no caption, no position) —
-- exactly the shape background_id/youtube_url already use on this same table.

alter table public.posts
  add column if not exists referenced_article_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'posts_referenced_article_id_fkey'
  ) then
    alter table public.posts
      add constraint posts_referenced_article_id_fkey
      foreign key (referenced_article_id) references public.blog_posts(id) on delete set null;
  end if;
end $$;

create index if not exists idx_posts_referenced_article_id
  on public.posts (referenced_article_id) where referenced_article_id is not null;

-- Table-level grants already cover every column on `posts` (confirmed live: no
-- column-level ACL entries exist on it — see the migration-ordering-column-revokes
-- gotcha this deliberately does NOT trigger), so no GRANT/REVOKE is needed here.

-- Validates the reference at write time rather than trusting the client: a post may only
-- point at a row that is (a) an ARTICLE, not a news item — this is a "read more" on an
-- evergreen guide, not a way to piggyback a post onto breaking news — and (b) published,
-- so a post can never link to another author's draft. Scoped to only fire when the
-- column is actually being set (mirrors search_sync_posts's own `UPDATE OF ...` scoping
-- on this table), and skipped entirely when it's being cleared (null needs no check).
create or replace function public.enforce_post_referenced_article()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.referenced_article_id is null then
    return new;
  end if;

  if not exists (
    select 1 from public.blog_posts
    where id = new.referenced_article_id
      and is_published = true
      and is_news = false
  ) then
    raise exception 'referenced_article_id must point at a published article' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_post_referenced_article_trg on public.posts;
create trigger enforce_post_referenced_article_trg
  before insert or update of referenced_article_id on public.posts
  for each row execute function public.enforce_post_referenced_article();

-- ---------------------------------------------------------------------------
-- get_cached_feed_page: add the referenced article's public fields to each post's
-- JSON, the same shape `business` already uses (an FK-joined object, null when unset).
-- ---------------------------------------------------------------------------
create or replace function public.get_cached_feed_page(p_page integer DEFAULT 0, p_turismo_cursor timestamp with time zone DEFAULT NULL::timestamp with time zone)
returns jsonb
language sql
stable
set search_path to 'pg_catalog', 'public'
as $$
  with bounds as (
    select greatest(0, least(coalesce(p_page, 0), 500)) as page
  ),
  feed_posts as (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) as value
    from (
      select p.id, p.title, p.content, p.image_url, p.background_id, p.youtube_url, p.created_at,
             p.author_id, p.business_id, p.text_align, p.vertical_align,
             p.likes_count, p.comments_count, p.reposts_count,
             p.status, p.moderation_note,
             jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role) as author,
             case when b.id is null then null else jsonb_build_object(
               'id', b.id, 'name', b.business_name, 'avatar', b.logo_url,
               'is_verified', b.is_verified, 'public_id', b.public_id
             ) end as business,
             case when ra.id is null then null else jsonb_build_object(
               'id', ra.id, 'title', ra.title, 'slug', ra.slug,
               'summary', ra.summary, 'cover_image', ra.cover_image, 'category', ra.category
             ) end as referenced_article,
             coalesce((
               select jsonb_agg(jsonb_build_object(
                 'id', s.id, 'position', s.position, 'background_color', s.background_color,
                 'title', s.title, 'content', s.content, 'text_align', s.text_align,
                 'vertical_align', s.vertical_align, 'created_at', s.created_at
               ) order by s.position)
               from public.post_slides s where s.post_id = p.id
             ), '[]'::jsonb) as slides,
             coalesce((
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
             ), null) as poll
      from public.posts p
      left join public.profiles a on a.id = p.author_id
      left join public.business_profiles b on b.id = p.business_id
      left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
      cross join bounds z
      where p.status = 'approved' and p.youtube_url is null
      order by p.created_at desc
      limit 20 offset ((select page from bounds) * 20)
    ) x
  ),
  turismo as (
    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) as value
    from public.get_paginated_turismo_posts(p_turismo_cursor, 10) t
  ),
  journeys as (
    select coalesce(jsonb_agg(
      to_jsonb(j) || jsonb_build_object('profiles', jsonb_build_object(
        'full_name', p.full_name, 'avatar_url', p.avatar_url, 'role', p.role
      )) order by j.created_at desc
    ), '[]'::jsonb) as value
    from (
      select tj.*
      from public.turismo_journeys tj
      cross join bounds
      where (tj.status = 'published' or tj.status is null)
      order by tj.created_at desc
      limit 5 offset ((select page from bounds) * 5)
    ) j
    left join public.profiles p on p.id = j.user_id
  ),
  feed_events as (
    select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at desc), '[]'::jsonb) as value
    from (
      select ev.id, ev.title, ev.description, ev.category, ev.city, ev.event_date,
             ev.start_time, ev.max_participants, ev.participant_count, ev.created_at,
             case when c.id is null then null else jsonb_build_object('name', c.name) end as countries
      from public.events ev
      left join public.countries c on c.id = ev.country_id
      cross join bounds
      order by ev.created_at desc
      limit 5 offset ((select page from bounds) * 5)
    ) e
  )
  select jsonb_build_object(
    'posts', feed_posts.value,
    'turismo', turismo.value,
    'journeys', journeys.value,
    'events', feed_events.value
  )
  from feed_posts, turismo, journeys, feed_events;
$$;

-- ---------------------------------------------------------------------------
-- get_cached_profile_view: same addition, merged onto the `to_jsonb(p)` base row (which
-- already carries the raw referenced_article_id uuid) so both CTEs expose the same
-- joined `referenced_article` object PostCard reads everywhere else.
-- ---------------------------------------------------------------------------
create or replace function public.get_cached_profile_view(p_profile_id uuid)
returns jsonb
language sql
stable
set search_path to 'pg_catalog', 'public'
as $$
  with profile_row as (
    select jsonb_build_object(
      'id', p.id, 'full_name', p.full_name, 'created_at', p.created_at, 'role', p.role,
      'avatar_url', p.avatar_url, 'continent', p.continent, 'country', p.country,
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
    -- Same invariance requirement as get_cached_feed_page above: this function's
    -- result is cached per p_profile_id, shared across every caller who views that
    -- profile — never conditioned on auth.uid()/is_admin(). ProfilePage.tsx already
    -- only routes here when viewing someone ELSE's profile (isOwnProfile is false);
    -- your own profile always uses the direct, uncached, RLS-backed query instead.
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
