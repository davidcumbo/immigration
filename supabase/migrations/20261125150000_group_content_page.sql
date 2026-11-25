-- Posts by a group's members, one page, read when someone opens Conteúdo.
-- Nothing is copied onto the group when a post is published: the page joins the
-- members to their own approved posts and stops at the limit. Each member is an
-- index seek (author, newest first), not a scan of the group.

create index if not exists idx_posts_author_approved_created
  on public.posts (author_id, created_at desc, id desc)
  where status = 'approved' and author_id is not null and created_at is not null;

create or replace function public.group_content_page(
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
  author_avatar text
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
    a.avatar_url
  from public.group_members gm
  join lateral (
    select
      posts.id,
      posts.title,
      posts.content,
      posts.image_url,
      posts.youtube_url,
      posts.created_at,
      posts.author_id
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
  'One page of approved posts by the current members of a group, newest first. Read when Conteúdo is opened. Does not copy posts onto the group.';
