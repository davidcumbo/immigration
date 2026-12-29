-- Frozen topic costs the owner the right to create topics (20261229180000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f301'),
  ('00000000-0000-4000-8000-00000000f302'),
  ('00000000-0000-4000-8000-00000000f303'),
  ('00000000-0000-4000-8000-00000000f304');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000f301', 'Owner', 'user'),
  ('00000000-0000-4000-8000-00000000f302', 'One', 'user'),
  ('00000000-0000-4000-8000-00000000f303', 'Two', 'user'),
  ('00000000-0000-4000-8000-00000000f304', 'Three', 'user');
update public.trust_levels set level = 1
 where user_id = '00000000-0000-4000-8000-00000000f301';

insert into public.group_topics (id, created_by, name)
values ('00000000-0000-4000-8000-00000000f3c1', '00000000-0000-4000-8000-00000000f301', 'Owned');
insert into public.messages (id, topic_id)
values ('00000000-0000-4000-8000-00000000f3d1', '00000000-0000-4000-8000-00000000f3c1');

insert into public.reports (message_id, reporter_id) values
  ('00000000-0000-4000-8000-00000000f3d1', '00000000-0000-4000-8000-00000000f302'),
  ('00000000-0000-4000-8000-00000000f3d1', '00000000-0000-4000-8000-00000000f303'),
  ('00000000-0000-4000-8000-00000000f3d1', '00000000-0000-4000-8000-00000000f304');

do $$
begin
  if not public.topic_is_frozen('00000000-0000-4000-8000-00000000f3c1') then
    raise exception 'topic was not frozen';
  end if;
  if not public.trust_feature_restricted('topic', '00000000-0000-4000-8000-00000000f301') then
    raise exception 'owner kept the right to create topics';
  end if;
  begin
    insert into public.group_topics (id, created_by, name)
    values ('00000000-0000-4000-8000-00000000f3c2', '00000000-0000-4000-8000-00000000f301', 'Again');
    raise exception 'restricted owner created another topic';
  exception when sqlstate 'PGRST' then
    null;
  end;
end $$;

do $$ begin raise notice 'PASSED topic_owner_score'; end $$;
rollback;
