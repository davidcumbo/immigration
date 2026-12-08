-- Voice notes on posts and comments — same path as group chat (120s / 2 MB / audios/).
-- Adds media columns only; upload stays on Worker POST /api/upload → audios bucket.

begin;

alter table public.comments
  add column if not exists media_url text;

alter table public.posts
  add column if not exists audio_url text;

-- Empty text is allowed when a voice note carries the comment; still capped at 5000.
alter table public.comments
  drop constraint if exists comments_content_not_empty;
alter table public.comments
  drop constraint if exists comments_content_check;

-- Exactly one of text or voice (or both: caption + audio). Refuse a blank row.
alter table public.comments
  drop constraint if exists comments_content_or_media_check;
alter table public.comments
  add constraint comments_content_or_media_check
  check (
    (char_length(btrim(coalesce(content, ''))) > 0)
    or (media_url is not null and char_length(btrim(media_url)) > 0)
  );

alter table public.comments
  drop constraint if exists comments_media_url_length_check;
alter table public.comments
  add constraint comments_media_url_length_check
  check (media_url is null or char_length(media_url) <= 2048);

alter table public.posts
  drop constraint if exists posts_audio_url_length_check;
alter table public.posts
  add constraint posts_audio_url_length_check
  check (audio_url is null or char_length(audio_url) <= 2048);

comment on column public.comments.media_url is
  'Voice note under /media/audios/{author_id}/… — same caps as group chat (2 MB / 120 s).';
comment on column public.posts.audio_url is
  'Voice note under /media/audios/{author_id}/… — same caps as group chat (2 MB / 120 s).';

-- Story thread RPC (may already exist only in production): include media_url.
-- OUT columns changed → replace requires drop first.
drop function if exists public.get_story_comments(uuid);
create or replace function public.get_story_comments(p_story_id uuid)
returns table (
  id uuid,
  parent_id uuid,
  author_id uuid,
  content text,
  media_url text,
  created_at timestamptz,
  likes_count integer,
  full_name text,
  avatar_url text
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    c.id,
    c.parent_id,
    c.author_id,
    c.content,
    c.media_url,
    c.created_at,
    coalesce(c.likes_count, 0)::integer as likes_count,
    coalesce(p.full_name, '')::text as full_name,
    p.avatar_url
  from public.comments c
  left join public.profiles p on p.id = c.author_id
  where c.story_id = p_story_id
    and exists (
      select 1
      from public.turismo_posts tp
      where tp.id = p_story_id
        and tp.status = 'approved'
        and (tp.expires_at is null or tp.expires_at > now())
    )
  order by c.created_at asc;
$$;

revoke all on function public.get_story_comments(uuid) from public;
grant execute on function public.get_story_comments(uuid) to authenticated;

-- Aggregator hydrate: same card shape as before, plus audio_url for voice posts.
create or replace function public.feed_hydrate_posts(p_ids uuid[])
returns jsonb
language sql
stable
security invoker
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  from (
    select p.id, p.title, p.content, p.image_url, p.background_id, p.youtube_url, p.audio_url, p.created_at,
           p.author_id, p.business_id, p.text_align, p.vertical_align,
           p.likes_count, p.comments_count, p.reposts_count,
           p.status,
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
     where p.id = any ((coalesce(p_ids, '{}'::uuid[]))[1:50])
       and p.status = 'approved' and p.youtube_url is null
  ) x;
$function$;

revoke all on function public.feed_hydrate_posts(uuid[]) from public, anon;
grant execute on function public.feed_hydrate_posts(uuid[]) to authenticated;

comment on function public.feed_hydrate_posts(uuid[]) is
  'Feed cards by id (approved posts without an external video link), including audio_url for voice posts. Up to 50 ids.';

-- Shared feed page cache: same card columns + audio_url (fallback path beside the aggregator).
create or replace function public.get_cached_feed_page(
  p_page integer default 0,
  p_turismo_cursor timestamptz default null
) returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  with bounds as (
    select greatest(0, least(coalesce(p_page, 0), 500)) as page
  ),
  feed_posts as (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb) as value
    from (
      select p.id, p.title, p.content, p.image_url, p.background_id, p.youtube_url, p.audio_url, p.created_at,
             p.author_id, p.business_id, p.text_align, p.vertical_align,
             p.likes_count, p.comments_count, p.reposts_count,
             p.status,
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
  ),
  feed_help as (
    select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc), '[]'::jsonb) as value
    from (
      select r.id, r.title, r.city, r.country_name, r.currency, r.target_amount,
             r.confirmed_gross, r.progress_pct, r.description, coalesce(r.reviewed_at, r.created_at) as created_at
      from public.community_help_public_list(null, null, null, 5, 0) r
      limit 5
    ) h
  )
  select jsonb_build_object(
    'posts', feed_posts.value,
    'turismo', turismo.value,
    'events', feed_events.value,
    'help', feed_help.value
  )
  from feed_posts, turismo, feed_events, feed_help;
$function$;

revoke all on function public.get_cached_feed_page(integer, timestamptz) from public, anon;
grant execute on function public.get_cached_feed_page(integer, timestamptz) to authenticated;

-- Profile shared cache: include audio_url on every post/repost card.
create or replace function public.get_cached_profile_view(p_profile_id uuid)
returns jsonb
language sql
stable
set search_path = pg_catalog, public
as $$
  -- The only post columns a profile view shares: a column joins only by being named here.
  with post_rows as not materialized (
    select id, author_id, business_id, title, content, image_url, background_id, youtube_url, audio_url,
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
    'businessProfile', (select value from business)
  )
  from profile_posts, profile_reposts;
$$;

revoke all on function public.get_cached_profile_view(uuid) from public, anon;
grant execute on function public.get_cached_profile_view(uuid) to authenticated;

commit;
