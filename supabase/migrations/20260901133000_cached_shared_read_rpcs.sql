-- Collapse the three high-fan-out cached Worker reads into one PostgREST round-trip each.
-- SECURITY INVOKER is intentional: every table still applies the caller's authenticated RLS.
-- Explicit status predicates additionally make the payload invariant across owner/admin callers,
-- which is required before a result may enter a global cache key.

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
      select p.id, p.title, p.content, p.image_url, p.youtube_url, p.created_at,
             p.author_id, p.business_id, p.text_align, p.vertical_align,
             p.likes_count, p.comments_count, p.reposts_count,
             jsonb_build_object('name', a.full_name, 'avatar', a.avatar_url, 'role', a.role) as author,
             case when b.id is null then null else jsonb_build_object(
               'id', b.id, 'name', b.business_name, 'avatar', b.logo_url,
               'is_verified', b.is_verified, 'public_id', b.public_id
             ) end as business,
             coalesce((
               select jsonb_agg(jsonb_build_object(
                 'id', s.id, 'position', s.position, 'background_color', s.background_color,
                 'title', s.title, 'content', s.content, 'text_align', s.text_align,
                 'vertical_align', s.vertical_align, 'created_at', s.created_at
               ) order by s.position)
               from public.post_slides s where s.post_id = p.id
             ), '[]'::jsonb) as slides
      from public.posts p
      left join public.profiles a on a.id = p.author_id
      left join public.business_profiles b on b.id = p.business_id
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
$function$;

create or replace function public.get_cached_profile_view(p_profile_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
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
        'stamps', coalesce((select jsonb_agg(jsonb_build_object('author_id', s.author_id)) from public.stamps s where s.post_id = p.id), '[]'::jsonb),
        'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id)) from public.comments c where c.post_id = p.id), '[]'::jsonb),
        'reposts', coalesce((select jsonb_agg(jsonb_build_object('author_id', r.author_id)) from public.reposts r where r.post_id = p.id), '[]'::jsonb),
        'slides', coalesce((select jsonb_agg(to_jsonb(ps) order by ps.position) from public.post_slides ps where ps.post_id = p.id), '[]'::jsonb)
      ) order by p.created_at desc
    ), '[]'::jsonb) as value
    from public.posts p
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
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
        'stamps', coalesce((select jsonb_agg(jsonb_build_object('author_id', s.author_id)) from public.stamps s where s.post_id = p.id), '[]'::jsonb),
        'comments', coalesce((select jsonb_agg(jsonb_build_object('id', c.id)) from public.comments c where c.post_id = p.id), '[]'::jsonb),
        'reposts', coalesce((select jsonb_agg(jsonb_build_object('author_id', rr.author_id)) from public.reposts rr where rr.post_id = p.id), '[]'::jsonb),
        'slides', coalesce((select jsonb_agg(to_jsonb(ps) order by ps.position) from public.post_slides ps where ps.post_id = p.id), '[]'::jsonb)
      )
    ) order by r.created_at desc), '[]'::jsonb) as value
    from public.reposts r
    join public.posts p on p.id = r.post_id and p.status = 'approved'
    left join public.profiles a on a.id = p.author_id
    left join public.business_profiles b on b.id = p.business_id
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
  attendance as (
    select count(*)::integer as events_attended,
           (array_agg(e.title order by ep.checkin_at desc))[1] as last_title,
           (array_agg(e.city order by ep.checkin_at desc))[1] as last_city,
           max(ep.checkin_at) as last_at
    from public.event_participants ep
    left join public.events e on e.id = ep.event_id
    where ep.user_id = p_profile_id and ep.status = 'presente'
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
    'communityStats', jsonb_build_object(
      'eventsAttended', attendance.events_attended,
      'lastEventTitle', attendance.last_title,
      'lastEventCity', attendance.last_city,
      'lastParticipationAt', attendance.last_at
    ),
    'businessProfile', (select value from business)
  )
  from profile_posts, profile_reposts, profile_journeys, attendance;
$function$;

create or replace function public.get_cached_business_suggestions(p_business_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  with subject as (
    select b.categories[1] as category
    from public.business_profiles b
    where b.id = p_business_id and b.status = 'active'
  ),
  ranked_businesses as (
    select b.id, b.business_name, b.logo_url, b.categories, b.is_verified, b.public_id, b.bio,
           case when (select category from subject) is not null
                  and b.categories @> array[(select category from subject)]::text[] then 0 else 1 end as rank
    from public.business_profiles b
    where b.id <> p_business_id and b.status = 'active'
    order by rank, b.created_at desc
    limit 4
  ),
  specialists as (
    select coalesce(jsonb_agg(to_jsonb(b) - 'rank' order by b.rank, b.id), '[]'::jsonb) as value
    from ranked_businesses b
  ),
  communities as (
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) as value
    from (select * from public.community_groups limit 4) g
  ),
  source_businesses as (
    select id from ranked_businesses order by rank, id limit 3
  ),
  suggested_services as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'business_id', s.business_id, 'title', s.title, 'price', s.price,
      'currency', s.currency, 'duration', s.duration, 'description', s.description
    )), '[]'::jsonb) as value
    from public.services s
    where s.business_id in (select id from source_businesses) and s.status = 'active'
  )
  select jsonb_build_object(
    'specialists', specialists.value,
    'communities', communities.value,
    'services', suggested_services.value
  )
  from specialists, communities, suggested_services;
$function$;

revoke all on function public.get_cached_feed_page(integer, timestamptz) from public, anon;
revoke all on function public.get_cached_profile_view(uuid) from public, anon;
revoke all on function public.get_cached_business_suggestions(uuid) from public, anon;
grant execute on function public.get_cached_feed_page(integer, timestamptz) to authenticated;
grant execute on function public.get_cached_profile_view(uuid) to authenticated;
grant execute on function public.get_cached_business_suggestions(uuid) to authenticated;
