-- Conteúdo shows a comment count on each card. The count already lives on the
-- post row this page reads; the return type gains that column. Postgres cannot
-- replace a function when the row type changes, so the old one is dropped first.

drop function if exists public.group_content_page(uuid, timestamptz, uuid, integer);

create function public.group_content_page(
  p_group_id uuid,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 12
)
returns table (
  id uuid,
  title text,
  content text,
  image_url text,
  youtube_url text,
  created_at timestamptz,
  author_id uuid,
  author_name text,
  author_avatar text,
  comments_count integer
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 12), 1), 24);
begin
  if p_group_id is null then
    return;
  end if;
  return query
  select
    p.id,
    left(p.title, 180),
    left(p.content, 280),
    p.image_url,
    p.youtube_url,
    p.created_at,
    p.author_id,
    a.full_name,
    a.avatar_url,
    p.comments_count
  from public.group_members gm
  join lateral (
    select
      posts.id,
      posts.title,
      posts.content,
      posts.image_url,
      posts.youtube_url,
      posts.created_at,
      posts.author_id,
      posts.comments_count
    from public.posts
    where posts.author_id = gm.user_id
      and posts.status = 'approved'
      and posts.created_at is not null
      and (
        p_before is null
        or posts.created_at < p_before
        or (posts.created_at = p_before and (p_before_id is null or posts.id < p_before_id))
      )
    order by posts.created_at desc, posts.id desc
    limit v_limit
  ) p on true
  left join public.profiles a on a.id = p.author_id
  where gm.group_id = p_group_id
  order by p.created_at desc, p.id desc
  limit v_limit;
end;
$$;

revoke all on function public.group_content_page(uuid, timestamptz, uuid, integer) from public;
grant execute on function public.group_content_page(uuid, timestamptz, uuid, integer) to anon, authenticated;

comment on function public.group_content_page(uuid, timestamptz, uuid, integer) is
  'One page of approved posts by the current members of a group, newest first, with each post''s comment count. Read when Conteúdo is opened. Does not copy posts onto the group.';
