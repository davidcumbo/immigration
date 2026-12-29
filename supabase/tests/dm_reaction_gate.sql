-- A direct-message reaction waits for messaging standing (20261229330000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000e001'),
  ('00000000-0000-4000-8000-00000000e002'),
  ('00000000-0000-4000-8000-00000000e003');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000e001', 'Open', 'user'),
  ('00000000-0000-4000-8000-00000000e002', 'Held', 'user'),
  ('00000000-0000-4000-8000-00000000e003', 'Peer', 'user');
update public.trust_levels set level = 1 where user_id in (
  '00000000-0000-4000-8000-00000000e001',
  '00000000-0000-4000-8000-00000000e002',
  '00000000-0000-4000-8000-00000000e003'
);
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000e002', 'dm', now() + interval '1 day', 'review');
insert into public.direct_messages (id, sender_id, receiver_id, content)
values (
  '00000000-0000-4000-8000-00000000e0a1',
  '00000000-0000-4000-8000-00000000e003',
  '00000000-0000-4000-8000-00000000e001',
  'ola'
);

do $$
begin
  begin
    insert into public.direct_message_reactions (message_id, user_id, emoji)
    values (
      '00000000-0000-4000-8000-00000000e0a1',
      '00000000-0000-4000-8000-00000000e002',
      '👍'
    );
    raise exception 'a restricted account reacted to a direct message';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.direct_message_reactions (message_id, user_id, emoji)
  values (
    '00000000-0000-4000-8000-00000000e0a1',
    '00000000-0000-4000-8000-00000000e001',
    '👍'
  );
end $$;

do $$ begin raise notice 'PASSED dm_reaction_gate'; end $$;
rollback;
