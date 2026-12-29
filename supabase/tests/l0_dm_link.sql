-- L0 direct messages cannot carry a link (20261229210000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f601'),
  ('00000000-0000-4000-8000-00000000f602'),
  ('00000000-0000-4000-8000-00000000f603');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000f601', 'New', 'user'),
  ('00000000-0000-4000-8000-00000000f602', 'Peer', 'user'),
  ('00000000-0000-4000-8000-00000000f603', 'Verified', 'user');
update public.trust_levels set level = 0 where user_id = '00000000-0000-4000-8000-00000000f601';
update public.trust_levels set level = 1 where user_id in (
  '00000000-0000-4000-8000-00000000f602',
  '00000000-0000-4000-8000-00000000f603'
);

do $$
begin
  begin
    insert into public.direct_messages (id, sender_id, receiver_id, content)
    values (
      '00000000-0000-4000-8000-00000000f6a1',
      '00000000-0000-4000-8000-00000000f601',
      '00000000-0000-4000-8000-00000000f602',
      'see https://example.test/offer'
    );
    raise exception 'L0 sent a link';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.direct_messages (id, sender_id, receiver_id, content)
  values (
    '00000000-0000-4000-8000-00000000f6a2',
    '00000000-0000-4000-8000-00000000f601',
    '00000000-0000-4000-8000-00000000f602',
    'hello without a link'
  );

  insert into public.direct_messages (id, sender_id, receiver_id, content)
  values (
    '00000000-0000-4000-8000-00000000f6a3',
    '00000000-0000-4000-8000-00000000f603',
    '00000000-0000-4000-8000-00000000f602',
    'see https://example.test/ok'
  );
end $$;

do $$ begin raise notice 'PASSED l0_dm_link'; end $$;
rollback;
