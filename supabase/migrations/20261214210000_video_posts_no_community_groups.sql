-- External (YouTube) video posts must not attach community groups.
-- Owner 2026-12-14: remove group picker from /compose video; enforce in the database.

-- Drop any leftover links on existing video posts.
delete from public.post_community_groups pcg
using public.posts p
where pcg.post_id = p.id
  and nullif(btrim(p.youtube_url), '') is not null;

create or replace function public.reject_video_post_community_groups()
returns trigger
language plpgsql
as $$
declare
  has_video boolean;
begin
  select nullif(btrim(p.youtube_url), '') is not null
    into has_video
  from public.posts p
  where p.id = new.post_id;

  if coalesce(has_video, false) then
    raise exception 'video posts cannot attach community groups'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_reject_video_post_community_groups on public.post_community_groups;
create trigger trg_reject_video_post_community_groups
  before insert or update of post_id
  on public.post_community_groups
  for each row
  execute function public.reject_video_post_community_groups();

comment on function public.reject_video_post_community_groups() is
  'Blocks post_community_groups rows for posts that carry a youtube_url (external video).';
