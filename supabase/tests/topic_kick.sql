-- The topic owner may exclude a member from that topic (20261229240000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000e101'),
  ('00000000-0000-4000-8000-00000000e102'),
  ('00000000-0000-4000-8000-00000000e103');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000e101', 'Owner', 'user'),
  ('00000000-0000-4000-8000-00000000e102', 'Member', 'user'),
  ('00000000-0000-4000-8000-00000000e103', 'Other', 'user');
update public.trust_levels set level = 1
 where user_id = '00000000-0000-4000-8000-00000000e101';
insert into public.group_topics (id, created_by, name)
values ('00000000-0000-4000-8000-00000000e1c1', '00000000-0000-4000-8000-00000000e101', 'Visas');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e102', true);
do $$
begin
  begin
    perform public.topic_set_exclusion(
      '00000000-0000-4000-8000-00000000e1c1',
      '00000000-0000-4000-8000-00000000e103',
      true
    );
    raise exception 'a member removed someone from a topic they do not own';
  exception when sqlstate 'PGRST' then
    null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e101', true);
select public.topic_set_exclusion(
  '00000000-0000-4000-8000-00000000e1c1',
  '00000000-0000-4000-8000-00000000e102',
  true
);

do $$
begin
  if not public.topic_member_excluded(
    '00000000-0000-4000-8000-00000000e1c1',
    '00000000-0000-4000-8000-00000000e102'
  ) then
    raise exception 'the topic owner did not exclude the member';
  end if;
  begin
    insert into public.messages (id, topic_id, sender_id)
    values (
      '00000000-0000-4000-8000-00000000e1d1',
      '00000000-0000-4000-8000-00000000e1c1',
      '00000000-0000-4000-8000-00000000e102'
    );
    raise exception 'an excluded member posted in the topic';
  exception when sqlstate 'PGRST' then
    null;
  end;
end $$;

select public.topic_set_exclusion(
  '00000000-0000-4000-8000-00000000e1c1',
  '00000000-0000-4000-8000-00000000e102',
  false
);
insert into public.messages (id, topic_id, sender_id)
values (
  '00000000-0000-4000-8000-00000000e1d2',
  '00000000-0000-4000-8000-00000000e1c1',
  '00000000-0000-4000-8000-00000000e102'
);

select public.topic_set_exclusion(
  '00000000-0000-4000-8000-00000000e1c1',
  '00000000-0000-4000-8000-00000000e102',
  true
);
insert into public.messages (id, topic_id, sender_id)
values (
  '00000000-0000-4000-8000-00000000e1d3',
  '00000000-0000-4000-8000-00000000e1c1',
  '00000000-0000-4000-8000-00000000e101'
);

grant select on public.messages, public.group_topics, public.topic_exclusions to authenticated;
drop policy if exists messages_select_topic_kick_test on public.messages;
create policy messages_select_topic_kick_test on public.messages
  for select to authenticated using (true);
drop policy if exists group_topics_select_topic_kick_test on public.group_topics;
create policy group_topics_select_topic_kick_test on public.group_topics
  for select to authenticated using (true);

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e102', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000e102', 'role', 'authenticated')::text, true);
  if exists (
    select 1 from public.messages
     where topic_id = '00000000-0000-4000-8000-00000000e1c1'
  ) then
    raise exception 'a removed member still read the topic';
  end if;
  if exists (
    select 1 from public.group_topics
     where id = '00000000-0000-4000-8000-00000000e1c1'
  ) then
    raise exception 'a removed member still saw the topic';
  end if;
end $$;

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e103', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000e103', 'role', 'authenticated')::text, true);
  if not exists (
    select 1 from public.messages
     where id = '00000000-0000-4000-8000-00000000e1d3'
  ) then
    raise exception 'another member lost the topic';
  end if;
end $$;

do $$ begin raise notice 'PASSED topic_kick'; end $$;
rollback;
