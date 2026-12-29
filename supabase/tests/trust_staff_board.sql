-- Staff board lists a frozen topic (20261222250000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000b201'),
  ('00000000-0000-4000-8000-00000000b2ad');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000b201', 'Member', 'user'),
  ('00000000-0000-4000-8000-00000000b2ad', 'Admin', 'admin');
insert into public.user_roles (user_id, role)
values ('00000000-0000-4000-8000-00000000b2ad', 'admin');
update public.trust_levels set level = 1
 where user_id = '00000000-0000-4000-8000-00000000b201';
insert into public.group_topics (id, group_id, created_by, name, frozen_at)
values (
  '00000000-0000-4000-8000-00000000b2c1',
  '00000000-0000-4000-8000-00000000b2d1',
  '00000000-0000-4000-8000-00000000b201',
  'Frozen topic',
  now()
);
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000b201', 'dm', now() + interval '2 days', 'link');
insert into public.posts (id, author_id, status)
values ('00000000-0000-4000-8000-00000000b2a1', '00000000-0000-4000-8000-00000000b201', 'approved');
insert into public.moderation_queue (content_type, content_id, reason, status)
values ('post', '00000000-0000-4000-8000-00000000b2a1', 'golpe', 'pending');

do $$
declare
  v jsonb;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000b201', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000b201', 'role', 'authenticated')::text, true);
  begin
    perform public.trust_staff_board();
    raise exception 'member must not read the staff board';
  exception
    when sqlstate 'PGRST' then null;
    when insufficient_privilege then null;
  end;

  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000b2ad', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000b2ad', 'role', 'authenticated')::text, true);
  v := public.trust_staff_board();
  if jsonb_array_length(v->'frozen_topics') <> 1 then
    raise exception 'staff board must list the frozen topic, got %', v->'frozen_topics';
  end if;
  v := public.trust_unfreeze_topic('00000000-0000-4000-8000-00000000b2c1');
  if (v->>'ok') is distinct from 'true' then
    raise exception 'staff board unfreeze failed: %', v;
  end if;
  v := public.trust_staff_board();
  if jsonb_array_length(v->'frozen_topics') <> 0 then
    raise exception 'staff board still lists the reopened topic, got %', v->'frozen_topics';
  end if;

  v := public.trust_shadowban_content('post', '00000000-0000-4000-8000-00000000b2a1', 'golpe');
  if (v->>'ok') is distinct from 'true' then
    raise exception 'staff shadowban failed: %', v;
  end if;
  reset role;
  if exists (
    select 1 from public.moderation_queue
     where content_id = '00000000-0000-4000-8000-00000000b2a1'
       and status in ('pending', 'assigned')
  ) then
    raise exception 'shadowban must close the queue row';
  end if;

  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000b201', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000b201', 'role', 'authenticated')::text, true);
  perform public.trust_submit_appeal('The link was a profile address.');

  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000b2ad', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000b2ad', 'role', 'authenticated')::text, true);
  v := public.trust_decide_appeal('00000000-0000-4000-8000-00000000b201', true, 'revisto');
  if (v->>'status') is distinct from 'accepted' then
    raise exception 'appeal was not accepted: %', v;
  end if;
  reset role;
  if exists (
    select 1 from public.restrictions
     where user_id = '00000000-0000-4000-8000-00000000b201'
       and until > now()
  ) then
    raise exception 'accepted appeal must lift the feature restriction';
  end if;
end $$;

do $$ begin raise notice 'PASSED trust_staff_board'; end $$;
rollback;
