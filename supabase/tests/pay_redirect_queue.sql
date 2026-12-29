-- Chat-app payment redirect opens a queue row (20261229200000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f501'),
  ('00000000-0000-4000-8000-00000000f502');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000f501', 'Sender', 'user'),
  ('00000000-0000-4000-8000-00000000f502', 'Peer', 'user');
update public.trust_levels set level = 2
 where user_id in (
   '00000000-0000-4000-8000-00000000f501',
   '00000000-0000-4000-8000-00000000f502'
 );

insert into public.direct_messages (id, sender_id, receiver_id, content)
values (
  '00000000-0000-4000-8000-00000000f5a1',
  '00000000-0000-4000-8000-00000000f501',
  '00000000-0000-4000-8000-00000000f502',
  'Pay me on https://wa.me/244900000000'
);
insert into auth.users (id) values ('00000000-0000-4000-8000-00000000f503');
insert into public.profiles (id, full_name, role)
values ('00000000-0000-4000-8000-00000000f503', 'Other', 'user');
insert into public.direct_messages (id, sender_id, receiver_id, content)
values (
  '00000000-0000-4000-8000-00000000f5a2',
  '00000000-0000-4000-8000-00000000f501',
  '00000000-0000-4000-8000-00000000f503',
  'See you on https://wa.me/244900000000'
);

insert into public.bookings (id, user_id, business_id, status, starts_at, customer_note)
values (
  '00000000-0000-4000-8000-00000000f5b1',
  '00000000-0000-4000-8000-00000000f501',
  '00000000-0000-4000-8000-00000000f502',
  'pending',
  now() + interval '1 day',
  'Please pay by transfer on https://t.me/example'
);

do $$
begin
  if not exists (
    select 1 from public.moderation_queue
     where content_type = 'message'
       and content_id = '00000000-0000-4000-8000-00000000f5a1'
  ) then
    raise exception 'payment redirect in a message was not queued';
  end if;
  if exists (
    select 1 from public.moderation_queue
     where content_id = '00000000-0000-4000-8000-00000000f5a2'
  ) then
    raise exception 'a chat link without a payment word was queued';
  end if;
  if not exists (
    select 1 from public.moderation_queue
     where content_type = 'booking'
       and content_id = '00000000-0000-4000-8000-00000000f5b1'
  ) then
    raise exception 'payment redirect in a booking note was not queued';
  end if;
end $$;

do $$ begin raise notice 'PASSED pay_redirect_queue'; end $$;
rollback;
