-- Live turismo stories of one member, for the profile sequence above the avatar.
-- Newest first, ready + unexpired, hard-capped. Honours blocks when signed in.
-- Reuses the author index when the group-cover migration already created it.

create index if not exists idx_turismo_posts_author_ready_created
  on public.turismo_posts (user_id, created_at desc, id desc)
  where status = 'ready' and created_at is not null;

create or replace function public.profile_stories_page(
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
  description text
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
    tp.description
  from public.turismo_posts tp
  where tp.user_id = p_user_id
    and tp.status = 'ready'
    and tp.created_at is not null
    and (tp.expires_at is null or tp.expires_at > now())
  order by tp.created_at desc, tp.id desc
  limit v_limit;
end;
$$;

revoke all on function public.profile_stories_page(uuid, integer) from public;
grant execute on function public.profile_stories_page(uuid, integer) to anon, authenticated;

comment on function public.profile_stories_page(uuid, integer) is
  'Profile sequence: live ready turismo stories of one member, newest first, hard-capped. Empty when the viewer and owner are blocked.';
