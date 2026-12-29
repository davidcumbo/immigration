-- The topic owner may mute a member in that topic (20261229250000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000d101'),
  ('00000000-0000-4000-8000-00000000d102'),
  ('00000000-0000-4000-8000-00000000d103');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000d101', 'Owner', 'user'),
  ('00000000-0000-4000-8000-00000000d102', 'Member', 'user'),
  ('00000000-0000-4000-8000-00000000d103', 'Other', 'user');
update public.trust_levels set level = 1
 where user_id = '00000000-0000-4000-8000-00000000d101';
insert into public.group_topics (id, created_by, name)
values ('00000000-0000-4000-8000-00000000d1c1', '00000000-0000-4000-8000-00000000d101', 'Jobs');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d102', true);
do $$
begin
  begin
    perform public.topic_set_mute(
      '00000000-0000-4000-8000-00000000d1c1',
      '00000000-0000-4000-8000-00000000d103',
      true
    );
    raise exception 'a member muted someone in a topic they do not own';
  exception when sqlstate 'PGRST' then
    null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d101', true);
select public.topic_set_mute(
  '00000000-0000-4000-8000-00000000d1c1',
  '00000000-0000-4000-8000-00000000d102',
  true
);

do $$
begin
  if not public.topic_member_muted(
    '00000000-0000-4000-8000-00000000d1c1',
    '00000000-0000-4000-8000-00000000d102'
  ) then
    raise exception 'the topic owner did not mute the member';
  end if;
  begin
    insert into public.messages (id, topic_id, sender_id)
    values (
      '00000000-0000-4000-8000-00000000d1d1',
      '00000000-0000-4000-8000-00000000d1c1',
      '00000000-0000-4000-8000-00000000d102'
    );
    raise exception 'a muted member posted in the topic';
  exception when sqlstate 'PGRST' then
    null;
  end;
end $$;

select public.topic_set_mute(
  '00000000-0000-4000-8000-00000000d1c1',
  '00000000-0000-4000-8000-00000000d102',
  false
);
insert into public.messages (id, topic_id, sender_id)
values (
  '00000000-0000-4000-8000-00000000d1d2',
  '00000000-0000-4000-8000-00000000d1c1',
  '00000000-0000-4000-8000-00000000d102'
);

do $$ begin raise notice 'PASSED topic_mute'; end $$;
rollback;
