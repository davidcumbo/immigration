-- A publicity screen waits for publish standing (20261229310000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000c001'),
  ('00000000-0000-4000-8000-00000000c002'),
  ('00000000-0000-4000-8000-00000000c003');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000c001', 'New', 'user'),
  ('00000000-0000-4000-8000-00000000c002', 'Verified', 'user'),
  ('00000000-0000-4000-8000-00000000c003', 'Held', 'user');
update public.trust_levels set level = 0 where user_id = '00000000-0000-4000-8000-00000000c001';
update public.trust_levels set level = 1 where user_id in (
  '00000000-0000-4000-8000-00000000c002',
  '00000000-0000-4000-8000-00000000c003'
);
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000c003', 'post', now() + interval '1 day', 'review');

do $$
begin
  begin
    insert into public.publicity_screens (id, user_id, media_url, type)
    values ('00000000-0000-4000-8000-00000000c0a1', '00000000-0000-4000-8000-00000000c001', 'https://example.invalid/p.jpg', 'image');
    raise exception 'L0 published a publicity screen';
  exception when sqlstate 'PGRST' then
    null;
  end;

  begin
    insert into public.publicity_screens (id, user_id, media_url, type)
    values ('00000000-0000-4000-8000-00000000c0a3', '00000000-0000-4000-8000-00000000c003', 'https://example.invalid/p.jpg', 'image');
    raise exception 'a restricted account published a publicity screen';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.publicity_screens (id, user_id, media_url, type)
  values ('00000000-0000-4000-8000-00000000c0a2', '00000000-0000-4000-8000-00000000c002', 'https://example.invalid/p.jpg', 'image');
end $$;

do $$ begin raise notice 'PASSED publicity_screen_gate'; end $$;
rollback;
