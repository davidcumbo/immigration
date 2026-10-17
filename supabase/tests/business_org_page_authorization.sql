-- The organization's page (org_public_page) and its pictures (business_set_org_branding).
-- Runs in BEGIN ... ROLLBACK on a DISPOSABLE database (supabase/tests/run_business_db_tests.sh).

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(current_setting('test.' || p_user, true), ''), true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('test.' || p_user, true), 'role', 'authenticated', 'aal', 'aal1')::text, true);
end $$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('test.' || p_name)::uuid $$;
create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'EXPECTED_ERROR_MISSING /%/ for: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'EXPECTED_ERROR_MISSING%' then raise; end if;
  if sqlerrm !~* p_pattern then raise exception 'WRONG ERROR for: %  got "%" wanted /%/', p_sql, sqlerrm, p_pattern; end if;
end $$;
create function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'ASSERTION FAILED: %', p_label; end if;
end $$;
create function pg_temp.picture(p_org text, p_ext text default 'webp') returns text language sql as $$
  select '/media/org-branding/' || current_setting('test.' || p_org) || '/' || gen_random_uuid()::text || '.' || p_ext;
$$;
create function pg_temp.page(p_org text, p_query text default null, p_sub text default null, p_offset integer default 0) returns jsonb language sql as $$
  select public.org_public_page(current_setting('test.' || p_org)::uuid, p_query, p_sub, p_offset);
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- A: owner of the verified OA.  M: a plain MEMBER of OA.  X: owner of the unverified OX.  B: a member of HIMMIH with no organization.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'M', 'X', 'B'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@org-page-test.invalid');
    insert into public.profiles (id, full_name, profession, username) values (v, 'User ' || n, 'Member', lower(n) || left(v::text, 6));
  end loop;
  update public.business_settings set value = 'true' where key = 'business.enabled';
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Tech', 'A Tech Lda', 'COMPANY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('X'); set local role authenticated;
select set_config('test.OX', (public.business_create_organization('X Co', 'X Co Lda', 'COMPANY', 'PT', '501964843') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values (pg_temp.id('OA'), pg_temp.id('M'), 'MEMBER');
update public.organizations set verification_status = 'VERIFIED', city = 'Lisboa', description = 'We sell phones and sneakers.' where id = pg_temp.id('OA');

-- ── 1. The pictures ────────────────────────────────────────────────────────────────────
select pg_temp.act('A'); set local role authenticated;
select pg_temp.check(public.business_org_can_brand(pg_temp.id('OA')), 'the owner may upload pictures');
select set_config('test.LOGO', pg_temp.picture('OA'), false);
select set_config('test.COVER', pg_temp.picture('OA', 'jpg'), false);
select public.business_set_org_branding(pg_temp.id('OA'), current_setting('test.LOGO'), current_setting('test.COVER'));
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) ->> 'logo_url') = current_setting('test.LOGO'), 'the organization returns its logo');
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) ->> 'cover_url') = current_setting('test.COVER'), 'the organization returns its cover');
-- Only a picture stored for THIS organization by the Business Worker.
select pg_temp.expect_error(format($q$select public.business_set_org_branding(%L, %L, null)$q$, pg_temp.id('OA'), pg_temp.picture('OX')), 'upload the image again');
select pg_temp.expect_error(format($q$select public.business_set_org_branding(%L, 'https://evil.example/logo.jpg', null)$q$, pg_temp.id('OA')), 'upload the image again');
select pg_temp.expect_error(format($q$select public.business_set_org_branding(%L, null, %L)$q$, pg_temp.id('OA'), pg_temp.picture('OA', 'svg')), 'upload the image again');
select pg_temp.expect_error(format($q$select public.business_set_org_branding(%L, null, %L)$q$, pg_temp.id('OA'), '/media/org-branding/' || pg_temp.id('OA') || '/../market-listings/x.jpg'), 'upload the image again');
select pg_temp.expect_error(format($q$select public.business_set_org_branding(%L, null, %L)$q$, pg_temp.id('OA'), '/media/market-listings/' || pg_temp.id('OA') || '/' || gen_random_uuid() || '.jpg'), 'upload the image again');
-- Removing both is allowed.
select public.business_set_org_branding(pg_temp.id('OA'), null, '');
select pg_temp.check((public.business_get_organization(pg_temp.id('OA')) ->> 'logo_url') is null, 'the logo can be removed');
select public.business_set_org_branding(pg_temp.id('OA'), current_setting('test.LOGO'), current_setting('test.COVER'));
-- The API role has no write on the table at all.
select pg_temp.expect_error(format($q$update public.organizations set logo_url = null where id = %L$q$, pg_temp.id('OA')), 'permission denied');
reset role;
-- A member without org.manage, and someone outside the organization, cannot.
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_org_can_brand(%L)$q$, pg_temp.id('OA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.business_set_org_branding(%L, null, null)$q$, pg_temp.id('OA')), 'does not allow');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_org_can_brand(%L)$q$, pg_temp.id('OA')), '.');
select pg_temp.expect_error(format($q$select public.business_set_org_branding(%L, null, null)$q$, pg_temp.id('OA')), '.');
reset role;
-- The CHECK holds for every writer, and every role that may write can evaluate it (a CHECK runs as the writer).
select pg_temp.expect_error(format($q$update public.organizations set cover_url = 'https://evil.example/x.jpg' where id = %L$q$, pg_temp.id('OA')), 'organizations_cover_url_path');
set local role service_role;
update public.organizations set cover_url = '/media/org-branding/' || id::text || '/' || gen_random_uuid()::text || '.png' where id = pg_temp.id('OA');
reset role;
update public.organizations set cover_url = current_setting('test.COVER') where id = pg_temp.id('OA');
select pg_temp.check(exists (select 1 from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action = 'organization.branding_updated'), 'saving the pictures is audited');
select pg_temp.check(not has_function_privilege('anon', 'public.business_set_org_branding(uuid, text, text)', 'EXECUTE')
                 and not has_function_privilege('anon', 'public.business_org_can_brand(uuid)', 'EXECUTE'), 'anon cannot reach the branding functions');

-- ── 2. The page: fixtures ──────────────────────────────────────────────────────────────
update public.business_settings set value = 'true' where key in ('business.market.enabled', 'business.talent.enabled');
insert into public.market_items (organization_id, created_by, seller_id, name, description, category, subcategory, currency, price, stock, image, status, condition, location_country, pickup_available, sales_count, published_at)
select pg_temp.id('OA'), pg_temp.id('A'), pg_temp.id('A'), 'Phone ' || g, 'A very good phone, in its box, ready to go.', 'art', 'telemoveis_tecnologia', 'E', 20 + g, 3,
       '/media/market-listings/' || pg_temp.id('OA') || '/' || gen_random_uuid() || '.jpg', 'active', 'new', 'PT', true, 1, now() - make_interval(mins => g)
  from generate_series(1, 25) g;
insert into public.market_items (organization_id, created_by, seller_id, name, description, category, subcategory, currency, price, stock, image, status, condition, location_country, pickup_available, sales_count, published_at)
values (pg_temp.id('OA'), pg_temp.id('A'), pg_temp.id('A'), 'Ténis Kente', 'Sneakers with a kente pattern, size 43.', 'apparel', 'tenis_sapatilhas', 'E', 49, 2,
        '/media/market-listings/' || pg_temp.id('OA') || '/' || gen_random_uuid() || '.jpg', 'active', 'new', 'PT', true, 4, now()),
       (pg_temp.id('OA'), pg_temp.id('A'), pg_temp.id('A'), 'Draft Phone', 'A phone the shop has not put on sale yet.', 'art', 'telemoveis_tecnologia', 'E', 99, 1,
        '/media/market-listings/' || pg_temp.id('OA') || '/' || gen_random_uuid() || '.jpg', 'draft', 'new', 'PT', true, 0, null),
       (pg_temp.id('OX'), pg_temp.id('X'), pg_temp.id('X'), 'Unverified Phone', 'A phone from an organization HIMMIH has not verified.', 'art', 'telemoveis_tecnologia', 'E', 10, 1,
        '/media/market-listings/' || pg_temp.id('OX') || '/' || gen_random_uuid() || '.jpg', 'active', 'new', 'PT', true, 0, now());
insert into public.talent_jobs (organization_id, title, description, employment_type, workplace, country_code, city, status, published_at, closes_at)
values (pg_temp.id('OA'), 'Shop assistant', 'Help our customers choose the right phone in our Lisbon shop.', 'FULL_TIME', 'ONSITE', 'PT', 'Lisboa', 'OPEN', now() - interval '1 day', null),
       (pg_temp.id('OA'), 'Closed role', 'A role that is no longer open to new candidates at all.', 'FULL_TIME', 'ONSITE', 'PT', 'Lisboa', 'CLOSED', now() - interval '9 days', null),
       (pg_temp.id('OA'), 'Expired role', 'A role whose closing date has already passed for everyone.', 'PART_TIME', 'REMOTE', 'PT', null, 'OPEN', now() - interval '20 days', now() - interval '1 day');

-- ── 3. The page as a member of HIMMIH sees it ───────────────────────────────────────────
select pg_temp.act('B'); set local role authenticated;
select set_config('test.P1', pg_temp.page('OA')::text, false);
select pg_temp.check((current_setting('test.P1')::jsonb #>> '{organization,name}') = 'A Tech', 'the page names the organization');
select pg_temp.check((current_setting('test.P1')::jsonb #>> '{organization,verified}')::boolean, 'it says it is verified');
select pg_temp.check((current_setting('test.P1')::jsonb #>> '{organization,logo_url}') = current_setting('test.LOGO')
                 and (current_setting('test.P1')::jsonb #>> '{organization,cover_url}') = current_setting('test.COVER'), 'it carries the logo and the cover');
select pg_temp.check((current_setting('test.P1')::jsonb #>> '{organization,city}') = 'Lisboa'
                 and (current_setting('test.P1')::jsonb #>> '{organization,description}') = 'We sell phones and sneakers.', 'it carries the place and the about');
select pg_temp.check((current_setting('test.P1')::jsonb ->> 'shop_open')::boolean, 'the shop is open');
select pg_temp.check(jsonb_array_length(current_setting('test.P1')::jsonb -> 'products') = 24 and (current_setting('test.P1')::jsonb ->> 'has_more')::boolean, 'a page of 24 products and more behind it');
select pg_temp.check((current_setting('test.P1')::jsonb #>> '{stats,products}')::int = 26, 'the facts count the products on sale');
select pg_temp.check((current_setting('test.P1')::jsonb #>> '{stats,sales}')::int = 29, 'the facts add up the sales');
select pg_temp.check((current_setting('test.P1')::jsonb #>> '{stats,open_jobs}')::int = 1, 'the facts count the open jobs');
select pg_temp.check(not (current_setting('test.P1')::jsonb ? 'rating') and not ((current_setting('test.P1')::jsonb -> 'stats') ? 'rating'), 'no rating is invented while there are no reviews');
select pg_temp.check(jsonb_array_length(current_setting('test.P1')::jsonb -> 'categories') = 2
                 and (current_setting('test.P1')::jsonb #>> '{categories,0,id}') = 'telemoveis_tecnologia'
                 and (current_setting('test.P1')::jsonb #>> '{categories,0,count}')::int = 25, 'its categories, the fullest first');
select pg_temp.check(jsonb_array_length(current_setting('test.P1')::jsonb -> 'jobs') = 1
                 and (current_setting('test.P1')::jsonb #>> '{jobs,0,title}') = 'Shop assistant', 'only the open jobs');
select pg_temp.check(not (current_setting('test.P1')::jsonb ->> 'viewer_is_member')::boolean
                 and not (current_setting('test.P1')::jsonb #>> '{products,0,is_mine}')::boolean, 'a stranger is not a member');
select pg_temp.check(jsonb_array_length(pg_temp.page('OA', null, null, 24) -> 'products') = 2 and not (pg_temp.page('OA', null, null, 24) ->> 'has_more')::boolean, 'the next page holds the rest');
select pg_temp.check(not exists (select 1 from jsonb_array_elements((pg_temp.page('OA') -> 'products') || (pg_temp.page('OA', null, null, 24) -> 'products')) p where p ->> 'name' = 'Draft Phone'), 'a draft is never on the page');
select pg_temp.check(jsonb_array_length(pg_temp.page('OA', 'KENTE') -> 'products') = 1, 'the search finds a product by its name, whatever the case');
select pg_temp.check(jsonb_array_length(pg_temp.page('OA', '%') -> 'products') = 0, 'a wildcard is a plain character in the search');
select pg_temp.check(jsonb_array_length(pg_temp.page('OA', null, 'tenis_sapatilhas') -> 'products') = 1, 'one category at a time');
select pg_temp.check(jsonb_array_length(pg_temp.page('OA', null, 'not_a_category') -> 'products') = 24, 'an unknown category is no filter');
reset role;

-- A member of the organization sees their own products as theirs.
select pg_temp.act('M'); set local role authenticated;
select pg_temp.check((pg_temp.page('OA') ->> 'viewer_is_member')::boolean and (pg_temp.page('OA') #>> '{products,0,is_mine}')::boolean, 'a member sees the shop as theirs');
reset role;

-- An organization HIMMIH has not verified has a page, but no products on show.
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check(not (pg_temp.page('OX') ->> 'shop_open')::boolean and jsonb_array_length(pg_temp.page('OX') -> 'products') = 0
                 and (pg_temp.page('OX') #>> '{stats,products}')::int = 0 and not (pg_temp.page('OX') #>> '{organization,verified}')::boolean, 'an unverified organization shows no products');
select pg_temp.expect_error(format($q$select public.org_public_page(%L)$q$, gen_random_uuid()), 'not found');
reset role;

-- A suspended or closed organization has no page.
update public.organizations set status = 'suspended' where id = pg_temp.id('OX');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.org_public_page(%L)$q$, pg_temp.id('OX')), 'not found');
reset role;

-- The switches: HIMMIH BUY closed hides the products, HIMMIH Talent closed hides the jobs.
update public.business_settings set value = 'false' where key in ('business.market.enabled', 'business.talent.enabled');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check(not (pg_temp.page('OA') ->> 'shop_open')::boolean and jsonb_array_length(pg_temp.page('OA') -> 'products') = 0
                 and jsonb_array_length(pg_temp.page('OA') -> 'jobs') = 0 and (pg_temp.page('OA') #>> '{stats,open_jobs}')::int = 0, 'closed products show nothing');
reset role;

-- Without a session there is no page, and anon cannot call it at all.
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claims', '{}', true);
set local role authenticated;
select pg_temp.expect_error(format($q$select public.org_public_page(%L)$q$, pg_temp.id('OA')), 'autorizado');
reset role;
select pg_temp.check(not has_function_privilege('anon', 'public.org_public_page(uuid, text, text, integer)', 'EXECUTE')
                 and has_function_privilege('authenticated', 'public.org_public_page(uuid, text, text, integer)', 'EXECUTE'), 'only signed-in members reach the page');

do $$ begin raise notice 'ALL ORG PAGE TESTS PASSED'; end $$;
rollback;
