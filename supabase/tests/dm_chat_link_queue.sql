-- New-account WhatsApp/Telegram DM goes to the queue (20261229170000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f201'),
  ('00000000-0000-4000-8000-00000000f202'),
  ('00000000-0000-4000-8000-00000000f203');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000f201', 'New', 'user'),
  ('00000000-0000-4000-8000-00000000f202', 'Peer', 'user'),
  ('00000000-0000-4000-8000-00000000f203', 'Trusted', 'user');
update public.trust_levels set level = 0 where user_id = '00000000-0000-4000-8000-00000000f201';
update public.trust_levels set level = 1 where user_id = '00000000-0000-4000-8000-00000000f202';
update public.trust_levels set level = 2 where user_id = '00000000-0000-4000-8000-00000000f203';

insert into public.direct_messages (id, sender_id, receiver_id, content)
values (
  '00000000-0000-4000-8000-00000000f2a1',
  '00000000-0000-4000-8000-00000000f201',
  '00000000-0000-4000-8000-00000000f202',
  'write me on https://wa.me/244900000000'
);

insert into public.direct_messages (id, sender_id, receiver_id, content)
values (
  '00000000-0000-4000-8000-00000000f2a2',
  '00000000-0000-4000-8000-00000000f203',
  '00000000-0000-4000-8000-00000000f202',
  'write me on https://t.me/example'
);

insert into public.direct_messages (id, sender_id, receiver_id, content)
values (
  '00000000-0000-4000-8000-00000000f2a3',
  '00000000-0000-4000-8000-00000000f201',
  '00000000-0000-4000-8000-00000000f202',
  'hello without a chat link'
);

do $$
begin
  if not exists (
    select 1 from public.moderation_queue
     where content_type = 'message'
       and content_id = '00000000-0000-4000-8000-00000000f2a1'
       and status = 'pending'
  ) then
    raise exception 'new-account chat link was not queued';
  end if;
  if exists (
    select 1 from public.moderation_queue
     where content_id in (
       '00000000-0000-4000-8000-00000000f2a2',
       '00000000-0000-4000-8000-00000000f2a3'
     )
  ) then
    raise exception 'ordinary message was queued';
  end if;
  if not exists (
    select 1 from public.direct_messages
     where id = '00000000-0000-4000-8000-00000000f2a1'
  ) then
    raise exception 'queued message was not delivered';
  end if;
end $$;

do $$ begin raise notice 'PASSED dm_chat_link_queue'; end $$;
rollback;
