-- A menu service waits for a service restriction to lift (20261229380000). Rolled back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000d201'),
  ('00000000-0000-4000-8000-00000000d202');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-4000-8000-00000000d201', 'Open', 'user'),
  ('00000000-0000-4000-8000-00000000d202', 'Held', 'user');
update public.trust_levels set level = 3 where user_id in (
  '00000000-0000-4000-8000-00000000d201',
  '00000000-0000-4000-8000-00000000d202'
);
insert into public.business_profiles (id, owner_id, business_name, is_verified)
values
  ('00000000-0000-4000-8000-00000000d2b1', '00000000-0000-4000-8000-00000000d201', 'Open page', true),
  ('00000000-0000-4000-8000-00000000d2b2', '00000000-0000-4000-8000-00000000d202', 'Held page', true);
insert into public.interactive_menus (id, business_id)
values
  ('00000000-0000-4000-8000-00000000d2a1', '00000000-0000-4000-8000-00000000d2b1'),
  ('00000000-0000-4000-8000-00000000d2a2', '00000000-0000-4000-8000-00000000d2b2');
insert into public.restrictions (user_id, feature, until, reason)
values ('00000000-0000-4000-8000-00000000d202', 'service', now() + interval '1 day', 'review');

do $$
begin
  begin
    insert into public.menu_services (menu_id, name, price)
    values ('00000000-0000-4000-8000-00000000d2a2', 'held menu service', 10);
    raise exception 'a restricted account created a menu service';
  exception when sqlstate 'PGRST' then
    null;
  end;

  insert into public.menu_services (menu_id, name, price)
  values ('00000000-0000-4000-8000-00000000d2a1', 'open menu service', 10);
end $$;

do $$ begin raise notice 'PASSED menu_service_standing_gate'; end $$;
rollback;
