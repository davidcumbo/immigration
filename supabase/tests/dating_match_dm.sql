-- Dating match DM (20261222130000). Transaction rolled back; greps PASSED.
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000d001'),
  ('00000000-0000-0000-0000-00000000d002'),
  ('00000000-0000-0000-0000-00000000d003');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000d001', 'Liker', 'user'),
  ('00000000-0000-0000-0000-00000000d002', 'Liked', 'user'),
  ('00000000-0000-0000-0000-00000000d003', 'Friend', 'user');

insert into public.dating_profiles (user_id, participating) values
  ('00000000-0000-0000-0000-00000000d001', true),
  ('00000000-0000-0000-0000-00000000d002', true);
-- Dating is closed to a new account. This suite is about the match, so both accounts are L1.
update public.trust_levels set level = 1
 where user_id in (
   '00000000-0000-0000-0000-00000000d001',
   '00000000-0000-0000-0000-00000000d002',
   '00000000-0000-0000-0000-00000000d003'
 );

insert into public.dating_likes (liker_id, liked_id)
values ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002');

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000d001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000d001', 'role', 'authenticated')::text, true);

  if public.dating_dm_open('00000000-0000-0000-0000-00000000d002') then
    raise exception 'one-sided dating like must not open DM';
  end if;
  if not public.dating_dm_open('00000000-0000-0000-0000-00000000d003') then
    raise exception 'a DM with no dating like must stay open';
  end if;
  insert into public.direct_messages (id, sender_id, receiver_id, content)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d003', 'ola');

  begin
    insert into public.direct_messages (id, sender_id, receiver_id, content)
    values (gen_random_uuid(), '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002', 'sem match');
    raise exception 'DM without mutual match should fail';
  exception
    when sqlstate 'PGRST' then
      null;
  end;
end $$;

-- The previous block left the session as the liker, who is still a new account.
reset role;
insert into public.dating_likes (liker_id, liked_id)
values ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000d001');

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000d001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000d001', 'role', 'authenticated')::text, true);

  if not public.dating_dm_open('00000000-0000-0000-0000-00000000d002') then
    raise exception 'mutual match must open DM';
  end if;

  insert into public.direct_messages (id, sender_id, receiver_id, content)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002', 'com match');
end $$;

do $$ begin raise notice 'PASSED dating_match_dm'; end $$;

rollback;
