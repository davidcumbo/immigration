-- An event waits for a post restriction to lift (20261229390000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000e201'),
  ('00000000-0000-4000-8000-00000000e202');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000e201', 'Open', 'user'),
  ('00000000-0000-4000-8000-00000000e202', 'Held', 'user');
update public.trust_levels set level = 2 where user_id in (
  '00000000-0000-4000-8000-00000000e201',
  '00000000-0000-4000-8000-00000000e202'
);
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000e202', 'post', now() + interval '1 day', 'review');

do $$
begin
  begin
    insert into public.events (id, organizer_id, title)
    values ('00000000-0000-4000-8000-00000000e2a2', '00000000-0000-4000-8000-00000000e202', 'Held meetup');
    raise exception 'a restricted account created an event';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.events (id, organizer_id, title)
  values ('00000000-0000-4000-8000-00000000e2a1', '00000000-0000-4000-8000-00000000e201', 'Open meetup');
end $$;

do $$ begin raise notice 'PASSED event_standing_gate'; end $$;
rollback;
