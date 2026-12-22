-- Post and story shadowban (20261222260000, 20261222270000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000e101'),
  ('00000000-0000-4000-8000-00000000e102'),
  ('00000000-0000-4000-8000-00000000e1ad');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000e101', 'Author', 'user'),
  ('00000000-0000-4000-8000-00000000e102', 'Viewer', 'user'),
  ('00000000-0000-4000-8000-00000000e1ad', 'Admin', 'admin');
insert into public.user_roles (user_id, role)
values ('00000000-0000-4000-8000-00000000e1ad', 'admin');

insert into public.posts (id, author_id, content, status)
values ('00000000-0000-4000-8000-00000000e1a1', '00000000-0000-4000-8000-00000000e101', 'post', 'approved');
insert into public.turismo_posts (id, user_id, status, media_url, media_type, created_at)
values ('00000000-0000-4000-8000-00000000e1b1', '00000000-0000-4000-8000-00000000e101', 'ready', 'https://example.invalid/s.jpg', 'image', now());
insert into public.shorts (id, author_user_id, status, moderation_status)
values ('00000000-0000-4000-8000-00000000e1c1', '00000000-0000-4000-8000-00000000e101', 'published', 'approved');

-- The disposable shim has no production select rules. Mirror them so the
-- restrictive story policy and the post author rule can be checked here.
alter table public.posts enable row level security;
drop policy if exists posts_select_public on public.posts;
create policy posts_select_public on public.posts
  for select to public
  using (
    status = 'approved'
    or author_id = (select auth.uid())
    or (select public.is_admin())
  );
alter table public.turismo_posts enable row level security;
drop policy if exists turismo_posts_select_auth on public.turismo_posts;
create policy turismo_posts_select_auth on public.turismo_posts
  for select to authenticated
  using (true);

do $$
declare
  v jsonb;
  v_count integer;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e102', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000e102', 'role', 'authenticated')::text, true);
  begin
    perform public.trust_shadowban_content('post', '00000000-0000-4000-8000-00000000e1a1', 'golpe');
    raise exception 'member must not shadowban';
  exception
    when sqlstate 'PGRST' then null;
    when insufficient_privilege then null;
  end;

  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e1ad', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000e1ad', 'role', 'authenticated')::text, true);
  v := public.trust_shadowban_content('post', '00000000-0000-4000-8000-00000000e1a1', 'golpe');
  if (v->>'ok') is distinct from 'true' then
    raise exception 'staff post shadowban failed: %', v;
  end if;
  v := public.trust_shadowban_content('story', '00000000-0000-4000-8000-00000000e1b1', 'golpe');
  if (v->>'ok') is distinct from 'true' then
    raise exception 'staff story shadowban failed: %', v;
  end if;
  v := public.trust_shadowban_content('short', '00000000-0000-4000-8000-00000000e1c1', 'golpe');
  if (v->>'ok') is distinct from 'true' then
    raise exception 'staff short shadowban failed: %', v;
  end if;

  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e102', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000e102', 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.posts where id = '00000000-0000-4000-8000-00000000e1a1';
  if v_count <> 0 then
    raise exception 'viewer still reads the limited post';
  end if;
  select count(*) into v_count from public.turismo_posts where id = '00000000-0000-4000-8000-00000000e1b1';
  if v_count <> 0 then
    raise exception 'viewer still reads the limited story';
  end if;
  select count(*) into v_count
    from public.profile_stories_page('00000000-0000-4000-8000-00000000e101', 12)
   where status = 'shadowbanned';
  if v_count <> 0 then
    raise exception 'viewer profile still lists the limited story';
  end if;

  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e101', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000e101', 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.posts where id = '00000000-0000-4000-8000-00000000e1a1' and status = 'shadowbanned';
  if v_count <> 1 then
    raise exception 'author cannot read the limited post';
  end if;
  select count(*) into v_count from public.turismo_posts where id = '00000000-0000-4000-8000-00000000e1b1' and status = 'shadowbanned';
  if v_count <> 1 then
    raise exception 'author cannot read the limited story';
  end if;
  select count(*) into v_count
    from public.profile_stories_page('00000000-0000-4000-8000-00000000e101', 12)
   where id = '00000000-0000-4000-8000-00000000e1b1' and status = 'shadowbanned';
  if v_count <> 1 then
    raise exception 'author profile omits the limited story';
  end if;

  reset role;
  if (select moderation_status from public.shorts where id = '00000000-0000-4000-8000-00000000e1c1') is distinct from 'under_review' then
    raise exception 'limited short stayed approved';
  end if;
  if (select status from public.shorts where id = '00000000-0000-4000-8000-00000000e1c1') is distinct from 'moderation_pending' then
    raise exception 'limited short stayed published';
  end if;

  insert into public.restrictions (user_id, feature, until, reason)
  values ('00000000-0000-4000-8000-00000000e101', 'post', now() + interval '1 day', 'suite');
  -- Stay the table owner so a missing insert policy cannot hide the publish trigger.
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e101', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000e101', 'role', 'authenticated')::text, true);
  begin
    insert into public.posts (id, author_id, content, status)
    values ('00000000-0000-4000-8000-00000000e1a2', '00000000-0000-4000-8000-00000000e101', 'blocked', 'approved');
    raise exception 'restricted account published a post';
  exception
    when sqlstate 'PGRST' then null;
  end;
  begin
    insert into public.turismo_posts (id, user_id, status, media_url, media_type, created_at)
    values ('00000000-0000-4000-8000-00000000e1b2', '00000000-0000-4000-8000-00000000e101', 'ready', 'https://example.invalid/s2.jpg', 'image', now());
    raise exception 'restricted account published a story';
  exception
    when sqlstate 'PGRST' then null;
  end;
end $$;

do $$ begin raise notice 'PASSED post_story_shadowban'; end $$;
rollback;
