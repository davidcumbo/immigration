-- Live turismo stories by a group's current members, for the light cover queue (fila).
-- Nothing is copied onto the group when a story is published: the page joins members
-- to their own ready, unexpired stories. One story per member (newest), hard cap —
-- the cover must stay cheap to open.

create index if not exists idx_turismo_posts_author_ready_created
  on public.turismo_posts (user_id, created_at desc, id desc)
  where status = 'ready' and created_at is not null;

create or replace function public.group_stories_page(
  p_group_id uuid,
  p_limit integer default 8
)
returns table (
  id uuid,
  user_id uuid,
  media_url text,
  media_type text,
  created_at timestamptz,
  expires_at timestamptz,
  full_name text,
  avatar_url text
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
#variable_conflict use_column
declare
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 12);
  v_viewer uuid := (select auth.uid());
begin
  if p_group_id is null then
    return;
  end if;
  return query
  select
    s.id,
    s.user_id,
    s.media_url,
    s.media_type,
    s.created_at,
    s.expires_at,
    s.full_name,
    s.avatar_url
  from (
    select distinct on (tp.user_id)
      tp.id,
      tp.user_id,
      tp.media_url,
      tp.media_type,
      tp.created_at,
      tp.expires_at,
      a.full_name,
      a.avatar_url
    from public.group_members gm
    join public.turismo_posts tp
      on tp.user_id = gm.user_id
     and tp.status = 'ready'
     and tp.created_at is not null
     and (tp.expires_at is null or tp.expires_at > now())
    left join public.profiles a on a.id = tp.user_id
    where gm.group_id = p_group_id
      and (
        v_viewer is null
        or v_viewer = tp.user_id
        or not public.users_are_blocked(v_viewer, tp.user_id)
      )
    order by tp.user_id, tp.created_at desc, tp.id desc
  ) s
  order by s.created_at desc, s.id desc
  limit v_limit;
end;
$$;

revoke all on function public.group_stories_page(uuid, integer) from public;
grant execute on function public.group_stories_page(uuid, integer) to anon, authenticated;

comment on function public.group_stories_page(uuid, integer) is
  'Light cover queue: one live ready story per current group member, newest first, hard-capped. Does not copy stories onto the group. Honours blocks when the caller is signed in.';
