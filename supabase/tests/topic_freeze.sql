-- Three distinct message reports freeze a topic; staff can reopen it (20261222170000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f101'),
  ('00000000-0000-4000-8000-00000000f102'),
  ('00000000-0000-4000-8000-00000000f103'),
  ('00000000-0000-4000-8000-00000000f1ad');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000f101', 'One', 'user'),
  ('00000000-0000-4000-8000-00000000f102', 'Two', 'user'),
  ('00000000-0000-4000-8000-00000000f103', 'Three', 'user'),
  ('00000000-0000-4000-8000-00000000f1ad', 'Admin', 'admin');
insert into public.user_roles (user_id, role)
values ('00000000-0000-4000-8000-00000000f1ad', 'admin');

-- Topic creation is closed to a new account. This suite is about the freeze.
update public.trust_levels set level = 1
 where user_id = '00000000-0000-4000-8000-00000000f101';
insert into public.group_topics (id, created_by, name)
values
  ('00000000-0000-4000-8000-00000000f1c1', '00000000-0000-4000-8000-00000000f101', 'Topic'),
  ('00000000-0000-4000-8000-00000000f1c2', '00000000-0000-4000-8000-00000000f101', 'Repeat reports');
insert into public.messages (id, topic_id)
values
  ('00000000-0000-4000-8000-00000000f1d1', '00000000-0000-4000-8000-00000000f1c1'),
  ('00000000-0000-4000-8000-00000000f1d2', '00000000-0000-4000-8000-00000000f1c2');

insert into public.reports (message_id, reporter_id) values
  ('00000000-0000-4000-8000-00000000f1d2', '00000000-0000-4000-8000-00000000f102'),
  ('00000000-0000-4000-8000-00000000f1d2', '00000000-0000-4000-8000-00000000f102'),
  ('00000000-0000-4000-8000-00000000f1d2', '00000000-0000-4000-8000-00000000f102');

do $$
begin
  if public.topic_is_frozen('00000000-0000-4000-8000-00000000f1c2') then
    raise exception 'repeat reports from one member must not freeze the topic';
  end if;
end $$;

insert into public.reports (message_id, reporter_id) values
  ('00000000-0000-4000-8000-00000000f1d1', '00000000-0000-4000-8000-00000000f101'),
  ('00000000-0000-4000-8000-00000000f1d1', '00000000-0000-4000-8000-00000000f102');

do $$
begin
  if public.topic_is_frozen('00000000-0000-4000-8000-00000000f1c1') then
    raise exception 'two reports must not freeze the topic';
  end if;
end $$;

insert into public.reports (message_id, reporter_id)
values ('00000000-0000-4000-8000-00000000f1d1', '00000000-0000-4000-8000-00000000f103');

do $$
declare
  v jsonb;
begin
  if not public.topic_is_frozen('00000000-0000-4000-8000-00000000f1c1') then
    raise exception 'three distinct reports must freeze the topic';
  end if;

  begin
    insert into public.messages (id, topic_id)
    values ('00000000-0000-4000-8000-00000000f1d3', '00000000-0000-4000-8000-00000000f1c1');
    raise exception 'a frozen topic accepted a new message';
  exception
    when sqlstate 'PGRST' then null;
  end;

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000f101', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000f101', 'role', 'authenticated')::text, true);
  begin
    perform public.trust_unfreeze_topic('00000000-0000-4000-8000-00000000f1c1');
    raise exception 'member must not reopen a frozen topic';
  exception
    when sqlstate 'PGRST' then null;
    when insufficient_privilege then null;
  end;

  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000f1ad', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000f1ad', 'role', 'authenticated')::text, true);
  v := public.trust_unfreeze_topic('00000000-0000-4000-8000-00000000f1c1');
  if (v->>'ok') is distinct from 'true' then
    raise exception 'staff unfreeze failed: %', v;
  end if;
  if public.topic_is_frozen('00000000-0000-4000-8000-00000000f1c1') then
    raise exception 'topic stayed frozen after staff reopened it';
  end if;
end $$;

do $$ begin raise notice 'PASSED topic_freeze'; end $$;
rollback;
