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

do $$ begin raise notice 'PASSED topic_kick'; end $$;
rollback;
