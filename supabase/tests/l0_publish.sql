-- L0 publish gate (20261229150000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f001'),
  ('00000000-0000-4000-8000-00000000f002');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000f001', 'New', 'user'),
  ('00000000-0000-4000-8000-00000000f002', 'Verified', 'user');
update public.trust_levels set level = 0 where user_id = '00000000-0000-4000-8000-00000000f001';
update public.trust_levels set level = 1 where user_id = '00000000-0000-4000-8000-00000000f002';

do $$
begin
  begin
    insert into public.posts (id, author_id, content, status)
    values ('00000000-0000-4000-8000-00000000f0a1', '00000000-0000-4000-8000-00000000f001', 'no', 'pending');
    raise exception 'L0 published a post';
  exception when sqlstate 'PGRST' then
    null;
  end;

  begin
    insert into public.turismo_posts (id, user_id, status, media_url, media_type, created_at)
    values ('00000000-0000-4000-8000-00000000f0b1', '00000000-0000-4000-8000-00000000f001', 'ready', 'https://example.invalid/s.jpg', 'image', now());
    raise exception 'L0 published a story';
  exception when sqlstate 'PGRST' then
    null;
  end;

  begin
    insert into public.shorts (id, author_user_id, status, moderation_status)
    values ('00000000-0000-4000-8000-00000000f0c1', '00000000-0000-4000-8000-00000000f001', 'published', 'approved');
    raise exception 'L0 published a short';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.posts (id, author_id, content, status)
  values ('00000000-0000-4000-8000-00000000f0a2', '00000000-0000-4000-8000-00000000f002', 'yes', 'pending');
  insert into public.turismo_posts (id, user_id, status, media_url, media_type, created_at)
  values ('00000000-0000-4000-8000-00000000f0b2', '00000000-0000-4000-8000-00000000f002', 'ready', 'https://example.invalid/s.jpg', 'image', now());
  insert into public.shorts (id, author_user_id, status, moderation_status)
  values ('00000000-0000-4000-8000-00000000f0c2', '00000000-0000-4000-8000-00000000f002', 'published', 'approved');
end $$;

do $$ begin raise notice 'PASSED l0_publish'; end $$;
rollback;
