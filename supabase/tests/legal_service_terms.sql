-- A legal bookable service names what it includes and what the client brings (20261229230000).
begin;

insert into auth.users (id) values ('70000000-0000-4000-8000-000000000001');
insert into public.profiles (id) values ('70000000-0000-4000-8000-000000000001')
on conflict do nothing;
insert into public.business_profiles (id, owner_id, category, categories)
values ('71000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000001', 'legal', array['legal']);

do $$
begin
  begin
    insert into public.services (business_id, title, price, session_minutes, includes, requirements)
    values ('71000000-0000-4000-8000-000000000001', 'Visa file', 80, 60, '{}', array['passport']);
    raise exception 'legal service saved without what it includes';
  exception when sqlstate '22023' then
    null;
  end;

  insert into public.services (business_id, title, price, session_minutes, includes, requirements)
  values ('71000000-0000-4000-8000-000000000001', 'Visa file', 80, 60, array['forms'], array['passport']);
end $$;

do $$ begin raise notice 'PASSED legal_service_terms'; end $$;
rollback;
