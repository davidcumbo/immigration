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

insert into public.messages (id, topic_id, sender_id)
values (
  '00000000-0000-4000-8000-00000000d1d3',
  '00000000-0000-4000-8000-00000000d1c1',
  '00000000-0000-4000-8000-00000000d101'
);

grant select on public.messages, public.group_topics, public.topic_mutes to authenticated;
drop policy if exists messages_select_topic_mute_test on public.messages;
create policy messages_select_topic_mute_test on public.messages
  for select to authenticated using (true);
drop policy if exists group_topics_select_topic_mute_test on public.group_topics;
create policy group_topics_select_topic_mute_test on public.group_topics
  for select to authenticated using (true);

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d102', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000d102', 'role', 'authenticated')::text, true);
  if not exists (
    select 1 from public.messages
     where id = '00000000-0000-4000-8000-00000000d1d3'
  ) then
    raise exception 'a muted member could not read the topic';
  end if;
  if not exists (
    select 1 from public.group_topics
     where id = '00000000-0000-4000-8000-00000000d1c1'
  ) then
    raise exception 'a muted member could not see the topic';
  end if;
end $$;

reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d101', true);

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
