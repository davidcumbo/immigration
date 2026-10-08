-- HIMMIH BUY — authorization, validation, the catalogue, the purchase and the order pipeline.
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
/** A product as the shop sends it: a physical one that ships to PT, with stock. */
create function pg_temp.product(p_name text, p_org text, p_extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'name', p_name, 'description', 'A very good product, in its box, ready to go.', 'subcategory', 'telemoveis_tecnologia',
    'condition', 'new', 'brand', 'Acme', 'price', 20, 'currency', 'E', 'stock', 3, 'is_digital', false,
    'is_imported', true, 'imported_from', 'FR', 'location_country', 'PT', 'location_city', 'Lisboa',
    'pickup_available', true, 'local_contact', false,
    'shipping_options', '[{"to": "PT", "price": 5, "days": 7}]'::jsonb,
    'image', '/media/market-listings/' || current_setting('test.' || p_org) || '/' || gen_random_uuid()::text || '.jpg'
  ) || p_extra;
$$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- A: owner of verified organization OA.  S: its SALES_MANAGER.  N: its ANALYST.  M: a plain member.
-- X: owner of OX (unverified).  B, C: buyers with no organization.  I: invited later.
do $$
declare
  n text;
  v uuid;
begin
  foreach n in array array['A', 'S', 'N', 'M', 'X', 'B', 'C', 'I'] loop
    v := gen_random_uuid();
    perform set_config('test.' || n, v::text, false);
    insert into auth.users (id, email) values (v, lower(n) || '-' || left(v::text, 8) || '@market-test.invalid');
    insert into public.profiles (id, full_name, profession, username) values (v, 'User ' || n, 'Seller', lower(n) || left(v::text, 6));
  end loop;
  update public.business_settings set value = 'true' where key = 'business.enabled';
end $$;

select pg_temp.act('A'); set local role authenticated;
select set_config('test.OA', (public.business_create_organization('A Tech', 'A Tech Lda', 'COMPANY', 'PT', '123456789') ->> 'id'), false);
reset role;
select pg_temp.act('X'); set local role authenticated;
select set_config('test.OX', (public.business_create_organization('X Co', 'X Co Lda', 'COMPANY', 'PT', '501964843') ->> 'id'), false);
reset role;
insert into public.organization_members (organization_id, user_id, role) values
  (pg_temp.id('OA'), pg_temp.id('S'), 'SALES_MANAGER'), (pg_temp.id('OA'), pg_temp.id('N'), 'ANALYST'), (pg_temp.id('OA'), pg_temp.id('M'), 'MEMBER');
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OA');

-- ── 1. The switch, the role and the permissions ────────────────────────────────────────
select pg_temp.check((select value = 'false'::jsonb from public.business_settings where key = 'business.market.enabled'), 'HIMMIH BUY starts OFF, like every product switch');
select pg_temp.check(public.business_role_allows('SALES_MANAGER', 'market.manage') and public.business_role_allows('SALES_MANAGER', 'market.read'), 'sales manager runs the shop');
select pg_temp.check(public.business_role_allows('ANALYST', 'market.read') and not public.business_role_allows('ANALYST', 'market.manage'), 'analyst reads only');
select pg_temp.check(public.business_role_allows('BILLING_MANAGER', 'market.read') and not public.business_role_allows('MEMBER', 'market.read'), 'billing reads, member nothing');
select pg_temp.check(not public.business_role_allows('SALES_MANAGER', 'talent.read') and not public.business_role_allows('SALES_MANAGER', 'org.manage'), 'sales manager gets nothing else');

select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_market_summary(%L)$q$, pg_temp.id('OA')), 'HIMMIH BUY is not open yet');
select pg_temp.check((public.market_browse() ->> 'enabled')::boolean = false, 'catalogue closed while the switch is off');
select pg_temp.check(public.market_get_item(gen_random_uuid()) is null, 'no page while the switch is off');
reset role;
update public.business_settings set value = 'true' where key = 'business.market.enabled';

-- The patched member functions accept the new role.
select set_config('test.I_email', (select email from auth.users where id = pg_temp.id('I')), false);
select pg_temp.act('A'); set local role authenticated;
select public.business_set_member_role(pg_temp.id('OA'), pg_temp.id('M'), 'SALES_MANAGER');
select pg_temp.check((select role from public.organization_members where organization_id = pg_temp.id('OA') and user_id = pg_temp.id('M')) = 'SALES_MANAGER', 'member promoted to sales manager');
select public.business_set_member_role(pg_temp.id('OA'), pg_temp.id('M'), 'MEMBER');
select public.business_invite_member(pg_temp.id('OA'), current_setting('test.I_email'), 'SALES_MANAGER');
select pg_temp.check((select count(*) from public.organization_invitations where organization_id = pg_temp.id('OA') and role = 'SALES_MANAGER') = 1, 'invitation as sales manager');
reset role;

-- ── 1b. What the old form left behind was moved, not lost ──────────────────────────────
select pg_temp.check((select status = 'archived' and organization_id is null and subcategory = 'tenis_sapatilhas' and currency = 'USD'
                             and description = 'Ténis novos, nunca usados.' and seller_id = '0a000000-0000-4000-8000-00000000000a'
                        from public.market_items where id = '0b000000-0000-4000-8000-00000000000b'), 'legacy listing: suffix read back, archived (no organization)');
select pg_temp.check((select status = 'delivered' and unit_price = 125 and quantity = 1 and organization_id is null
                        from public.market_purchases where id = '0c000000-0000-4000-8000-00000000000c'), 'legacy purchase: completed → delivered');
-- Deleting that seller's account keeps the listing and the purchase (the record of coins moving).
-- (The shim's profiles.id has no ON DELETE CASCADE from auth.users, so the profile goes first.)
delete from public.profiles where id = '0a000000-0000-4000-8000-00000000000a';
delete from auth.users where id = '0a000000-0000-4000-8000-00000000000a';
select pg_temp.check((select seller_id is null from public.market_items where id = '0b000000-0000-4000-8000-00000000000b'), 'listing survives its seller, seller nulled');
select pg_temp.check((select count(*) from public.market_purchases where id = '0c000000-0000-4000-8000-00000000000c') = 0, 'the buyer''s own purchases go with the buyer (buyer = seller here)');

-- ── 2. Roles in the shop ───────────────────────────────────────────────────────────────
select pg_temp.act('M'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_market_summary(%L)$q$, pg_temp.id('OA')), 'does not allow');
reset role;
select pg_temp.act('N'); set local role authenticated;
select pg_temp.check((public.business_market_summary(pg_temp.id('OA')) ->> 'verified')::boolean, 'analyst reads the summary');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA'))$q$, pg_temp.id('OA')), 'does not allow');
select pg_temp.expect_error(format($q$select public.business_market_can_upload(%L)$q$, pg_temp.id('OA')), 'does not allow');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_market_summary(%L)$q$, pg_temp.id('OA')), 'not found');
reset role;

-- ── 3. Validation ──────────────────────────────────────────────────────────────────────
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check(public.business_market_can_upload(pg_temp.id('OA')), 'sales manager may upload photos');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Ab', 'OA'))$q$, pg_temp.id('OA')), 'product name must be 3 to 150');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"description": "short"}'))$q$, pg_temp.id('OA')), 'description must be 10 to 5000');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"subcategory": "weapons"}'))$q$, pg_temp.id('OA')), 'choose a category');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"condition": "broken"}'))$q$, pg_temp.id('OA')), 'condition of the product');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"price": 0.05}'))$q$, pg_temp.id('OA')), 'check the price');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"price": "20"}'))$q$, pg_temp.id('OA')), 'check the price');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"currency": "euros"}'))$q$, pg_temp.id('OA')), 'check the price');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"stock": -1}'))$q$, pg_temp.id('OA')), 'stock quantity');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"location_country": null}'))$q$, pg_temp.id('OA')), 'where the product is');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"shipping_options": [], "pickup_available": false}'))$q$, pg_temp.id('OA')), 'at least one way to deliver');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"shipping_options": [{"to": "Portugal", "price": 5, "days": 7}]}'))$q$, pg_temp.id('OA')), 'shipping destinations');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"imported_from": "France"}'))$q$, pg_temp.id('OA')), 'choose a country');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"brand": "%s"}'))$q$, pg_temp.id('OA'), repeat('b', 61)), 'brand must be 60');
-- A photo must have been uploaded for THIS organization.
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OX'))$q$, pg_temp.id('OA')), 'upload the photo again');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"image": "https://evil.example/x.jpg"}'))$q$, pg_temp.id('OA')), 'upload the photo again');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, '"not an object"'::jsonb)$q$, pg_temp.id('OA')), 'not valid');

-- ── 4. Products: draft, publish, pause, archive ────────────────────────────────────────
-- (RPCs run as the sales manager; what landed in the table is read as the database owner, since
-- the API role never sees a draft.)
select set_config('test.P1', (public.business_market_save_listing(pg_temp.id('OA'), null, pg_temp.product('Phone One', 'OA')) ->> 'id'), false);
-- A digital product keeps nothing to ship.
select set_config('test.P2', (public.business_market_save_listing(pg_temp.id('OA'), null, pg_temp.product('Guide', 'OA', '{"is_digital": true, "image": null, "stock": null}')) ->> 'id'), false);
reset role;
select pg_temp.check((select status = 'draft' and organization_id = pg_temp.id('OA') and seller_id = pg_temp.id('A') and created_by = pg_temp.id('S')
                             and category = 'art' and subcategory = 'telemoveis_tecnologia' and currency = 'E' and stock = 3 and published_at is null
                        from public.market_items where id = pg_temp.id('P1')), 'draft belongs to the organization, answered for by its owner');
select pg_temp.check((select is_digital and shipping_options = '[]'::jsonb and not pickup_available and not is_imported and location_country is null and image = ''
                        from public.market_items where id = pg_temp.id('P2')), 'digital product stores no delivery');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_market_set_listing_status(%L, %L, 'active')$q$, pg_temp.id('OA'), pg_temp.id('P2')), 'add a photo before publishing');
select pg_temp.expect_error(format($q$select public.business_market_set_listing_status(%L, %L, 'paused')$q$, pg_temp.id('OA'), pg_temp.id('P1')), 'cannot change to that status');
select pg_temp.expect_error(format($q$select public.business_market_set_listing_status(%L, %L, null)$q$, pg_temp.id('OA'), pg_temp.id('P1')), 'invalid status');
select pg_temp.expect_error(format($q$select public.business_market_set_listing_status(%L, %L, 'deleted')$q$, pg_temp.id('OA'), pg_temp.id('P1')), 'invalid status');
select pg_temp.expect_error(format($q$select public.business_market_set_listing_status(%L, %L, 'active')$q$, pg_temp.id('OA'), gen_random_uuid()), 'not found');
-- A draft may lose its photo (an explicit null); a product on sale keeps one.
select public.business_market_save_listing(pg_temp.id('OA'), pg_temp.id('P1'), pg_temp.product('Phone One', 'OA', '{"image": null}'));
select pg_temp.check((public.business_market_get_listing(pg_temp.id('OA'), pg_temp.id('P1')) ->> 'image') = '', 'photo removed from the draft');
select public.business_market_save_listing(pg_temp.id('OA'), pg_temp.id('P1'), pg_temp.product('Phone One', 'OA'));
-- The stock the editor loaded must still be the stock: a sale in between is never overwritten.
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, %L, pg_temp.product('Phone One', 'OA', '{"expected_stock": 2}'))$q$, pg_temp.id('OA'), pg_temp.id('P1')), 'stock changed in the meantime');
select public.business_market_save_listing(pg_temp.id('OA'), pg_temp.id('P1'), pg_temp.product('Phone One', 'OA', '{"expected_stock": 3}'));
select public.business_market_set_listing_status(pg_temp.id('OA'), pg_temp.id('P1'), 'active');
reset role;
select pg_temp.check((select status = 'active' and published_at is not null from public.market_items where id = pg_temp.id('P1')), 'published');
select pg_temp.act('S'); set local role authenticated;
select public.business_market_set_listing_status(pg_temp.id('OA'), pg_temp.id('P1'), 'paused');
select public.business_market_set_listing_status(pg_temp.id('OA'), pg_temp.id('P1'), 'active');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, %L, pg_temp.product('Phone One', 'OA', '{"image": null}'))$q$, pg_temp.id('OA'), pg_temp.id('P1')), 'add a photo before publishing');
select public.business_market_set_listing_status(pg_temp.id('OA'), pg_temp.id('P2'), 'archived');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, %L, pg_temp.product('Guide', 'OA'))$q$, pg_temp.id('OA'), pg_temp.id('P2')), 'archived product cannot be edited');
select pg_temp.expect_error(format($q$select public.business_market_set_listing_status(%L, %L, 'active')$q$, pg_temp.id('OA'), pg_temp.id('P2')), 'cannot change to that status');
-- Editing keeps a published product on sale; a draft stays a draft.
select set_config('test.P3', (public.business_market_save_listing(pg_temp.id('OA'), null, pg_temp.product('Phone Three', 'OA')) ->> 'id'), false);
select public.business_market_save_listing(pg_temp.id('OA'), pg_temp.id('P1'), pg_temp.product('Phone One Pro', 'OA', '{"price": 25, "stock": 3}'));
reset role;
select pg_temp.check((select status = 'active' and name = 'Phone One Pro' and price = 25 from public.market_items where id = pg_temp.id('P1')), 'edit keeps it on sale');
-- The photo a product already has is kept when the save does not change it.
select set_config('test.P1_image', (select image from public.market_items where id = pg_temp.id('P1')), false);
select pg_temp.act('S'); set local role authenticated;
select public.business_market_save_listing(pg_temp.id('OA'), pg_temp.id('P1'), pg_temp.product('Phone One Pro', 'OA', jsonb_build_object('price', 25, 'image', current_setting('test.P1_image'))));
select pg_temp.check(jsonb_array_length(public.business_market_list_listings(pg_temp.id('OA'))) = 3, 'the shop lists its three products');
select pg_temp.check(jsonb_array_length(public.business_market_list_listings(pg_temp.id('OA'), 'draft')) = 1, 'filtered by status');
select pg_temp.check((public.business_market_get_listing(pg_temp.id('OA'), pg_temp.id('P1')) ->> 'description') is not null, 'the shop reads the description');
reset role;
select pg_temp.check((select image = current_setting('test.P1_image') from public.market_items where id = pg_temp.id('P1')), 'photo kept');
select pg_temp.check((select count(*) from public.organization_audit_logs where organization_id = pg_temp.id('OA') and action in ('market.listing_created', 'market.listing_updated', 'market.listing_status_changed')) >= 8, 'every write audited');

-- An unverified organization writes drafts but cannot publish.
select pg_temp.act('X'); set local role authenticated;
select set_config('test.PX', (public.business_market_save_listing(pg_temp.id('OX'), null, pg_temp.product('X Phone', 'OX')) ->> 'id'), false);
select pg_temp.expect_error(format($q$select public.business_market_set_listing_status(%L, %L, 'active')$q$, pg_temp.id('OX'), pg_temp.id('PX')), 'verify your organization before publishing products');
-- ...and sees nothing of another organization.
select pg_temp.expect_error(format($q$select public.business_market_get_listing(%L, %L)$q$, pg_temp.id('OX'), pg_temp.id('P1')), 'not found');
select pg_temp.expect_error(format($q$select public.business_market_get_listing(%L, %L)$q$, pg_temp.id('OA'), pg_temp.id('P1')), 'not found');
reset role;

-- ── 5. The table is closed to the API role; drafts never leak ──────────────────────────
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$insert into public.market_items (name, price, category, subcategory, description, image, seller_id, organization_id) values ('Mine', 10, 'art', 'outros', 'A product I insert myself', '', %L, %L)$q$, pg_temp.id('B'), pg_temp.id('OA')), 'permission denied');
select pg_temp.expect_error(format($q$update public.market_items set price = 1 where id = %L$q$, pg_temp.id('P1')), 'permission denied');
select pg_temp.expect_error(format($q$delete from public.market_items where id = %L$q$, pg_temp.id('P1')), 'permission denied');
select pg_temp.check((select count(*) from public.market_items where id = pg_temp.id('P1')) = 1, 'a buyer reads a product on sale');
select pg_temp.check((select count(*) from public.market_items where id in (pg_temp.id('P3'), pg_temp.id('PX'))) = 0, 'drafts are invisible');
select pg_temp.expect_error('select count(*) from public.market_order_events', 'permission denied');

-- ── 6. The catalogue ───────────────────────────────────────────────────────────────────
select pg_temp.check((public.market_browse() ->> 'enabled')::boolean, 'catalogue open');
select pg_temp.check(jsonb_array_length(public.market_browse() -> 'items') = 1, 'one product on sale');
select pg_temp.check((public.market_browse() -> 'items' -> 0 -> 'organization' ->> 'name') = 'A Tech' and (public.market_browse() -> 'items' -> 0 -> 'organization' ->> 'verified')::boolean, 'the organization travels with the product');
select pg_temp.check(not (public.market_browse() -> 'items' -> 0 ->> 'is_mine')::boolean, 'not the buyer''s');
select pg_temp.check((public.market_browse() -> 'items' -> 0) ? 'description' = false, 'the grid carries no description');
select pg_temp.check(jsonb_array_length(public.market_browse('livros_ebooks') -> 'items') = 0, 'filtered by sub-category');
select pg_temp.check(jsonb_array_length(public.market_browse(null, 'used') -> 'items') = 0, 'filtered by condition');
select pg_temp.check(jsonb_array_length(public.market_browse(null, null, 'digital') -> 'items') = 0, 'filtered by kind');
select pg_temp.check(jsonb_array_length(public.market_browse(null, null, 'physical', 'price_asc', 0, 10) -> 'items') = 1, 'sorted page');
select pg_temp.check((public.market_get_item(pg_temp.id('P1')) ->> 'description') is not null and (public.market_get_item(pg_temp.id('P1')) ->> 'available')::boolean, 'one product with its description');
select pg_temp.check(public.market_get_item(pg_temp.id('P3')) is null, 'a draft has no page');
select pg_temp.check(jsonb_array_length(public.market_items_by_ids(array[pg_temp.id('P1'), pg_temp.id('P3')])) = 1, 'search hydrates products on sale only');
reset role;
-- An organization that loses its verification disappears from the catalogue at once, products and all.
update public.organizations set verification_status = 'PENDING' where id = pg_temp.id('OA');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.market_browse() -> 'items') = 0, 'unverified: nothing on sale');
select pg_temp.check(not (public.market_get_item(pg_temp.id('P1')) ->> 'available')::boolean, 'unverified: not available');
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 1, 'ship:PT')$q$, pg_temp.id('P1')), 'não está mais ativo');
reset role;
update public.organizations set verification_status = 'VERIFIED' where id = pg_temp.id('OA');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.market_browse() -> 'items' -> 0 ->> 'is_mine')::boolean, 'a member sees it as theirs');
reset role;

-- ── 7. The purchase ────────────────────────────────────────────────────────────────────
update public.market_wallets set balance = 100 where id = pg_temp.id('B');
select pg_temp.act('C'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 1, 'ship:PT')$q$, pg_temp.id('P1')), 'Saldo insuficiente');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 1, 'ship:PT')$q$, pg_temp.id('P1')), 'própria organização');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 1, 'ship:FR')$q$, pg_temp.id('P1')), 'não envia');
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 1, 'local')$q$, pg_temp.id('P1')), 'forma de entrega');
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 1, null)$q$, pg_temp.id('P1')), 'forma de entrega');
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua', null, 1, 'ship:PT')$q$, pg_temp.id('P1')), 'Endereço');
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 0, 'ship:PT')$q$, pg_temp.id('P1')), 'Quantidade');
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 4, 'ship:PT')$q$, pg_temp.id('P1')), 'stock');
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 1, 'ship:PT')$q$, pg_temp.id('P3')), 'não está mais ativo');
set local test.pending_compliance = 'true';
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 1, 'ship:PT')$q$, pg_temp.id('P1')), 'bloqueada');
set local test.pending_compliance = '';
select set_config('test.O1', (public.process_market_purchase(pg_temp.id('P1'), 'Rua Um, 1, Lisboa', '+351 910000000', 2, 'ship:PT') ->> 'purchase_id'), false);
reset role;
select pg_temp.check((select balance = 50 and total_spent = 50 from public.market_wallets where id = pg_temp.id('B')), 'buyer debited 2 × 25');
select pg_temp.check((select balance = 50 and total_earned = 50 from public.market_wallets where id = pg_temp.id('A')), 'the owner''s wallet received the coins');
select pg_temp.check((select organization_id = pg_temp.id('OA') and seller_id = pg_temp.id('A') and quantity = 2 and unit_price = 25 and price_paid = 50
                             and status = 'paid' and delivery_method = 'ship' and delivery_country = 'PT' and contact_phone = '+351 910000000'
                        from public.market_purchases where id = pg_temp.id('O1')), 'the order belongs to the organization');
select pg_temp.check((select stock = 1 and sales_count = 2 and status = 'active' from public.market_items where id = pg_temp.id('P1')), 'stock counted down');
select pg_temp.check((select count(*) from public.market_order_events where purchase_id = pg_temp.id('O1') and kind = 'paid' and actor_kind = 'buyer') = 1, 'paid event');
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('A') and type = 'market_order') = 1, 'the owner is told of the sale');
-- The last unit sells the product out; the catalogue drops it.
select pg_temp.act('B'); set local role authenticated;
select set_config('test.O2', (public.process_market_purchase(pg_temp.id('P1'), 'Rua Um, 1, Lisboa', null, 1, 'pickup') ->> 'purchase_id'), false);
select pg_temp.check(jsonb_array_length(public.market_browse() -> 'items') = 0, 'sold out leaves the catalogue');
select pg_temp.check(not (public.market_get_item(pg_temp.id('P1')) ->> 'available')::boolean, 'its page says so');
select pg_temp.expect_error(format($q$select public.process_market_purchase(%L, 'Rua Um, 1, Lisboa', null, 1, 'pickup')$q$, pg_temp.id('P1')), 'não está mais ativo');
select pg_temp.check(jsonb_array_length(public.market_my_purchases()) = 2 and (public.market_my_purchases() -> 0 -> 'organization' ->> 'name') = 'A Tech', 'the buyer sees both orders');
reset role;
select pg_temp.check((select status = 'sold_out' and stock = 0 from public.market_items where id = pg_temp.id('P1')), 'sold out');
-- A digital purchase is delivered at once.
select pg_temp.act('S'); set local role authenticated;
select set_config('test.P4', (public.business_market_save_listing(pg_temp.id('OA'), null, pg_temp.product('Guide Two', 'OA', '{"is_digital": true, "stock": null, "price": 10}')) ->> 'id'), false);
select public.business_market_set_listing_status(pg_temp.id('OA'), pg_temp.id('P4'), 'active');
reset role;
select pg_temp.act('B'); set local role authenticated;
select set_config('test.O3', (public.process_market_purchase(pg_temp.id('P4')) ->> 'purchase_id'), false);
reset role;
select pg_temp.check((select status = 'delivered' and delivery_method = 'digital' and quantity = 1 from public.market_purchases where id = pg_temp.id('O3')), 'digital order delivered');

-- ── 8. The order pipeline in Business ──────────────────────────────────────────────────
select pg_temp.act('N'); set local role authenticated;
select pg_temp.check(jsonb_array_length(public.business_market_list_orders(pg_temp.id('OA'))) = 3, 'analyst lists the orders');
select pg_temp.check((public.business_market_list_orders(pg_temp.id('OA')) -> 0) ? 'shipping_address' = false, 'but never the address');
select pg_temp.check((public.business_market_get_order(pg_temp.id('OA'), pg_temp.id('O1'))) ? 'contact_phone' = false, 'nor the phone');
select pg_temp.expect_error(format($q$select public.business_market_set_order_status(%L, %L, 'processing')$q$, pg_temp.id('OA'), pg_temp.id('O1')), 'does not allow');
reset role;
select pg_temp.act('X'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_market_get_order(%L, %L)$q$, pg_temp.id('OX'), pg_temp.id('O1')), 'not found');
reset role;
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.business_market_get_order(pg_temp.id('OA'), pg_temp.id('O1')) ->> 'shipping_address') = 'Rua Um, 1, Lisboa', 'the sales manager reads the address');
select pg_temp.check(jsonb_array_length(public.business_market_get_order(pg_temp.id('OA'), pg_temp.id('O1')) -> 'events') = 1, 'the paid event is shown');
select pg_temp.expect_error(format($q$select public.business_market_set_order_status(%L, %L, 'delivered')$q$, pg_temp.id('OA'), pg_temp.id('O1')), 'order cannot change to that status');
select pg_temp.expect_error(format($q$select public.business_market_set_order_status(%L, %L, null)$q$, pg_temp.id('OA'), pg_temp.id('O1')), 'invalid status');
select pg_temp.check(jsonb_array_length(public.business_market_list_orders(pg_temp.id('OA'), null, 50, null, true)) = 2, 'open orders: the two physical ones');
select pg_temp.expect_error(format($q$select public.business_market_set_order_status(%L, %L, 'processing')$q$, pg_temp.id('OA'), pg_temp.id('O3')), 'order cannot change to that status');
select public.business_market_set_order_status(pg_temp.id('OA'), pg_temp.id('O1'), 'processing');
select pg_temp.expect_error(format($q$select public.business_market_set_order_status(%L, %L, 'shipped', null, '%s')$q$, pg_temp.id('OA'), pg_temp.id('O1'), repeat('t', 81)), 'tracking code must be 80');
select public.business_market_set_order_status(pg_temp.id('OA'), pg_temp.id('O1'), 'shipped', 'Left with CTT', 'RR123456789PT');
select pg_temp.check((public.business_market_get_order(pg_temp.id('OA'), pg_temp.id('O1')) ->> 'status') = 'shipped'
                 and (public.business_market_get_order(pg_temp.id('OA'), pg_temp.id('O1')) ->> 'tracking_code') = 'RR123456789PT', 'shipped with tracking');
select public.business_market_set_order_status(pg_temp.id('OA'), pg_temp.id('O1'), 'delivered');
select pg_temp.check(jsonb_array_length(public.business_market_get_order(pg_temp.id('OA'), pg_temp.id('O1')) -> 'events') = 4, 'every step recorded');
select public.business_market_add_order_note(pg_temp.id('OA'), pg_temp.id('O1'), 'Customer asked for an invoice.');
select pg_temp.expect_error(format($q$select public.business_market_add_order_note(%L, %L, '%s')$q$, pg_temp.id('OA'), pg_temp.id('O1'), repeat('n', 1001)), 'note must be 1000');
select pg_temp.check((select count(*) from jsonb_array_elements(public.business_market_get_order(pg_temp.id('OA'), pg_temp.id('O1')) -> 'events') e where e ->> 'kind' = 'note') = 1, 'note recorded');
-- Cancelling refunds the buyer from the owner's wallet and gives the stock back.
select public.business_market_set_order_status(pg_temp.id('OA'), pg_temp.id('O2'), 'cancelled', 'Damaged in the warehouse');
reset role;
select pg_temp.check((select balance = 40 and total_spent = 60 from public.market_wallets where id = pg_temp.id('B')), 'buyer refunded 25 (100 - 50 - 25 - 10 + 25)');
select pg_temp.check((select balance = 60 and total_earned = 60 from public.market_wallets where id = pg_temp.id('A')), 'owner debited 25 (75 earned - 25 + 10 digital)');
select pg_temp.check((select status = 'cancelled' and cancel_reason = 'Damaged in the warehouse' from public.market_purchases where id = pg_temp.id('O2')), 'cancelled with the reason');
select pg_temp.check((select status = 'active' and stock = 1 and sales_count = 2 from public.market_items where id = pg_temp.id('P1')), 'stock back, on sale again');
select pg_temp.check((select count(*) from public.notifications where user_id = pg_temp.id('B') and type = 'market_order') = 4, 'the buyer is told of each step');
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.market_my_purchases()) o where o ? 'cancel_reason'), 'the shop''s reason stays with the shop');
select pg_temp.check((select o ->> 'status' from jsonb_array_elements(public.market_my_purchases()) o where o ->> 'id' = pg_temp.id('O2')::text) = 'cancelled', 'the buyer sees the cancellation');
reset role;
-- A refund the owner's wallet cannot cover is refused, and nothing moves.
select pg_temp.act('B'); set local role authenticated;
select set_config('test.O4', (public.process_market_purchase(pg_temp.id('P1'), 'Rua Um, 1, Lisboa', null, 1, 'ship:PT') ->> 'purchase_id'), false);
reset role;
update public.market_wallets set balance = 0 where id = pg_temp.id('A');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_market_set_order_status(%L, %L, 'cancelled', 'x')$q$, pg_temp.id('OA'), pg_temp.id('O4')), 'cannot cover this refund');
reset role;
select pg_temp.check((select status = 'paid' from public.market_purchases where id = pg_temp.id('O4')) and (select balance = 15 from public.market_wallets where id = pg_temp.id('B')), 'nothing moved');
update public.market_wallets set balance = 60 where id = pg_temp.id('A');

-- ── 9. Summary, restock, the history ───────────────────────────────────────────────────
select pg_temp.act('S'); set local role authenticated;
select pg_temp.check((public.business_market_summary(pg_temp.id('OA')) -> 'orders' ->> 'cancelled')::int = 1
                 and (public.business_market_summary(pg_temp.id('OA')) -> 'orders' ->> 'delivered')::int = 2
                 and (public.business_market_summary(pg_temp.id('OA')) -> 'revenue' ->> 'total')::numeric = 85
                 and (public.business_market_summary(pg_temp.id('OA')) ->> 'to_fulfil')::int = 1
                 and (public.business_market_summary(pg_temp.id('OA')) -> 'listings' ->> 'active')::int = 1, 'the summary adds up');
select pg_temp.check(jsonb_array_length(public.business_market_summary(pg_temp.id('OA')) -> 'low_stock') = 1, 'low stock warns');
select pg_temp.check(jsonb_array_length(public.business_market_list_orders(pg_temp.id('OA'), 'paid')) = 1, 'orders filtered by status');
reset role;
-- Restocking a sold-out product puts it back on sale.
update public.market_items set status = 'sold_out', stock = 0 where id = pg_temp.id('P1');
select pg_temp.act('S'); set local role authenticated;
select public.business_market_save_listing(pg_temp.id('OA'), pg_temp.id('P1'), pg_temp.product('Phone One Pro', 'OA', '{"price": 25, "stock": 10}'));
select pg_temp.check((select status = 'active' and stock = 10 from public.market_items where id = pg_temp.id('P1')), 'restocked and on sale');
select public.business_market_save_listing(pg_temp.id('OA'), pg_temp.id('P1'), pg_temp.product('Phone One Pro', 'OA', '{"price": 25, "stock": 0}'));
reset role;
select pg_temp.check((select status = 'sold_out' from public.market_items where id = pg_temp.id('P1')), 'stock 0 takes it off sale');
-- The history cannot be rewritten, even by the database owner.
select pg_temp.expect_error('update public.market_order_events set note = ''edited'' where true', 'append-only');
select pg_temp.expect_error('delete from public.market_order_events where true', 'append-only');

-- ── 10. The catalogue map the client mirrors ───────────────────────────────────────────
select pg_temp.check(public.market_db_category('livros_ebooks') = 'guides' and public.market_db_category('outros') = 'apparel', 'sub-category map');
select pg_temp.check(public.market_subcategory_valid('outros') and not public.market_subcategory_valid('weapons'), 'sub-category list');

-- ── 11. The form's preset covers (20261008140000) ──────────────────────────────────────
select pg_temp.check(array_length(public.market_preset_images(), 1) = 6, 'six presets, the form''s six');
select pg_temp.check(public.market_image_allowed(pg_temp.id('OA'), 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=600')
                 and public.market_image_allowed(pg_temp.id('OA'), '/media/market-listings/' || pg_temp.id('OA')::text || '/' || gen_random_uuid()::text || '.webp')
                 and not public.market_image_allowed(pg_temp.id('OA'), '/media/market-listings/' || pg_temp.id('OX')::text || '/' || gen_random_uuid()::text || '.webp')
                 and not public.market_image_allowed(pg_temp.id('OA'), 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=601')
                 and not public.market_image_allowed(pg_temp.id('OA'), 'https://images.unsplash.com/')
                 and not public.market_image_allowed(pg_temp.id('OA'), null), 'a cover is the organization''s own upload or one of the presets, nothing else');
select pg_temp.act('S'); set local role authenticated;
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, null, pg_temp.product('Phone', 'OA', '{"image": "https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=1200"}'))$q$, pg_temp.id('OA')), 'upload the photo again');
select set_config('test.P5', (public.business_market_save_listing(pg_temp.id('OA'), null, pg_temp.product('Preset Phone', 'OA', '{"image": "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?q=80&w=600"}')) ->> 'id'), false);
select public.business_market_set_listing_status(pg_temp.id('OA'), pg_temp.id('P5'), 'active');
-- Another preset, or back to an upload, is accepted on an edit too; the upload rule is unchanged.
select public.business_market_save_listing(pg_temp.id('OA'), pg_temp.id('P5'), pg_temp.product('Preset Phone', 'OA', '{"image": "https://images.unsplash.com/photo-1549298916-b41d501d3772?q=80&w=600"}'));
select pg_temp.check((public.business_market_get_listing(pg_temp.id('OA'), pg_temp.id('P5')) ->> 'image') = 'https://images.unsplash.com/photo-1549298916-b41d501d3772?q=80&w=600', 'preset cover stored as sent');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, %L, pg_temp.product('Preset Phone', 'OX'))$q$, pg_temp.id('OA'), pg_temp.id('P5')), 'upload the photo again');
select public.business_market_save_listing(pg_temp.id('OA'), pg_temp.id('P5'), pg_temp.product('Preset Phone', 'OA'));
select pg_temp.check((public.business_market_get_listing(pg_temp.id('OA'), pg_temp.id('P5')) ->> 'image') like '/media/market-listings/%', 'back to an uploaded photo');
reset role;
select pg_temp.act('B'); set local role authenticated;
select pg_temp.check((select o ->> 'image' from jsonb_array_elements(public.market_browse() -> 'items') o where o ->> 'id' = pg_temp.id('P5')::text) like '/media/market-listings/%', 'the catalogue shows the product with its cover');
reset role;
-- The helpers are the RPC's alone: no API role may call them.
select pg_temp.check(not has_function_privilege('authenticated', 'public.market_image_allowed(uuid, text)', 'EXECUTE')
                 and not has_function_privilege('anon', 'public.market_preset_images()', 'EXECUTE'), 'the cover helpers are not executable by the API roles');
-- A picture the old form stored (neither an upload nor a preset) survives an edit that keeps it,
-- and is the only such value the edit may send.
insert into public.market_items (id, organization_id, created_by, seller_id, name, description, category, subcategory, currency, price, stock, image, status, condition, location_country, pickup_available)
values ('0d000000-0000-4000-8000-00000000000d', pg_temp.id('OA'), pg_temp.id('A'), pg_temp.id('A'), 'Legacy Phone', 'A product the old form listed, with the picture it had.',
        'art', 'telemoveis_tecnologia', 'E', 20, 3, 'https://legacy.example/x.jpg', 'active', 'new', 'PT', true);
select pg_temp.act('S'); set local role authenticated;
select public.business_market_save_listing(pg_temp.id('OA'), '0d000000-0000-4000-8000-00000000000d', pg_temp.product('Legacy Phone', 'OA', '{"image": "https://legacy.example/x.jpg"}'));
select pg_temp.check((public.business_market_get_listing(pg_temp.id('OA'), '0d000000-0000-4000-8000-00000000000d') ->> 'image') = 'https://legacy.example/x.jpg', 'the old picture survives an edit that keeps it');
select pg_temp.expect_error(format($q$select public.business_market_save_listing(%L, '0d000000-0000-4000-8000-00000000000d', pg_temp.product('Legacy Phone', 'OA', '{"image": "https://legacy.example/y.jpg"}'))$q$, pg_temp.id('OA')), 'upload the photo again');
reset role;

do $$ begin raise notice 'ALL MARKET TESTS PASSED'; end $$;
rollback;
