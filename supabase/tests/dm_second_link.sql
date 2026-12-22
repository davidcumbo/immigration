-- Second DM link waits for a reply (20261222220000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000d001'),
  ('00000000-0000-0000-0000-00000000d002'),
  ('00000000-0000-0000-0000-00000000d003');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000d001', 'Sender', 'user'),
  ('00000000-0000-0000-0000-00000000d002', 'Peer', 'user'),
  ('00000000-0000-0000-0000-00000000d003', 'Other', 'user');
insert into public.trust_levels (user_id, level, points, strikes)
values
  ('00000000-0000-0000-0000-00000000d001', 2, 0, 0),
  ('00000000-0000-0000-0000-00000000d002', 2, 0, 0),
  ('00000000-0000-0000-0000-00000000d003', 2, 0, 0)
on conflict (user_id) do update set level = 2;

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000d001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000d001', 'role', 'authenticated')::text, true);

  insert into public.direct_messages (id, sender_id, receiver_id, content)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002', 'see https://example.test/one');

  insert into public.direct_messages (id, sender_id, receiver_id, content)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002', 'following up without a link');

  begin
    insert into public.direct_messages (id, sender_id, receiver_id, content)
    values (gen_random_uuid(), '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002', 'again https://example.test/two');
    raise exception 'second link before a reply should fail';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.direct_messages (id, sender_id, receiver_id, content)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d003', 'see https://example.test/other');
end $$;

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000d002', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000d002', 'role', 'authenticated')::text, true);
  insert into public.direct_messages (id, sender_id, receiver_id, content)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-00000000d001', 'got it');
end $$;

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000d001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000d001', 'role', 'authenticated')::text, true);
  insert into public.direct_messages (id, sender_id, receiver_id, content)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002', 'after reply https://example.test/two');
end $$;

do $$ begin raise notice 'PASSED dm_second_link'; end $$;

rollback;
