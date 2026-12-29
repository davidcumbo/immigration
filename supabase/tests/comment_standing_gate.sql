-- A comment waits for comment standing (20261229340000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000f001'),
  ('00000000-0000-4000-8000-00000000f002');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000f001', 'Open', 'user'),
  ('00000000-0000-4000-8000-00000000f002', 'Held', 'user');
update public.trust_levels set level = 1 where user_id in (
  '00000000-0000-4000-8000-00000000f001',
  '00000000-0000-4000-8000-00000000f002'
);
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000f002', 'comment', now() + interval '1 day', 'review');
insert into public.posts (id, author_id, content, status)
values (
  '00000000-0000-4000-8000-00000000f0a1',
  '00000000-0000-4000-8000-00000000f001',
  'post for comment standing',
  'approved'
);
update public.posts set status = 'approved' where id = '00000000-0000-4000-8000-00000000f0a1';

do $$
begin
  begin
    insert into public.comments (post_id, author_id, content)
    values (
      '00000000-0000-4000-8000-00000000f0a1',
      '00000000-0000-4000-8000-00000000f002',
      'held comment'
    );
    raise exception 'a restricted account wrote a comment';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.comments (post_id, author_id, content)
  values (
    '00000000-0000-4000-8000-00000000f0a1',
    '00000000-0000-4000-8000-00000000f001',
    'open comment'
  );
end $$;

do $$ begin raise notice 'PASSED comment_standing_gate'; end $$;
rollback;
