-- Dating waits for a dating restriction to lift (20261229360000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000b001'),
  ('00000000-0000-4000-8000-00000000b002'),
  ('00000000-0000-4000-8000-00000000b003');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000b001', 'Open', 'user'),
  ('00000000-0000-4000-8000-00000000b002', 'Held', 'user'),
  ('00000000-0000-4000-8000-00000000b003', 'Peer', 'user');
update public.trust_levels set level = 1 where user_id in (
  '00000000-0000-4000-8000-00000000b001',
  '00000000-0000-4000-8000-00000000b002',
  '00000000-0000-4000-8000-00000000b003'
);
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000b002', 'dating', now() + interval '1 day', 'review');

do $$
begin
  begin
    insert into public.dating_likes (liker_id, liked_id)
    values ('00000000-0000-4000-8000-00000000b002', '00000000-0000-4000-8000-00000000b003');
    raise exception 'a restricted account sent a dating like';
  exception when sqlstate 'PGRST' then
    null;
  end;

  begin
    insert into public.dating_profiles (user_id, participating)
    values ('00000000-0000-4000-8000-00000000b002', true);
    raise exception 'a restricted account joined dating';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.dating_likes (liker_id, liked_id)
  values ('00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000b003');
  insert into public.dating_profiles (user_id, participating)
  values ('00000000-0000-4000-8000-00000000b001', true);
end $$;

do $$ begin raise notice 'PASSED dating_standing_gate'; end $$;
rollback;
