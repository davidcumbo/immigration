-- Unique listeners for voice posts ("N ouviram este áudio").
-- Counter is pinned against client writes; only this SECURITY DEFINER RPC bumps it.

alter table public.posts
  add column if not exists audio_listens_count integer not null default 0;

alter table public.posts
  drop constraint if exists posts_audio_listens_count_nonneg;

alter table public.posts
  add constraint posts_audio_listens_count_nonneg check (audio_listens_count >= 0);

comment on column public.posts.audio_listens_count is
  'Unique authenticated listeners who started playback on a voice post (excludes the author).';

drop trigger if exists zz_pin_counters on public.posts;
create trigger zz_pin_counters before insert or update on public.posts
  for each row execute function public.pin_engagement_counters(
    'likes_count', 'comments_count', 'reposts_count', 'views_count', 'audio_listens_count'
  );

create table if not exists public.post_audio_listens (
  post_id uuid not null references public.posts(id) on delete cascade,
  listener_id uuid not null references public.profiles(id) on delete cascade,
  listened_at timestamptz not null default now(),
  primary key (post_id, listener_id)
);

create index if not exists idx_post_audio_listens_listened
  on public.post_audio_listens (listened_at desc);

alter table public.post_audio_listens enable row level security;
revoke all on public.post_audio_listens from public, anon, authenticated;

create or replace function public.record_post_audio_listen(p_post_id uuid)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_listener uuid := auth.uid();
  v_owner uuid;
  v_audio text;
  v_inserted uuid;
  v_count integer := 0;
begin
  if v_listener is null or p_post_id is null then
    return 0;
  end if;

  select po.author_id, po.audio_url, po.audio_listens_count
    into v_owner, v_audio, v_count
    from public.posts po
   where po.id = p_post_id;

  if v_owner is null or v_audio is null or v_audio = '' then
    return coalesce(v_count, 0);
  end if;
  -- Author hearing their own note is not social proof.
  if v_owner is not distinct from v_listener then
    return coalesce(v_count, 0);
  end if;

  insert into public.post_audio_listens (post_id, listener_id)
  values (p_post_id, v_listener)
  on conflict (post_id, listener_id) do nothing
  returning post_id into v_inserted;

  if v_inserted is not null then
    update public.posts
       set audio_listens_count = audio_listens_count + 1
     where id = p_post_id
    returning audio_listens_count into v_count;
  end if;

  return coalesce(v_count, 0);
end;
$$;

revoke all on function public.record_post_audio_listen(uuid) from public, anon;
grant execute on function public.record_post_audio_listen(uuid) to authenticated;

comment on function public.record_post_audio_listen(uuid) is
  'Records one unique listen for a voice post; returns the updated audio_listens_count.';

-- Feed hydrate: include audio_listens_count beside the other counters.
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
           p.likes_count, p.comments_count, p.reposts_count, p.audio_listens_count,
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
  'Feed cards by id (approved posts without an external video link), including audio_url and audio_listens_count. Up to 50 ids.';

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
             p.likes_count, p.comments_count, p.reposts_count, p.audio_listens_count,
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

-- Profile shared cache: include audio_listens_count on every post/repost card.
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
           audio_listens_count,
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
    from (
      select * from post_rows
       where author_id = p_profile_id and status = 'approved'
       order by created_at desc, id desc
       limit 30
    ) p
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
    left join public.blog_posts ra on ra.id = p.referenced_article_id and ra.is_published = true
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
