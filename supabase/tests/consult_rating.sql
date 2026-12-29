-- Consultation rating gate and low-average queue (20261229190000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f401'),
  ('00000000-0000-4000-8000-00000000f402'),
  ('00000000-0000-4000-8000-00000000f411'),
  ('00000000-0000-4000-8000-00000000f412'),
  ('00000000-0000-4000-8000-00000000f413'),
  ('00000000-0000-4000-8000-00000000f414'),
  ('00000000-0000-4000-8000-00000000f415');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000f401', 'Specialist', 'user'),
  ('00000000-0000-4000-8000-00000000f402', 'Customer', 'user'),
  ('00000000-0000-4000-8000-00000000f411', 'C1', 'user'),
  ('00000000-0000-4000-8000-00000000f412', 'C2', 'user'),
  ('00000000-0000-4000-8000-00000000f413', 'C3', 'user'),
  ('00000000-0000-4000-8000-00000000f414', 'C4', 'user'),
  ('00000000-0000-4000-8000-00000000f415', 'C5', 'user');
insert into public.business_profiles (id, owner_id, business_name, status)
values ('00000000-0000-4000-8000-00000000f4b1', '00000000-0000-4000-8000-00000000f401', 'Desk', 'active');

insert into public.bookings (id, user_id, business_id, status, starts_at)
values (
  '00000000-0000-4000-8000-00000000f4a1',
  '00000000-0000-4000-8000-00000000f402',
  '00000000-0000-4000-8000-00000000f4b1',
  'completed',
  now() - interval '2 days'
);

do $$
begin
  begin
    insert into public.bookings (user_id, business_id, status, starts_at)
    values (
      '00000000-0000-4000-8000-00000000f402',
      '00000000-0000-4000-8000-00000000f4b1',
      'pending',
      now() + interval '2 days'
    );
    raise exception 'unrated consultation did not block the next booking';
  exception when sqlstate 'PGRST' then
    null;
  end;
end $$;

insert into public.reviews (business_id, user_id, rating, comment, created_at)
values (
  '00000000-0000-4000-8000-00000000f4b1',
  '00000000-0000-4000-8000-00000000f402',
  5,
  'The session was clear and useful.',
  now() - interval '1 day'
);

insert into public.bookings (user_id, business_id, status, starts_at)
values (
  '00000000-0000-4000-8000-00000000f402',
  '00000000-0000-4000-8000-00000000f4b1',
  'pending',
  now() + interval '2 days'
);

insert into public.reviews (business_id, user_id, rating, comment, created_at) values
  ('00000000-0000-4000-8000-00000000f4b1', '00000000-0000-4000-8000-00000000f411', 2, 'The session missed the point.', now() - interval '4 hours'),
  ('00000000-0000-4000-8000-00000000f4b1', '00000000-0000-4000-8000-00000000f412', 2, 'The session missed the point.', now() - interval '3 hours'),
  ('00000000-0000-4000-8000-00000000f4b1', '00000000-0000-4000-8000-00000000f413', 1, 'The session missed the point.', now() - interval '2 hours'),
  ('00000000-0000-4000-8000-00000000f4b1', '00000000-0000-4000-8000-00000000f414', 2, 'The session missed the point.', now() - interval '1 hours'),
  ('00000000-0000-4000-8000-00000000f4b1', '00000000-0000-4000-8000-00000000f415', 2, 'The session missed the point.', now());

do $$
begin
  if not exists (
    select 1 from public.moderation_queue
     where content_type = 'review'
       and content_id = '00000000-0000-4000-8000-00000000f4b1'
       and status = 'pending'
  ) then
    raise exception 'low consultation average was not queued';
  end if;
end $$;

do $$ begin raise notice 'PASSED consult_rating'; end $$;
rollback;
