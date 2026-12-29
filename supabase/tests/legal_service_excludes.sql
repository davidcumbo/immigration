-- A legal bookable service names what it excludes (20261229270000). Rolled back.
begin;

insert into auth.users (id) values ('70000000-0000-4000-8000-000000000002');
insert into public.profiles (id) values ('70000000-0000-4000-8000-000000000002')
on conflict do nothing;
insert into public.business_profiles (id, owner_id, category, categories)
values ('71000000-0000-4000-8000-000000000002', '70000000-0000-4000-8000-000000000002', 'legal', array['legal']);

do $$
begin
  begin
    insert into public.services (business_id, title, price, session_minutes, includes, requirements, excludes)
    values ('71000000-0000-4000-8000-000000000002', 'Visa file', 80, 60, array['forms'], array['passport'], '{}');
    raise exception 'legal service saved without what it excludes';
  exception when sqlstate '22023' then
    null;
  end;

  insert into public.services (business_id, title, price, session_minutes, includes, requirements, excludes)
  values ('71000000-0000-4000-8000-000000000002', 'Visa file', 80, 60, array['forms'], array['passport'], array['appeal']);
end $$;

do $$ begin raise notice 'PASSED legal_service_excludes'; end $$;
rollback;
