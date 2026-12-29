-- A group message waits for comment standing (20261229350000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000a001'),
  ('00000000-0000-4000-8000-00000000a002');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000a001', 'Open', 'user'),
  ('00000000-0000-4000-8000-00000000a002', 'Held', 'user');
update public.trust_levels set level = 1 where user_id in (
  '00000000-0000-4000-8000-00000000a001',
  '00000000-0000-4000-8000-00000000a002'
);
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000a002', 'comment', now() + interval '1 day', 'review');

do $$
begin
  begin
    insert into public.messages (id, sender_id)
    values ('00000000-0000-4000-8000-00000000a0a2', '00000000-0000-4000-8000-00000000a002');
    raise exception 'a restricted account wrote a group message';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.messages (id, sender_id)
  values ('00000000-0000-4000-8000-00000000a0a1', '00000000-0000-4000-8000-00000000a001');
end $$;

do $$ begin raise notice 'PASSED group_message_standing_gate'; end $$;
rollback;
