-- Mercado de Emigrantes: a product can be saved, the first saved product opens the "Carrinho"
-- collection in Guardados, and a listing carries what an emigrant selling into their home
-- country needs to say (owner, 2026-10-07).
--
-- Three additive changes, nothing dropped and nothing re-typed:
--
--   1. market_items gains the listing details: condition, brand, imported (and from where), where
--      the product is (country, city), pick-up in person, a local contact who hands it over, and
--      the shipping destinations (country, cost in coins, days) as a bounded, validated JSON list.
--      The purchase RPC is untouched: shipping is information the seller declares and the buyer
--      sees; the coins debited are still the listing price alone.
--   2. saved_items gains a `market_item_id` target ('market_item'), stated the way journeys and
--      Shorts were added: exactly one target column, and the one `item_type` names.
--   3. saved_collections gains `kind` ('custom' | 'cart'), one cart per person. `save_market_item`
--      saves the product and puts it in the cart in one call, creating the cart on the first
--      product (named by the caller in their language; the 20-collection cap still applies, the
--      cart is simply skipped when it is reached). The client reaches the cart as /saved/cart.
--
-- Starting point read from production on 2026-10-07 (pg_constraint, pg_policies, pg_trigger,
-- information_schema): market_items and saved_items hold table-level grants for authenticated,
-- so the new columns are readable and writable the moment they exist; the text-safety event
-- trigger re-attaches its validator to the new text columns by itself.

-- ── 1. the listing's details ──────────────────────────────────────────────────────────────

-- Each shipping destination: {"to": "PT", "price": 12.5, "days": 7}. `to` is ISO 3166-1
-- alpha-2, `price` is in coins like the listing price (the client converts from the listing's
-- currency the same way), `days` is the estimated delivery time. At most 12 destinations, each
-- country once, no other keys. IMMUTABLE so it can stand in a CHECK.
--
-- Written with CASE rather than AND/OR chains: SQL does not promise short-circuit evaluation, and
-- `jsonb_array_length` on an object or `::numeric` on a word would turn a bad payload into a type
-- error instead of a refusal (a check violation the client can name).
create or replace function public.market_shipping_options_valid(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 12 then false
    else
      not exists (
        select 1
        from jsonb_array_elements(p) as o
        where jsonb_typeof(o) <> 'object'
           or (case when jsonb_typeof(o) = 'object' then (select count(*) from jsonb_object_keys(o)) else 0 end) <> 3
           or coalesce(o ->> 'to', '') !~ '^[A-Z]{2}$'
           or jsonb_typeof(o -> 'to') is distinct from 'string'
           or jsonb_typeof(o -> 'price') is distinct from 'number'
           or (case when jsonb_typeof(o -> 'price') = 'number' then (o ->> 'price')::numeric else -1 end) < 0
           or (case when jsonb_typeof(o -> 'price') = 'number' then (o ->> 'price')::numeric else 0 end) > 1000000
           or jsonb_typeof(o -> 'days') is distinct from 'number'
           or (case when jsonb_typeof(o -> 'days') = 'number' then (o ->> 'days')::numeric else 0 end) not between 1 and 180
           or (case when jsonb_typeof(o -> 'days') = 'number'
                 then (o ->> 'days')::numeric <> floor((o ->> 'days')::numeric)
                 else true end)
      )
      and (select count(distinct e ->> 'to') from jsonb_array_elements(p) as e) = jsonb_array_length(p)
  end;
$$;

-- A CHECK constraint runs with the privileges of whoever writes the row, so the API role that
-- inserts and updates listings must be able to run the validator (it is pure and immutable).
revoke all on function public.market_shipping_options_valid(jsonb) from public, anon;
grant execute on function public.market_shipping_options_valid(jsonb) to authenticated;

alter table public.market_items
  add column if not exists condition text not null default 'new',
  add column if not exists brand text,
  add column if not exists is_imported boolean not null default false,
  add column if not exists imported_from text,
  add column if not exists location_country text,
  add column if not exists location_city text,
  add column if not exists pickup_available boolean not null default false,
  add column if not exists local_contact boolean not null default false,
  add column if not exists shipping_options jsonb not null default '[]'::jsonb;

-- Re-runnable: each constraint is dropped first, as the saved_items block below does.
alter table public.market_items
  drop constraint if exists market_items_condition_check,
  drop constraint if exists market_items_brand_check,
  drop constraint if exists market_items_imported_from_check,
  drop constraint if exists market_items_location_country_check,
  drop constraint if exists market_items_location_city_check,
  drop constraint if exists market_items_shipping_options_check,
  drop constraint if exists market_items_digital_delivery_check;

alter table public.market_items
  add constraint market_items_condition_check
    check (condition in ('new', 'like_new', 'used', 'refurbished')),
  add constraint market_items_brand_check
    check (brand is null or char_length(brand) between 1 and 60),
  add constraint market_items_imported_from_check
    check (imported_from is null or (is_imported and imported_from ~ '^[A-Z]{2}$')),
  add constraint market_items_location_country_check
    check (location_country is null or location_country ~ '^[A-Z]{2}$'),
  add constraint market_items_location_city_check
    check (location_city is null or char_length(location_city) between 1 and 80),
  add constraint market_items_shipping_options_check
    check (public.market_shipping_options_valid(shipping_options)),
  -- A digital product has nothing to ship, collect or hand over.
  add constraint market_items_digital_delivery_check
    check (not is_digital or (shipping_options = '[]'::jsonb and not pickup_available and not local_contact));

-- ── 2. a product in Guardados ─────────────────────────────────────────────────────────────

alter table public.saved_items
  add column if not exists market_item_id uuid references public.market_items(id) on delete cascade;

-- One save per person per product, and the index the cascade from market_items needs.
create unique index if not exists idx_unique_user_market_item
  on public.saved_items (user_id, market_item_id) where market_item_id is not null;
create index if not exists idx_saved_items_market_item_id
  on public.saved_items (market_item_id) where market_item_id is not null;

alter table public.saved_items drop constraint if exists saved_items_item_type_check;
alter table public.saved_items drop constraint if exists single_item_check;

alter table public.saved_items
  add constraint saved_items_item_type_check
    check (item_type in ('post', 'job', 'accommodation', 'message', 'direct_message', 'short', 'journey', 'market_item')),
  add constraint single_item_check check (
    (post_id is not null)::int
    + (job_id is not null)::int
    + (accommodation_id is not null)::int
    + (message_id is not null)::int
    + (direct_message_id is not null)::int
    + (short_id is not null)::int
    + (journey_id is not null)::int
    + (market_item_id is not null)::int = 1
    and case item_type
      when 'post' then post_id is not null
      when 'job' then job_id is not null
      when 'accommodation' then accommodation_id is not null
      when 'message' then message_id is not null
      when 'direct_message' then direct_message_id is not null
      when 'short' then short_id is not null
      when 'journey' then journey_id is not null
      when 'market_item' then market_item_id is not null
      else false
    end
  );

-- ── 3. the cart ───────────────────────────────────────────────────────────────────────────

alter table public.saved_collections
  add column if not exists kind text not null default 'custom';

alter table public.saved_collections drop constraint if exists saved_collections_kind_check;
alter table public.saved_collections
  add constraint saved_collections_kind_check check (kind in ('custom', 'cart'));

-- One cart per person. `kind` is not in the UPDATE grant (name and cover only), so a cart
-- stays a cart and a custom collection cannot be turned into one.
create unique index if not exists saved_collections_user_cart_key
  on public.saved_collections (user_id) where kind = 'cart';

-- The grid read model now says which collection is the cart, and lists it first. The return
-- type changes, so the function is dropped and re-created rather than replaced.
drop function if exists public.list_saved_collections();

create function public.list_saved_collections()
returns table (
  id uuid,
  name text,
  kind text,
  cover_saved_item_id uuid,
  item_count integer,
  preview_saved_item_ids uuid[],
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    c.id,
    c.name,
    c.kind,
    c.cover_saved_item_id,
    (select count(*)::integer from public.saved_collection_items i where i.collection_id = c.id),
    array(
      select i.saved_item_id
      from public.saved_collection_items i
      where i.collection_id = c.id
      order by i.added_at desc, i.saved_item_id
      limit 4
    ),
    c.created_at,
    c.updated_at
  from public.saved_collections c
  where c.user_id = (select auth.uid())
  order by (c.kind = 'cart') desc, c.created_at asc, c.id asc;
$$;

revoke all on function public.list_saved_collections() from public, anon;
grant execute on function public.list_saved_collections() to authenticated;

-- Save a product and put it in the cart, in one round trip. SECURITY INVOKER: RLS and the
-- compliance lock apply exactly as they do to a direct write; the collection triggers (the
-- 20 cap under its lock, the owner check on a membership) run unchanged.
--
-- `p_cart_name` is what the caller's language calls the cart ("Carrinho", "Cart", …); it is
-- used only when the cart does not exist yet. A name the person already gave a collection of
-- their own gets the first free " N" so the cart can still be created; the cap raises
-- SAVED_COLLECTIONS_LIMIT, which is caught: the product is saved either way, and the answer says
-- whether a cart holds it (`collection_id` is null only at the cap).
create or replace function public.save_market_item(p_item_id uuid, p_cart_name text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_saved uuid;
  v_cart uuid;
  v_name text := btrim(regexp_replace(coalesce(p_cart_name, ''), '\s+', ' ', 'g'));
  v_candidate text;
begin
  if v_user is null then
    raise exception 'SAVED_COLLECTION_FORBIDDEN' using errcode = '42501';
  end if;
  if p_item_id is null then
    raise exception 'MARKET_ITEM_REQUIRED' using errcode = '22023';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 40 then
    v_name := 'Carrinho';
  end if;

  insert into public.saved_items (user_id, item_type, market_item_id)
  values (v_user, 'market_item', p_item_id)
  on conflict (user_id, market_item_id) where market_item_id is not null do nothing;

  select s.id into v_saved
    from public.saved_items s
   where s.user_id = v_user and s.market_item_id = p_item_id;
  if v_saved is null then
    raise exception 'SAVED_ITEM_MISSING' using errcode = 'P0002';
  end if;

  select c.id into v_cart
    from public.saved_collections c
   where c.user_id = v_user and c.kind = 'cart';

  if v_cart is null then
    -- The caller's word, or the first free "<word> N": a person holds at most 20 collections,
    -- so one of these 21 candidates is always free (37 + 1 + 2 characters stays within 40).
    v_candidate := v_name;
    for i in 2 .. 21 loop
      exit when not exists (
        select 1 from public.saved_collections c
         where c.user_id = v_user and lower(c.name) = lower(v_candidate)
      );
      v_candidate := left(v_name, 37) || ' ' || i;
    end loop;
    begin
      insert into public.saved_collections (user_id, name, kind)
      values (v_user, v_candidate, 'cart')
      returning id into v_cart;
    exception
      when unique_violation then
        -- Another request of the same person created the cart first: use theirs. Anything
        -- else is a real collision and is reported, never swallowed.
        select c.id into v_cart
          from public.saved_collections c
         where c.user_id = v_user and c.kind = 'cart';
        if v_cart is null then
          raise;
        end if;
      when sqlstate 'P0001' then
        -- The 20-collection cap: the product stays saved, the cart is not created.
        v_cart := null;
    end;
  end if;

  if v_cart is not null then
    insert into public.saved_collection_items (collection_id, saved_item_id, user_id)
    values (v_cart, v_saved, v_user)
    on conflict (collection_id, saved_item_id) do nothing;
  end if;

  return jsonb_build_object('saved_item_id', v_saved, 'collection_id', v_cart);
end;
$$;

revoke all on function public.save_market_item(uuid, text) from public, anon;
grant execute on function public.save_market_item(uuid, text) to authenticated;

notify pgrst, 'reload schema';
