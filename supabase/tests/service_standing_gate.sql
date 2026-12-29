-- A service waits for a service restriction to lift (20261229370000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000c101'),
  ('00000000-0000-4000-8000-00000000c102');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000c101', 'Open', 'user'),
  ('00000000-0000-4000-8000-00000000c102', 'Held', 'user');
update public.trust_levels set level = 3 where user_id in (
  '00000000-0000-4000-8000-00000000c101',
  '00000000-0000-4000-8000-00000000c102'
);
insert into public.business_profiles (id, owner_id, business_name, is_verified)
values
  ('00000000-0000-4000-8000-00000000c1b1', '00000000-0000-4000-8000-00000000c101', 'Open page', true),
  ('00000000-0000-4000-8000-00000000c1b2', '00000000-0000-4000-8000-00000000c102', 'Held page', true);
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000c102', 'service', now() + interval '1 day', 'review');

do $$
begin
  begin
    insert into public.services (id, business_id, title, status)
    values (
      '00000000-0000-4000-8000-00000000c1a2',
      '00000000-0000-4000-8000-00000000c1b2',
      'held service',
      'pending'
    );
    raise exception 'a restricted account created a service';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.services (id, business_id, title, status)
  values (
    '00000000-0000-4000-8000-00000000c1a1',
    '00000000-0000-4000-8000-00000000c1b1',
    'open service',
    'pending'
  );
end $$;

do $$ begin raise notice 'PASSED service_standing_gate'; end $$;
rollback;
