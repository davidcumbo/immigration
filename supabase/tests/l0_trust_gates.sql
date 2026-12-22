-- L0 gates (20261222180000). Rolled back.
begin;

insert into auth.users (id) values ('00000000-0000-0000-0000-00000000e001');
insert into public.profiles (id, full_name, role) values ('00000000-0000-0000-0000-00000000e001', 'L0', 'user');
insert into public.trust_levels (user_id, level, points, strikes)
values ('00000000-0000-0000-0000-00000000e001', 0, 0, 0)
on conflict (user_id) do update set level = 0;

insert into public.posts (id, author_id, content, status)
values ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e001', 'post', 'approved');
update public.posts set status = 'approved' where id = '00000000-0000-0000-0000-00000000e0a1';

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000e001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-00000000e001', 'role', 'authenticated')::text, true);

  begin
    insert into public.comments (post_id, author_id, content)
    values ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e001', 'link https://example.test');
    raise exception 'L0 link comment should fail';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.comments (post_id, author_id, content)
  values
    ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e001', 'um'),
    ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e001', 'dois'),
    ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e001', 'tres'),
    ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e001', 'quatro'),
    ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e001', 'cinco');

  begin
    insert into public.comments (post_id, author_id, content)
    values ('00000000-0000-0000-0000-00000000e0a1', '00000000-0000-0000-0000-00000000e001', 'seis');
    raise exception 'L0 sixth comment should fail';
  exception when sqlstate 'PGRST' then
    null;
  end;
end $$;

do $$ begin raise notice 'PASSED l0_trust_gates'; end $$;
rollback;
