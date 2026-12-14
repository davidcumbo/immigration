-- External video posts cannot attach community groups
-- (migration 20261214210000_video_posts_no_community_groups.sql).
begin;

do $$
declare
  v_author uuid;
  v_group uuid;
  v_video uuid;
  v_text uuid;
begin
  select id into v_author from public.profiles limit 1;
  if v_author is null then
    raise exception 'need a profile row for the video-groups guard test';
  end if;

  select id into v_group from public.community_groups limit 1;
  if v_group is null then
    insert into public.community_groups (name, country_code, flag)
    values ('Video Groups Guard Test', 'ao', '')
    returning id into v_group;
  end if;

  insert into public.posts (author_id, title, content, youtube_url, status)
  values (v_author, 'Video', 'clip', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'approved')
  returning id into v_video;

  insert into public.posts (author_id, title, content, status)
  values (v_author, 'Text', 'hello', 'approved')
  returning id into v_text;

  begin
    insert into public.post_community_groups (post_id, group_id)
    values (v_video, v_group);
    raise exception 'expected video post community-group insert to fail';
  exception
    when check_violation then
      null; -- errcode 23514
    when others then
      if sqlstate <> '23514' then
        raise;
      end if;
  end;

  insert into public.post_community_groups (post_id, group_id)
  values (v_text, v_group);

  if not exists (
    select 1 from public.post_community_groups
    where post_id = v_text and group_id = v_group
  ) then
    raise exception 'non-video post should still attach to a community group';
  end if;
end $$;

rollback;

do $$ begin raise notice 'PASSED video_posts_no_community_groups'; end $$;
