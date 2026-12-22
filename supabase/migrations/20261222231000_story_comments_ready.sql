-- Published stories are status ready. The shared comment thread must keep reading them.
-- Shadowbanned comments stay out of this shared payload; the Worker adds the author's own.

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
