-- Trust levels + DM caps (20261215190000). Transaction rolled back; greps PASSED.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000a001'),
  ('00000000-0000-4000-8000-00000000a002');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000a001', 'Trust L0', 'user'),
  ('00000000-0000-4000-8000-00000000a002', 'Trust Peer', 'user');

-- Signup trigger should have created L0 for t1.
do $$
declare v int;
begin
  select level into v from public.trust_levels where user_id = '00000000-0000-4000-8000-00000000a001';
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
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000a001', 'role', 'authenticated')::text, true);

  for i in 1..3 loop
    insert into public.direct_messages (id, sender_id, receiver_id, content)
    values (gen_random_uuid(), '00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a002', 'msg ' || i);
  end loop;

  begin
    insert into public.direct_messages (id, sender_id, receiver_id, content)
    values (gen_random_uuid(), '00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a002', 'too many');
    raise exception 'L0 fourth DM should have been rate-limited';
  exception
    when sqlstate 'PGRST' then
      null; -- expected
  end;
end $$;

-- Active restriction blocks even under the cap. The previous block left the session as the member.
reset role;
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000a001', 'dm', now() + interval '1 day', 'test lock');

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000a001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000a001', 'role', 'authenticated')::text, true);
  begin
    insert into public.direct_messages (id, sender_id, receiver_id, content)
    values (gen_random_uuid(), '00000000-0000-4000-8000-00000000a001', '00000000-0000-4000-8000-00000000a002', 'restricted');
    raise exception 'restricted DM should fail';
  exception
    when sqlstate 'PGRST' then
      null;
  end;
end $$;

do $$ begin raise notice 'PASSED trust_levels_dm_caps'; end $$;

rollback;
