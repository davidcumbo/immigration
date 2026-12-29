-- The topic owner can close that topic (20261229280000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000c201'),
  ('00000000-0000-4000-8000-00000000c202');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000c201', 'Owner', 'user'),
  ('00000000-0000-4000-8000-00000000c202', 'Member', 'user');
update public.trust_levels set level = 1
 where user_id = '00000000-0000-4000-8000-00000000c201';
insert into public.group_topics (id, created_by, name)
values ('00000000-0000-4000-8000-00000000c2c1', '00000000-0000-4000-8000-00000000c201', 'Jobs');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000c202', true);
do $$
begin
  begin
    perform public.topic_set_closed('00000000-0000-4000-8000-00000000c2c1', true);
    raise exception 'a member closed the topic';
  exception when sqlstate 'PGRST' then
    null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000c201', true);
select public.topic_set_closed('00000000-0000-4000-8000-00000000c2c1', true);

do $$
begin
  if not public.topic_is_closed('00000000-0000-4000-8000-00000000c2c1') then
    raise exception 'the topic stayed open';
  end if;
  begin
    insert into public.messages (id, topic_id, sender_id)
    values ('00000000-0000-4000-8000-00000000c2a1', '00000000-0000-4000-8000-00000000c2c1', '00000000-0000-4000-8000-00000000c202');
    raise exception 'a closed topic accepted a message';
  exception when sqlstate 'PGRST' then
    null;
  end;
end $$;

select public.topic_set_closed('00000000-0000-4000-8000-00000000c2c1', false);

do $$
begin
  if public.topic_is_closed('00000000-0000-4000-8000-00000000c2c1') then
    raise exception 'the topic stayed closed';
  end if;
  insert into public.messages (id, topic_id, sender_id)
  values ('00000000-0000-4000-8000-00000000c2a2', '00000000-0000-4000-8000-00000000c2c1', '00000000-0000-4000-8000-00000000c202');
end $$;

do $$ begin raise notice 'PASSED topic_close'; end $$;
rollback;
