-- A group-message reaction waits for comment standing (20261229320000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000d001'),
  ('00000000-0000-4000-8000-00000000d002');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000d001', 'Open', 'user'),
  ('00000000-0000-4000-8000-00000000d002', 'Held', 'user');
update public.trust_levels set level = 1 where user_id in (
  '00000000-0000-4000-8000-00000000d001',
  '00000000-0000-4000-8000-00000000d002'
);
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000d002', 'comment', now() + interval '1 day', 'review');
insert into public.messages (id, sender_id)
values ('00000000-0000-4000-8000-00000000d0a1', '00000000-0000-4000-8000-00000000d001');

do $$
begin
  begin
    insert into public.message_reactions (message_id, user_id, emoji)
    values (
      '00000000-0000-4000-8000-00000000d0a1',
      '00000000-0000-4000-8000-00000000d002',
      '👍'
    );
    raise exception 'a restricted account reacted to a group message';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.message_reactions (message_id, user_id, emoji)
  values (
    '00000000-0000-4000-8000-00000000d0a1',
    '00000000-0000-4000-8000-00000000d001',
    '👍'
  );
end $$;

do $$ begin raise notice 'PASSED group_reaction_gate'; end $$;
rollback;
