-- Business trust gates (20261222210000). Run inside a transaction and roll back.
-- Needs talent_jobs, market_items, accommodations, menu_services and the trust spine.

begin;

do $$
begin
  if not public.trust_guarantee_claim('100% visa guaranteed') then
    raise exception 'guarantee claim was not recognized';
  end if;
  if public.business_website_host('https://www.example.org/jobs') is distinct from 'example.org' then
    raise exception 'website host was not read';
  end if;
  if public.business_website_host('https://gmail.com') is not null then
    raise exception 'free-mail host was treated as a company site';
  end if;
end $$;

insert into auth.users (id, email, email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001', 'jobs@example.org', now()),
  ('10000000-0000-4000-8000-000000000002', 'buyer1@mail.test', now()),
  ('10000000-0000-4000-8000-000000000003', 'buyer2@mail.test', now());
insert into public.profiles (id) values
  ('10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000003')
on conflict do nothing;

insert into public.organizations (id, name, legal_name, org_type, country_code, created_by, website_url, verification_status)
values ('20000000-0000-4000-8000-000000000001', 'Org', 'Org Legal', 'COMPANY', 'PT', '10000000-0000-4000-8000-000000000001', 'https://example.org', 'VERIFIED');
insert into public.organization_members (organization_id, user_id, role)
values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'OWNER');

insert into public.talent_jobs (id, organization_id, title, description, employment_type, workplace, country_code, status, created_by)
values ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Cook', 'Prepare meals for the team every weekday morning.', 'FULL_TIME', 'ONSITE', 'PT', 'DRAFT', '10000000-0000-4000-8000-000000000001');

do $$
begin
  begin
    update public.talent_jobs set status = 'OPEN' where id = '30000000-0000-4000-8000-000000000001';
    raise exception 'job opened without tax ID';
  exception when insufficient_privilege then
    null;
  end;
end $$;

insert into public.organization_tax_ids (organization_id, country_code, tax_id, updated_by)
values ('20000000-0000-4000-8000-000000000001', 'PT', '123456789', '10000000-0000-4000-8000-000000000001');
update public.talent_jobs set status = 'OPEN' where id = '30000000-0000-4000-8000-000000000001';

update auth.users set email = 'jobs@gmail.com' where id = '10000000-0000-4000-8000-000000000001';
insert into public.talent_jobs (id, organization_id, title, description, employment_type, workplace, country_code, status, created_by)
values ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'Driver', 'Drive the team van between the two offices each day.', 'FULL_TIME', 'ONSITE', 'PT', 'DRAFT', '10000000-0000-4000-8000-000000000001');
do $$
begin
  begin
    update public.talent_jobs set status = 'OPEN' where id = '30000000-0000-4000-8000-000000000002';
    raise exception 'job opened with a free-mail address';
  exception when insufficient_privilege then
    null;
  end;
end $$;

insert into public.accommodations (id, owner_id, price, images, status)
values ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 400, '{}', 'pending');
do $$
begin
  begin
    update public.accommodations set status = 'active' where id = '40000000-0000-4000-8000-000000000001';
    raise exception 'accommodation went live without a photo';
  exception when sqlstate '22023' then
    null;
  end;
end $$;
update public.accommodations
   set images = array['/media/accommodation-photos/a.jpg'], status = 'active'
 where id = '40000000-0000-4000-8000-000000000001';

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select public.trust_report_listing('accommodation', '40000000-0000-4000-8000-000000000001', 'paid_not_received');
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
select public.trust_report_listing('accommodation', '40000000-0000-4000-8000-000000000001', 'paid_not_received');

do $$
begin
  if not public.trust_feature_restricted('sell', '10000000-0000-4000-8000-000000000001') then
    raise exception 'seller was not frozen';
  end if;
  if (select status from public.accommodations where id = '40000000-0000-4000-8000-000000000001') <> 'pending' then
    raise exception 'frozen listing stayed live';
  end if;
end $$;

insert into public.business_profiles (id, owner_id, category, categories)
values ('50000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'legal', array['legal']);
insert into public.trust_levels (user_id, level) values ('10000000-0000-4000-8000-000000000001', 2)
on conflict (user_id) do update set level = 2;
insert into public.interactive_menus (id, business_id)
values ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001');
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $$
begin
  begin
    insert into public.menu_services (menu_id, name, description, price, time, includes, requirements)
    values ('60000000-0000-4000-8000-000000000001', 'Visa file', 'Prepare the file', 80, '2 weeks', array['forms'], array['travel']);
    raise exception 'L2 created a legal service';
  exception when insufficient_privilege then
    null;
  end;
end $$;
update public.trust_levels set level = 3 where user_id = '10000000-0000-4000-8000-000000000001';
insert into public.menu_services (menu_id, name, description, price, time, includes, requirements)
values ('60000000-0000-4000-8000-000000000001', 'Visa file', 'Prepare the file', 80, '2 weeks', array['forms'], array['travel']);

do $$ begin raise notice 'PASSED trust_business_gates'; end $$;
rollback;
