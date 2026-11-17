-- Home can walk past the ranked head (the newest few hundred posts) without loading the
-- table into the Worker. feed_posts_since fills posts that arrived after the shared pool
-- was cached. feed_home_archive returns the next page of approved posts older than a
-- keyset, skipping at most 500 ids the viewer was just shown. Neither reads a table as
-- the edge role: both run as the signed-in caller.

create or replace function public.feed_posts_since(p_after timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_after is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', x.id,
        'author_id', x.author_id,
        'business_id', x.business_id,
        'created_at', x.created_at,
        'likes_count', coalesce(x.likes_count, 0),
        'comments_count', coalesce(x.comments_count, 0),
        'reposts_count', coalesce(x.reposts_count, 0),
        'topics', coalesce(to_jsonb(t.topics), '[]'::jsonb),
        'country_id', t.country_id
      ) order by x.created_at desc)
    from (
      select po.id, po.author_id, po.business_id, po.created_at,
             po.likes_count, po.comments_count, po.reposts_count
        from public.posts po
       where po.status = 'approved'
         and po.youtube_url is null
         and po.created_at > p_after
       order by po.created_at desc
       limit 50
    ) x
    left join public.path_content_tags t on t.kind = 'post' and t.target_id = x.id
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.feed_posts_since(timestamptz) from public, anon;
grant execute on function public.feed_posts_since(timestamptz) to authenticated;

comment on function public.feed_posts_since(timestamptz) is
  'Approved posts newer than p_after (at most 50), in the feed_pool_posts shape. The Home Worker merges them in front of the cached pool so a post does not wait for the pool refresh. Caller must be signed in.';

create or replace function public.feed_home_archive(
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_exclude uuid[] default '{}',
  p_limit integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 20));
  v_exclude uuid[];
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  v_exclude := (coalesce(p_exclude, '{}'::uuid[]))[1:500];
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'created_at', q.created_at)
                     order by q.created_at desc, q.id desc)
    from (
      select po.id, po.created_at
        from public.posts po
       where po.status = 'approved'
         and po.youtube_url is null
         and (
           p_before is null
           or po.created_at < p_before
           or (po.created_at = p_before and (p_before_id is null or po.id < p_before_id))
         )
         and not (po.id = any (v_exclude))
       order by po.created_at desc, po.id desc
       limit v_limit
    ) q
  ), '[]'::jsonb);
end;
$function$;

revoke all on function public.feed_home_archive(timestamptz, uuid, uuid[], integer) from public, anon;
grant execute on function public.feed_home_archive(timestamptz, uuid, uuid[], integer) to authenticated;

comment on function public.feed_home_archive(timestamptz, uuid, uuid[], integer) is
  'Next page of approved posts for the Home archive walk: at most 20 rows older than the keyset (p_before, p_before_id), skipping at most 500 ids. A null keyset starts at the newest. Does not load the table. Caller must be signed in.';
