-- Trust levels + DM caps (20261215190000). Transaction rolled back; greps PASSED.
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000t1'),
  ('00000000-0000-0000-0000-0000000000t2');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-0000000000t1', 'Trust L0', 'user'),
  ('00000000-0000-0000-0000-0000000000t2', 'Trust Peer', 'user');

-- Signup trigger should have created L0 for t1.
do $$
declare v int;
begin
  select level into v from public.trust_levels where user_id = '00000000-0000-0000-0000-0000000000t1';
  if v is distinct from 0 then raise exception 'new profile must start at L0, got %', v; end if;
end $$;

do $$
begin
  if public.trust_dm_day_cap(0) <> 3 then raise exception 'L0 day cap'; end if;
  if public.trust_dm_hourly_cap(1) <> 20 then raise exception 'L1 hour cap'; end if;
end $$;

-- L0 may send 3 DMs in a day; the 4th is refused.
do $$
declare
  i int;
  ok boolean;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000t1', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000t1', 'role', 'authenticated')::text, true);

  for i in 1..3 loop
    insert into public.direct_messages (id, sender_id, receiver_id, content)
    values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000t1', '00000000-0000-0000-0000-0000000000t2', 'msg ' || i);
  end loop;

  begin
    insert into public.direct_messages (id, sender_id, receiver_id, content)
    values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000t1', '00000000-0000-0000-0000-0000000000t2', 'too many');
    raise exception 'L0 fourth DM should have been rate-limited';
  exception
    when sqlstate 'PGRST' then
      null; -- expected
  end;
end $$;

-- Active restriction blocks even under the cap.
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-0000-0000-0000000000t1', 'dm', now() + interval '1 day', 'test lock');

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000t1', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000t1', 'role', 'authenticated')::text, true);
  begin
    insert into public.direct_messages (id, sender_id, receiver_id, content)
    values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000t1', '00000000-0000-0000-0000-0000000000t2', 'restricted');
    raise exception 'restricted DM should fail';
  exception
    when sqlstate 'PGRST' then
      null;
  end;
end $$;

do $$ begin raise notice 'PASSED trust_levels_dm_caps'; end $$;

rollback;
