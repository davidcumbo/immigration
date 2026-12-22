-- One appeal per account (20261222200000). Rolled back.
begin;

insert into auth.users (id) values ('00000000-0000-4000-8000-00000000c001');
insert into public.profiles (id, full_name, role)
values ('00000000-0000-4000-8000-00000000c001', 'Appellant', 'user');

do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000c001', true);
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-00000000c001', 'role', 'authenticated')::text, true);

  perform public.trust_submit_appeal('The comment was read wrong.');

  begin
    perform public.trust_submit_appeal('Trying the appeal a second time.');
    raise exception 'second appeal should fail';
  exception
    when sqlstate 'PGRST' then
      null;
  end;
end $$;

do $$ begin raise notice 'PASSED trust_appeal'; end $$;
rollback;
