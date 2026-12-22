-- Comment AI enforce (20261222120000). Transaction rolled back; greps PASSED.
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000c001'),
  ('00000000-0000-0000-0000-00000000c002');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-00000000c001', 'Comment Author', 'user'),
  ('00000000-0000-0000-0000-00000000c002', 'Comment Viewer', 'user');

insert into public.posts (id, author_id, content, status)
values (
  '00000000-0000-0000-0000-00000000c0a1',
  '00000000-0000-0000-0000-00000000c001',
  'post for comment hide',
  'approved'
);
-- If the moderation guard forces pending, approve as postgres so the comment can attach.
update public.posts set status = 'approved' where id = '00000000-0000-0000-0000-00000000c0a1';

insert into public.comments (id, post_id, author_id, content)
values (
  '00000000-0000-0000-0000-00000000c0b1',
  '00000000-0000-0000-0000-00000000c0a1',
  '00000000-0000-0000-0000-00000000c001',
  'visible until flagged'
);

do $$
declare
  v jsonb;
  v_hidden timestamptz;
  v_queue integer;
  v_seen integer;
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000c002', 'role', 'authenticated')::text, true);
  begin
    perform public.moderation_ai_enforce('comment', '00000000-0000-0000-0000-00000000c0b1', 'flagged', 'ai_flagged');
    raise exception 'member must not execute moderation_ai_enforce';
  exception
    when insufficient_privilege then null;
    when sqlstate 'PGRST' then null;
  end;

  reset role;
  set local role service_role;
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);

  v := public.moderation_ai_enforce('comment', '00000000-0000-0000-0000-00000000c0b1', 'review_required', 'ai_review_required');
  select hidden_at into v_hidden from public.comments where id = '00000000-0000-0000-0000-00000000c0b1';
  if v_hidden is not null then
    raise exception 'review_required must not hide';
  end if;

  v := public.moderation_ai_enforce('comment', '00000000-0000-0000-0000-00000000c0b1', 'flagged', 'ai_flagged:golpe');
  if (select reach from public.comments where id = '00000000-0000-0000-0000-00000000c0b1') <> 0.1 then
    raise exception 'flagged must lower reach';
  end if;

  -- Second call must not open a second pending queue row.
  perform public.moderation_ai_enforce('comment', '00000000-0000-0000-0000-00000000c0b1', 'flagged', 'ai_flagged:golpe');
  select count(*) into v_queue
    from public.moderation_queue
   where content_id = '00000000-0000-0000-0000-00000000c0b1'
     and status = 'pending';
  if v_queue <> 1 then
    raise exception 'queue must stay idempotent, got %', v_queue;
  end if;

  reset role;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c002', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000c002', 'role', 'authenticated')::text, true);
  select count(*) into v_seen from public.comments where id = '00000000-0000-0000-0000-00000000c0b1';
  if v_seen <> 0 then
    raise exception 'viewer must not see a shadowbanned comment';
  end if;

  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000c001', 'role', 'authenticated')::text, true);
  select count(*) into v_seen from public.comments where id = '00000000-0000-0000-0000-00000000c0b1';
  if v_seen <> 1 then
    raise exception 'author must still see their shadowbanned comment';
  end if;
end $$;

do $$ begin raise notice 'PASSED comment_ai_enforce'; end $$;

rollback;
