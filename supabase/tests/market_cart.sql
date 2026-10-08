-- Market listing details and the cart (migration 20261007160000).
-- Runs inside one transaction that is rolled back; ends with the PASSED notice the runner greps for.
-- Impersonates people the way PostgREST does (set local role authenticated + request.jwt.claims).
begin;

-- Two people and one listing each. Written as postgres: the fixtures, not the rules under test.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000b2');
insert into public.profiles (id, full_name) values
  ('00000000-0000-0000-0000-0000000000b1', 'Ana Vendedora'),
  ('00000000-0000-0000-0000-0000000000b2', 'Bruno Comprador');
insert into public.market_items (id, seller_id, name, description, category, image, price) values
  ('00000000-0000-0000-0000-00000000c001', '00000000-0000-0000-0000-0000000000b1', 'Ténis novos', 'Ténis novos, nunca usados.', 'apparel', 'https://immitrip.com/x.jpg', 45.0),
  ('00000000-0000-0000-0000-00000000c002', '00000000-0000-0000-0000-0000000000b1', 'Telemóvel', 'Telemóvel importado.', 'art', 'https://immitrip.com/y.jpg', 120.0);

-- ── 1. the listing's details: every rule the sell form mirrors ────────────────────────────
do $$
begin
  -- The existing row took the defaults.
  if (select condition from public.market_items where id = '00000000-0000-0000-0000-00000000c001') <> 'new'
     or (select shipping_options from public.market_items where id = '00000000-0000-0000-0000-00000000c001') <> '[]'::jsonb then
    raise exception 'defaults were not applied to the existing listing';
  end if;

  -- A valid shipping list: two destinations, one free.
  update public.market_items
     set shipping_options = '[{"to":"PT","price":12.5,"days":7},{"to":"AO","price":0,"days":21}]'::jsonb,
         condition = 'like_new', brand = 'Nike', is_imported = true, imported_from = 'PT',
         location_country = 'AO', location_city = 'Luanda', pickup_available = true, local_contact = true
   where id = '00000000-0000-0000-0000-00000000c001';

  -- Each rule, one at a time.
  begin
    update public.market_items set shipping_options = '{"to":"PT"}'::jsonb where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'an object instead of a list was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set shipping_options = '[{"to":"pt","price":1,"days":3}]'::jsonb where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'a lowercase country code was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set shipping_options = '[{"to":"PT","price":-1,"days":3}]'::jsonb where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'a negative shipping price was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set shipping_options = '[{"to":"PT","price":1,"days":0}]'::jsonb where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'zero days was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set shipping_options = '[{"to":"PT","price":1,"days":181}]'::jsonb where id = '00000000-0000-0000-0000-00000000c001';
    raise exception '181 days was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set shipping_options = '[{"to":"PT","price":1,"days":2.5}]'::jsonb where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'a fractional day count was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set shipping_options = '[{"to":"PT","price":"12","days":3}]'::jsonb where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'a price written as text was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set shipping_options = '[{"to":"PT","price":1,"days":3,"note":"x"}]'::jsonb where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'an extra key was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set shipping_options = '[{"to":"PT","price":1,"days":3},{"to":"PT","price":2,"days":4}]'::jsonb where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'the same country twice was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set shipping_options = (
      select jsonb_agg(jsonb_build_object('to', chr(65 + i) || 'A', 'price', 1, 'days', 3)) from generate_series(0, 12) i
    ) where id = '00000000-0000-0000-0000-00000000c001';
    raise exception '13 destinations were accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set condition = 'broken' where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'an unknown condition was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set is_imported = false where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'imported_from without is_imported was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set location_country = 'Portugal' where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'a country name instead of a code was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set brand = repeat('x', 61) where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'a 61-character brand was accepted';
  exception when check_violation then null; end;
  begin
    update public.market_items set is_digital = true where id = '00000000-0000-0000-0000-00000000c001';
    raise exception 'a digital product with delivery options was accepted';
  exception when check_violation then null; end;

  -- A digital product with nothing to deliver is fine.
  update public.market_items set is_digital = true, shipping_options = '[]'::jsonb, pickup_available = false, local_contact = false
   where id = '00000000-0000-0000-0000-00000000c002';
end;
$$;

-- The validator runs inside a CHECK, i.e. with the writer's privileges: the API role must be able
-- to run it (anon has no business with it); the RPC is for signed-in people only.
do $$
begin
  if has_function_privilege('anon', 'public.market_shipping_options_valid(jsonb)', 'execute') then
    raise exception 'market_shipping_options_valid must not be executable by anon';
  end if;
  if not has_function_privilege('authenticated', 'public.market_shipping_options_valid(jsonb)', 'execute') then
    raise exception 'authenticated must be able to run the validator, or no listing can be written';
  end if;
  if has_function_privilege('anon', 'public.save_market_item(uuid, text)', 'execute') then
    raise exception 'anon must not run save_market_item';
  end if;
  if not has_function_privilege('authenticated', 'public.save_market_item(uuid, text)', 'execute') then
    raise exception 'authenticated must run save_market_item';
  end if;
  if (select prosecdef from pg_proc where proname = 'save_market_item') then
    raise exception 'save_market_item must be SECURITY INVOKER (RLS and the compliance lock must apply)';
  end if;
end;
$$;

-- ── 1b. the seller writes through the API role: the CHECK runs with their privileges ─────
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
do $$
declare
  v_old uuid;
  v_new uuid;
begin
  -- The sell form deployed before this migration (its column set) still inserts.
  insert into public.market_items (name, price, category, description, image, seller_id, is_digital, status)
  values ('Guia antigo', 12.5, 'guides', E'Guia em PDF.\n\n[cat:livros_ebooks][cur:E]', 'https://immitrip.com/g.jpg',
          '00000000-0000-0000-0000-0000000000b1', true, 'active')
  returning id into v_old;
  -- The new sell form inserts every detail, shipping included.
  insert into public.market_items (name, price, category, description, image, seller_id, is_digital, status,
    condition, brand, is_imported, imported_from, location_country, location_city, pickup_available, local_contact, shipping_options)
  values ('Sapatilhas', 450, 'apparel', E'Novas.\n\n[cat:tenis_sapatilhas][cur:EUR]', 'https://immitrip.com/s.jpg',
          '00000000-0000-0000-0000-0000000000b1', false, 'active',
          'new', 'Nike', true, 'PT', 'AO', 'Luanda', true, false, '[{"to":"AO","price":50,"days":10}]'::jsonb)
  returning id into v_new;
  -- Their own listing can still be updated.
  update public.market_items set status = 'inactive' where id = v_new;
  if (select status from public.market_items where id = v_new) <> 'inactive' then
    raise exception 'the seller could not update their own listing';
  end if;
  -- A bad shipping list is refused as a check violation, not as a missing privilege.
  begin
    update public.market_items set shipping_options = '[{"to":"ao","price":1,"days":3}]'::jsonb where id = v_new;
    raise exception 'a bad shipping list was accepted through the API role';
  exception when check_violation then null; end;
  delete from public.market_items where id in (v_old, v_new);
end;
$$;
reset role;

-- ── 2. a product in Guardados ─────────────────────────────────────────────────────────────
do $$
begin
  -- The row rules: exactly one target, and the one item_type names.
  begin
    insert into public.saved_items (user_id, item_type, market_item_id, post_id)
    values ('00000000-0000-0000-0000-0000000000b2', 'market_item', '00000000-0000-0000-0000-00000000c001', gen_random_uuid());
    raise exception 'two targets on one row were accepted';
  exception when check_violation then null; end;
  begin
    insert into public.saved_items (user_id, item_type, market_item_id)
    values ('00000000-0000-0000-0000-0000000000b2', 'post', '00000000-0000-0000-0000-00000000c001');
    raise exception 'item_type post with a market target was accepted';
  exception when check_violation then null; end;
  begin
    insert into public.saved_items (user_id, item_type, market_item_id)
    values ('00000000-0000-0000-0000-0000000000b2', 'market_item', gen_random_uuid());
    raise exception 'a product that does not exist was accepted';
  exception when foreign_key_violation then null; end;
end;
$$;

-- ── 3. the cart, as the buyer ─────────────────────────────────────────────────────────────
-- Both settings: the shim's auth.uid() reads request.jwt.claim.sub, production's reads the claims.
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';

do $$
declare
  r jsonb;
  v_cart uuid;
  v_saved uuid;
begin
  -- An older custom collection exists, so "the cart is listed first" is a real assertion below.
  insert into public.saved_collections (name) values ('Viagens');

  -- The first product saved creates the cart, named in the caller's language, and holds it.
  r := public.save_market_item('00000000-0000-0000-0000-00000000c001', '  Carrinho  ');
  v_saved := (r ->> 'saved_item_id')::uuid;
  v_cart := (r ->> 'collection_id')::uuid;
  if v_saved is null or v_cart is null then
    raise exception 'first save did not return both ids: %', r;
  end if;
  if (select count(*) from public.saved_collections where kind = 'cart') <> 1 then
    raise exception 'exactly one cart expected';
  end if;
  if (select name from public.saved_collections where id = v_cart) <> 'Carrinho' then
    raise exception 'the cart was not named by the caller (whitespace collapsed)';
  end if;
  if not exists (select 1 from public.saved_collection_items where collection_id = v_cart and saved_item_id = v_saved) then
    raise exception 'the product is not in the cart';
  end if;

  -- Saving the same product again is idempotent: same row, same cart, still one membership.
  r := public.save_market_item('00000000-0000-0000-0000-00000000c001', 'Carrinho');
  if (r ->> 'saved_item_id')::uuid <> v_saved or (r ->> 'collection_id')::uuid <> v_cart then
    raise exception 'a second save changed the ids';
  end if;
  if (select count(*) from public.saved_items where item_type = 'market_item') <> 1 then
    raise exception 'a second save duplicated the saved row';
  end if;

  -- A second product goes into the same cart; a different name is ignored (the cart exists).
  r := public.save_market_item('00000000-0000-0000-0000-00000000c002', 'Cart');
  if (r ->> 'collection_id')::uuid <> v_cart then
    raise exception 'the second product did not go into the existing cart';
  end if;
  if (select count(*) from public.saved_collection_items where collection_id = v_cart) <> 2 then
    raise exception 'the cart should hold two products';
  end if;

  -- The grid read model lists the cart first (ahead of the older "Viagens") and says what it is.
  if (select count(*) from public.list_saved_collections()) <> 2
     or (select kind from public.list_saved_collections() limit 1) <> 'cart' then
    raise exception 'list_saved_collections must list the cart first';
  end if;
  if (select item_count from public.list_saved_collections() where id = v_cart) <> 2 then
    raise exception 'list_saved_collections counts the cart wrong';
  end if;

  -- Un-saving takes the product out of the cart with it (the FK cascade).
  delete from public.saved_items where market_item_id = '00000000-0000-0000-0000-00000000c002';
  if (select count(*) from public.saved_collection_items where collection_id = v_cart) <> 1 then
    raise exception 'un-saving did not remove the cart membership';
  end if;

  -- The cart cannot be turned into a custom collection, nor a custom one into a cart: the
  -- UPDATE grant covers name and cover only.
  begin
    update public.saved_collections set kind = 'custom' where id = v_cart;
    raise exception 'kind could be changed through the API role';
  exception when insufficient_privilege then null; end;

  -- A second cart cannot be created by hand.
  begin
    insert into public.saved_collections (name, kind) values ('Outro carrinho', 'cart');
    raise exception 'a second cart was accepted';
  exception when unique_violation then null; end;

  -- A name already in use: the cart still gets created, with " 2".
  delete from public.saved_collections where id = v_cart;
  insert into public.saved_collections (name) values ('Carrinho');
  r := public.save_market_item('00000000-0000-0000-0000-00000000c001', 'Carrinho');
  v_cart := (r ->> 'collection_id')::uuid;
  if v_cart is null or (select name from public.saved_collections where id = v_cart) <> 'Carrinho 2' then
    raise exception 'a taken name should give the cart the name with " 2"';
  end if;
  delete from public.saved_collections;

  -- Both "Carrinho" and "carrinho 2" taken: the cart becomes "Carrinho 3", never silently skipped.
  insert into public.saved_collections (name) values ('Carrinho'), ('carrinho 2');
  r := public.save_market_item('00000000-0000-0000-0000-00000000c001', 'Carrinho');
  v_cart := (r ->> 'collection_id')::uuid;
  if v_cart is null or (select name from public.saved_collections where id = v_cart) <> 'Carrinho 3' then
    raise exception 'two taken names should give the cart the name with " 3": %', r;
  end if;
  delete from public.saved_collections;

  -- At the 20-collection cap the product is still saved; the cart is simply not created.
  delete from public.saved_items where item_type = 'market_item';
  for i in 1 .. 20 loop
    insert into public.saved_collections (name) values ('Coleção ' || i);
  end loop;
  r := public.save_market_item('00000000-0000-0000-0000-00000000c001', 'Carrinho');
  if (r ->> 'saved_item_id') is null or (r ->> 'collection_id') is not null then
    raise exception 'at the cap the product must be saved and the cart skipped: %', r;
  end if;
  if (select count(*) from public.saved_collections) <> 20 then
    raise exception 'the cap was crossed';
  end if;
end;
$$;

-- A pending compliance demand locks the save: the restrictive policies refuse the very first
-- insert, as they do for every other write of a locked account.
set local test.pending_compliance = 'true';
do $$
begin
  begin
    perform public.save_market_item('00000000-0000-0000-0000-00000000c002', 'Carrinho');
    raise exception 'a locked account could save a product';
  exception when insufficient_privilege then null; end;
end;
$$;
set local test.pending_compliance = '';

-- ── 4. isolation: another person sees none of it ──────────────────────────────────────────
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}';
do $$
begin
  if (select count(*) from public.saved_items) <> 0 or (select count(*) from public.list_saved_collections()) <> 0 then
    raise exception 'the seller can see the buyer''s saved items or collections';
  end if;
  -- Their own first save creates their own cart.
  if (public.save_market_item('00000000-0000-0000-0000-00000000c002', 'Carrinho') ->> 'collection_id') is null then
    raise exception 'the seller could not create their own cart';
  end if;
end;
$$;

-- Signed out, nothing works.
reset role;
set local request.jwt.claim.sub = '';
set local request.jwt.claims = '';
set local role anon;
do $$
begin
  begin
    perform public.save_market_item('00000000-0000-0000-0000-00000000c001', 'Carrinho');
    raise exception 'anon could call save_market_item';
  exception when insufficient_privilege then null; end;
end;
$$;

reset role;
do $$ begin raise notice 'ALL MARKET CART TESTS PASSED'; end $$;
rollback;
