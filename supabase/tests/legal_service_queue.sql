-- A legal bookable service opens a review row and stays pending (20261229290000). Rolled back.
begin;

insert into auth.users (id) values
  ('70000000-0000-4000-8000-000000000003'),
  ('70000000-0000-4000-8000-000000000004');
insert into public.profiles (id) values
  ('70000000-0000-4000-8000-000000000003'),
  ('70000000-0000-4000-8000-000000000004')
on conflict do nothing;
insert into public.business_profiles (id, owner_id, category, categories) values
  ('71000000-0000-4000-8000-000000000003', '70000000-0000-4000-8000-000000000003', 'legal', array['legal']),
  ('71000000-0000-4000-8000-000000000004', '70000000-0000-4000-8000-000000000004', 'travel', array['travel']);

insert into public.services (id, business_id, title, price, session_minutes, includes, requirements, excludes, status)
values
  ('72000000-0000-4000-8000-000000000003', '71000000-0000-4000-8000-000000000003', 'Visa file', 80, 60, array['forms'], array['passport'], array['appeal'], 'pending'),
  ('72000000-0000-4000-8000-000000000004', '71000000-0000-4000-8000-000000000004', 'City walk', 40, 60, array['guide'], array['shoes'], array['meals'], 'pending');

do $$
begin
  if (select status from public.services where id = '72000000-0000-4000-8000-000000000003') <> 'pending' then
    raise exception 'a legal service was published before review';
  end if;
  if not exists (
    select 1 from public.moderation_queue
     where content_type = 'service'
       and content_id = '72000000-0000-4000-8000-000000000003'
       and reason = 'legal_service'
       and status = 'pending'
  ) then
    raise exception 'a legal service was not queued for review';
  end if;
  if exists (
    select 1 from public.moderation_queue
     where content_id = '72000000-0000-4000-8000-000000000004'
  ) then
    raise exception 'a service that is not legal was queued';
  end if;
end $$;

do $$ begin raise notice 'PASSED legal_service_queue'; end $$;
rollback;
