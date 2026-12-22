-- Live stories are status ready. The shared comment thread must keep reading them.
-- A shadowbanned story stays visible to its author and drops out of every shared read.

drop policy if exists turismo_posts_shadowban_select on public.turismo_posts;
create policy turismo_posts_shadowban_select on public.turismo_posts
  as restrictive
  for select
  to authenticated
  using (
    status is distinct from 'shadowbanned'
    or user_id = (select auth.uid())
    or coalesce((select public.is_admin()), false)
    or coalesce((select public.worker_has_permission('reports')), false)
  );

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
    and c.reach >= 1
    and exists (
      select 1
      from public.turismo_posts tp
      where tp.id = p_story_id
        and tp.status in ('ready', 'approved')
        and (tp.expires_at is null or tp.expires_at > now())
    )
  order by c.created_at asc;
$$;

revoke all on function public.get_story_comments(uuid) from public;
grant execute on function public.get_story_comments(uuid) to authenticated;

-- Return type gains status, so the function is replaced rather than patched in place.
drop function if exists public.profile_stories_page(uuid, integer);

create function public.profile_stories_page(
  p_user_id uuid,
  p_limit integer default 12
)
returns table (
  id uuid,
  user_id uuid,
  media_url text,
  media_type text,
  created_at timestamptz,
  expires_at timestamptz,
  description text,
  status text
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 12), 1), 24);
  v_viewer uuid := (select auth.uid());
begin
  if p_user_id is null then
    return;
  end if;
  if v_viewer is not null
     and v_viewer <> p_user_id
     and public.users_are_blocked(v_viewer, p_user_id) then
    return;
  end if;

  return query
  select
    tp.id,
    tp.user_id,
    tp.media_url,
    tp.media_type,
    tp.created_at,
    tp.expires_at,
    tp.description,
    tp.status
  from public.turismo_posts tp
  where tp.user_id = p_user_id
    and (
      tp.status in ('ready', 'approved')
      or (v_viewer = p_user_id and tp.status = 'shadowbanned')
    )
    and tp.created_at is not null
    and (tp.expires_at is null or tp.expires_at > now())
  order by tp.created_at desc, tp.id desc
  limit v_limit;
end;
$$;

revoke all on function public.profile_stories_page(uuid, integer) from public;
grant execute on function public.profile_stories_page(uuid, integer) to anon, authenticated;
