-- HIMMIH BUY becomes a product of HIMMIH Business (owner, 2026-10-08): a product is listed by an
-- ORGANIZATION, exactly as a job is, and sold on immitrip.com. The organization manages its shop
-- (products, stock, orders, revenue) on business.immitrip.com; the social app only reads a light
-- catalogue and buys. Nothing of the shop's weight stays on the social platform.
--
-- What changes, in order:
--   1. The switch `business.market.enabled`, the role SALES_MANAGER and the permissions
--      market.read / market.manage (business_role_allows is the single source; the UI mirrors it).
--   2. market_items: organization_id, created_by, a real `subcategory` and `currency` (the
--      "[cat:…][cur:…]" suffix the old form hid in the description is read back once and dropped),
--      `stock` (null = not counted), `published_at`, and the status vocabulary
--      draft | active | paused | sold_out | archived. The API role can no longer write the table:
--      every write is a Business RPC that checks the member's role in THAT organization. A listing
--      the old form created is handed to its seller's organization when the seller owns exactly
--      one; anything else is archived (it keeps its purchase history, it is simply not for sale).
--   3. market_purchases: organization_id, quantity, unit_price, the delivery the buyer chose, a
--      tracking code and the order pipeline paid → processing → shipped → delivered, or cancelled
--      (refunded). Every change is an immutable row of market_order_events.
--   4. The Business API (business_market_*): summary, listings, save, status, orders, order status
--      with refund, notes, the upload gate for photos — all SECURITY DEFINER, all behind
--      business_market_require, all audited.
--   5. The social API: market_browse / market_items_by_ids / market_get_item (one call, the
--      organization's name and verification inside), market_my_purchases, and
--      process_market_purchase rewritten for quantity, stock, the organization and the pipeline.
--      The coins reach the wallet of the organization's OWNER, the member who answers for it.
--   6. Search: a listing's text carries its organization's name; a renamed organization
--      re-projects its listings.
--
-- Read from production on 2026-10-08 before writing this: one listing (its seller owns exactly
-- one organization), one completed purchase, 28 wallets; the policies, grants, constraints and
-- triggers of both tables (see the comments beside each statement).

-- ---------------------------------------------------------------------------
-- 1. Switch, role, permissions
-- ---------------------------------------------------------------------------

-- Every product switch is born OFF and turned on as an approved launch step (Administração →
-- Definições, audited), as Talent and Partners were. Until then the catalogue on immitrip.com
-- answers "coming soon" and the shop in Business is closed.
insert into public.business_settings (key, value, is_public, description) values
  ('business.market.enabled', 'false', true, 'HIMMIH BUY: organizations list products in Business; the market on immitrip.com reads them.')
on conflict (key) do nothing;

-- SALES_MANAGER: runs the shop (products, stock, orders) without being an administrator.
alter table public.organization_members drop constraint if exists organization_members_role_check;
alter table public.organization_members add constraint organization_members_role_check
  check (role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'));
alter table public.organization_invitations drop constraint if exists organization_invitations_role_check;
alter table public.organization_invitations add constraint organization_invitations_role_check
  check (role in ('ADMIN', 'RECRUITER', 'HIRING_MANAGER', 'PARTNER_MANAGER', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST', 'MEMBER'));

-- The two functions that accept a role by name list the roles inline. Patched in place
-- (read, substitute, assert) rather than re-typed, so whatever else they do stays as it is.
do $patch_roles$
declare
  v_def text;
  v_fn text;
  v_old constant text := '''PARTNER_MANAGER'', ''BILLING_MANAGER''';
  v_new constant text := '''PARTNER_MANAGER'', ''SALES_MANAGER'', ''BILLING_MANAGER''';
begin
  foreach v_fn in array array['business_invite_member', 'business_set_member_role'] loop
    select pg_get_functiondef(p.oid) into strict v_def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_fn
       and pg_get_function_identity_arguments(p.oid) in ('p_org_id uuid, p_email text, p_role text', 'p_org_id uuid, p_user_id uuid, p_role text');
    if position(v_new in v_def) > 0 then
      continue;
    end if;
    if position(v_old in v_def) = 0 then
      raise exception '% does not list the roles where expected, refusing a no-op patch', v_fn;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end;
$patch_roles$;

create or replace function public.business_role_allows(p_role text, p_perm text)
returns boolean language sql immutable
set search_path = pg_catalog
as $$
  select case p_perm
    when 'org.read'            then p_role is not null
    when 'members.read'        then p_role is not null
    when 'org.manage'          then p_role in ('OWNER', 'ADMIN')
    when 'org.close'           then p_role = 'OWNER'
    when 'members.manage'      then p_role in ('OWNER', 'ADMIN')
    when 'taxid.reveal'        then p_role in ('OWNER', 'ADMIN')
    when 'taxid.manage'        then p_role = 'OWNER'
    when 'verification.manage' then p_role in ('OWNER', 'ADMIN')
    when 'audit.read'          then p_role in ('OWNER', 'ADMIN')
    when 'talent.read'         then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    when 'talent.manage'       then p_role in ('OWNER', 'ADMIN', 'RECRUITER')
    when 'talent.review'       then p_role in ('OWNER', 'ADMIN', 'RECRUITER', 'HIRING_MANAGER')
    when 'partners.read'       then p_role in ('OWNER', 'ADMIN', 'PARTNER_MANAGER', 'ANALYST')
    when 'partners.manage'     then p_role in ('OWNER', 'ADMIN', 'PARTNER_MANAGER')
    when 'billing.read'        then p_role in ('OWNER', 'ADMIN', 'BILLING_MANAGER')
    when 'analytics.read'      then p_role in ('OWNER', 'ADMIN', 'ANALYST')
    when 'ads.link'            then p_role in ('OWNER', 'ADMIN')
    when 'market.read'         then p_role in ('OWNER', 'ADMIN', 'SALES_MANAGER', 'BILLING_MANAGER', 'ANALYST')
    when 'market.manage'       then p_role in ('OWNER', 'ADMIN', 'SALES_MANAGER')
    else false
  end;
$$;

/** Every HIMMIH BUY write and read in Business passes here: Business open, member, role, switch, account. */
create or replace function public.business_market_require(p_org_id uuid, p_perm text)
returns text language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, p_perm);
begin
  if not (public.business_flag('business.market.enabled') or public.business_is_staff()) then
    raise exception 'business: HIMMIH BUY is not open yet' using errcode = '42501';
  end if;
  if public.business_account_blocked(auth.uid()) then
    raise exception 'business: this account cannot use HIMMIH Business' using errcode = '42501';
  end if;
  return v_role;
end;
$$;

revoke all on function public.business_market_require(uuid, text) from public, anon, authenticated;

/** The member who answers for the organization's sales: its owner. The coins of a sale reach that wallet. */
create or replace function public.market_org_owner(p_org_id uuid)
returns uuid language sql stable security definer
set search_path = pg_catalog, public
as $$
  select m.user_id from public.organization_members m
   where m.organization_id = p_org_id and m.role = 'OWNER'
   order by m.created_at, m.user_id
   limit 1;
$$;

revoke all on function public.market_org_owner(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. market_items: owned by an organization
-- ---------------------------------------------------------------------------

/** The sub-categories the shop offers (the client's MARKET_CATEGORIES, src/market/vocabulary.ts). */
create or replace function public.market_subcategory_valid(p text)
returns boolean language sql immutable
set search_path = ''
as $$
  select p in (
    'tenis_sapatilhas', 'telemoveis_tecnologia', 'moda_masculina', 'moda_feminina', 'relogios_acessorios',
    'computadores_tablets', 'eletrodomesticos_cozinha', 'perfumes_cosmeticos', 'saude_suplementos', 'desporto_fitness',
    'consolas_jogos', 'joias_bijuteria', 'livros_ebooks', 'casa_jardim_decoracao', 'malas_mochilas',
    'calcado_feminino', 'auscultadores_colunas', 'brinquedos_hobbies', 'animais_estimacao', 'ferramentas_bricolage',
    'camaras_fotografia', 'acessorios_carros', 'oculos_acessorios', 'bebes_criancas', 'outros'
  );
$$;

/** The coarse column the table has always checked, from the sub-category (the same map as the client). */
create or replace function public.market_db_category(p_subcategory text)
returns text language sql immutable
set search_path = ''
as $$
  select case p_subcategory
    when 'tenis_sapatilhas' then 'apparel'        when 'telemoveis_tecnologia' then 'art'
    when 'moda_masculina' then 'guides'           when 'moda_feminina' then 'services'
    when 'relogios_acessorios' then 'gastronomy'  when 'computadores_tablets' then 'art'
    when 'eletrodomesticos_cozinha' then 'gastronomy' when 'perfumes_cosmeticos' then 'services'
    when 'saude_suplementos' then 'services'      when 'desporto_fitness' then 'apparel'
    when 'consolas_jogos' then 'art'              when 'joias_bijuteria' then 'guides'
    when 'livros_ebooks' then 'guides'            when 'casa_jardim_decoracao' then 'gastronomy'
    when 'malas_mochilas' then 'apparel'          when 'calcado_feminino' then 'apparel'
    when 'auscultadores_colunas' then 'art'       when 'brinquedos_hobbies' then 'art'
    when 'animais_estimacao' then 'gastronomy'    when 'ferramentas_bricolage' then 'services'
    when 'camaras_fotografia' then 'art'          when 'acessorios_carros' then 'services'
    when 'oculos_acessorios' then 'apparel'       when 'bebes_criancas' then 'guides'
    else 'apparel'
  end;
$$;

-- A CHECK runs with the privileges of the role writing the row; the API role keeps EXECUTE on the
-- validators even though it no longer writes the table (the lesson of 20261007160000).
revoke all on function public.market_subcategory_valid(text) from public, anon;
revoke all on function public.market_db_category(text) from public, anon;
grant execute on function public.market_subcategory_valid(text) to authenticated;
grant execute on function public.market_db_category(text) to authenticated;

alter table public.market_items
  add column if not exists organization_id uuid references public.organizations(id) on delete cascade,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists subcategory text,
  add column if not exists currency text not null default 'E',
  add column if not exists stock integer,
  add column if not exists published_at timestamptz;

-- The sub-category and currency the old form appended to the description, read back once.
update public.market_items
   set subcategory = case when public.market_subcategory_valid(substring(description from '\[cat:([a-z_]+)\]'))
                          then substring(description from '\[cat:([a-z_]+)\]') end,
       currency = coalesce(substring(description from '\[cur:([A-Z]{1,3})\]'), 'E'),
       description = case when char_length(regexp_replace(description, '\s*(\[cat:[a-z_]+\])?(\[cur:[A-Z]+\])?\s*$', '')) >= 10
                          then regexp_replace(description, '\s*(\[cat:[a-z_]+\])?(\[cur:[A-Z]+\])?\s*$', '')
                          else description end
 where description ~ '\[(cat|cur):';

update public.market_items
   set subcategory = case category
     when 'apparel' then 'tenis_sapatilhas'
     when 'art' then 'telemoveis_tecnologia'
     when 'guides' then 'moda_masculina'
     when 'services' then 'moda_feminina'
     when 'gastronomy' then 'relogios_acessorios'
     else 'outros' end
 where subcategory is null;

alter table public.market_items alter column subcategory set not null;

-- The status vocabulary: 'inactive' was the old form's "hidden"; it is archived now. The old
-- constraint goes first — it would refuse the new words while the rows are being moved.
alter table public.market_items drop constraint if exists market_items_status_check;
update public.market_items set status = 'archived' where status = 'inactive';
alter table public.market_items add constraint market_items_status_check
  check (status in ('draft', 'active', 'paused', 'sold_out', 'archived'));

-- A listing the old form created goes to its seller's organization when the seller owns exactly
-- one active organization; the rest are archived (their purchase history stays).
update public.market_items m
   set organization_id = x.organization_id, created_by = m.seller_id
  from (
    select om.user_id, min(om.organization_id::text)::uuid as organization_id
      from public.organization_members om
      join public.organizations o on o.id = om.organization_id
     where om.role = 'OWNER' and o.status = 'active'
     group by om.user_id
    having count(*) = 1
  ) x
 where x.user_id = m.seller_id and m.organization_id is null;

update public.market_items set status = 'archived' where organization_id is null and status <> 'archived';
-- Only a verified organization sells (the rule every read path applies below): a listing adopted by
-- an organization HIMMIH has not checked waits, paused, until it is.
update public.market_items m
   set status = 'paused'
  from public.organizations o
 where o.id = m.organization_id and m.status = 'active' and o.verification_status <> 'VERIFIED';
update public.market_items
   set stock = case when is_digital then null when status = 'sold_out' then 0 else 1 end
 where organization_id is not null and stock is null;
update public.market_items set published_at = coalesce(published_at, created_at) where status in ('active', 'sold_out', 'paused');

-- The seller column stays the member who answers for the sale (the organization's owner), but an
-- account is no longer the root of a shop: deleting it leaves the products and the orders
-- (the only record of coins moving) in place, with the column nulled.
alter table public.market_items alter column seller_id drop not null;
alter table public.market_items drop constraint if exists market_items_seller_id_fkey;
alter table public.market_items add constraint market_items_seller_id_fkey
  foreign key (seller_id) references public.profiles(id) on delete set null;
alter table public.market_purchases alter column seller_id drop not null;
alter table public.market_purchases drop constraint if exists market_purchases_seller_id_fkey;
alter table public.market_purchases add constraint market_purchases_seller_id_fkey
  foreign key (seller_id) references public.profiles(id) on delete set null;

alter table public.market_items
  drop constraint if exists market_items_subcategory_check,
  drop constraint if exists market_items_currency_check,
  drop constraint if exists market_items_stock_check,
  drop constraint if exists market_items_organization_check;
alter table public.market_items
  add constraint market_items_subcategory_check check (public.market_subcategory_valid(subcategory)),
  add constraint market_items_currency_check check (currency ~ '^[A-Z]{1,3}$'),
  add constraint market_items_stock_check check (stock is null or stock between 0 and 1000000),
  -- Everything that is or was for sale belongs to an organization; only archived leftovers may not.
  add constraint market_items_organization_check check (organization_id is not null or status = 'archived');

create index if not exists idx_market_items_org_status on public.market_items (organization_id, status, updated_at desc);
create index if not exists idx_market_items_browse on public.market_items (published_at desc, id desc) where status = 'active';
create index if not exists idx_market_items_browse_subcategory on public.market_items (subcategory, published_at desc) where status = 'active';

-- Writes leave the API role: every write is a Business RPC. Direct reads stay for what is on
-- sale (a profile's preview, search hydration) and for a product the reader has in their cart
-- whatever became of it (the tile says "unavailable"); a draft, or a withdrawn product nobody
-- saved, is nobody's business — `created_by` names a member of the organization.
drop policy if exists "Users can create their own listings" on public.market_items;
drop policy if exists "Sellers can update their own listings" on public.market_items;
drop policy if exists "Sellers can delete their own listings" on public.market_items;
drop policy if exists "Anyone authenticated can view active listings" on public.market_items;
drop policy if exists market_items_select_public on public.market_items;
drop policy if exists market_items_read_published on public.market_items;
create policy market_items_read_published on public.market_items for select to authenticated
  using (
    status = 'active'
    or (status <> 'draft' and exists (
      select 1 from public.saved_items s
       where s.market_item_id = market_items.id and s.user_id = (select auth.uid())))
  );
revoke insert, update, delete on public.market_items from authenticated;

-- ---------------------------------------------------------------------------
-- 3. market_purchases: orders of an organization, with a pipeline
-- ---------------------------------------------------------------------------

alter table public.market_purchases
  add column if not exists organization_id uuid references public.organizations(id) on delete set null,
  add column if not exists quantity integer not null default 1,
  add column if not exists unit_price numeric(10, 2),
  add column if not exists delivery_method text,
  add column if not exists delivery_country text,
  add column if not exists tracking_code text,
  add column if not exists status_changed_at timestamptz not null default now(),
  add column if not exists cancel_reason text;

-- The old status constraint goes before the rows are moved to the new words (a rehearsal on
-- production caught the 'completed' → 'delivered' update being refused by it).
alter table public.market_purchases
  drop constraint if exists market_purchases_status_check,
  drop constraint if exists market_purchases_quantity_check,
  drop constraint if exists market_purchases_delivery_method_check,
  drop constraint if exists market_purchases_delivery_country_check,
  drop constraint if exists market_purchases_tracking_code_check;

update public.market_purchases set status = 'delivered' where status = 'completed';
update public.market_purchases set status = 'paid' where status = 'pending';
update public.market_purchases set unit_price = price_paid where unit_price is null;
update public.market_purchases p
   set organization_id = m.organization_id
  from public.market_items m
 where m.id = p.item_id and p.organization_id is null and m.organization_id is not null;

alter table public.market_purchases
  add constraint market_purchases_status_check check (status in ('paid', 'processing', 'shipped', 'delivered', 'cancelled')),
  add constraint market_purchases_quantity_check check (quantity between 1 and 99),
  add constraint market_purchases_delivery_method_check check (delivery_method is null or delivery_method in ('ship', 'pickup', 'local', 'digital')),
  add constraint market_purchases_delivery_country_check check (delivery_country is null or delivery_country ~ '^[A-Z]{2}$'),
  add constraint market_purchases_tracking_code_check check (tracking_code is null or char_length(tracking_code) between 1 and 80);

create index if not exists idx_market_purchases_org_status on public.market_purchases (organization_id, status, created_at desc);

-- What happened to an order, in order, forever.
create table if not exists public.market_order_events (
  id bigint generated always as identity primary key,
  purchase_id uuid not null references public.market_purchases(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  actor_kind text not null check (actor_kind in ('member', 'buyer', 'system')),
  kind text not null check (kind in ('paid', 'status_changed', 'note', 'cancelled')),
  from_status text,
  to_status text,
  note text check (note is null or char_length(note) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index if not exists idx_market_order_events_purchase on public.market_order_events (purchase_id, id);
alter table public.market_order_events enable row level security;
revoke all on public.market_order_events from public, anon, authenticated;
grant select, insert on public.market_order_events to service_role;

-- Append-only, with the one exception account erasure needs (the audit log's own guard): a
-- deleted account nulls `actor_id` and a cascade may delete, nothing else is ever changed.
drop trigger if exists market_order_events_immutable on public.market_order_events;
create trigger market_order_events_immutable
  before update or delete on public.market_order_events
  for each row execute function public.business_guard_append_only('actor_id', 'organization_id');

create or replace function public.market_order_event(
  p_purchase_id uuid, p_org_id uuid, p_kind text, p_from text default null, p_to text default null,
  p_note text default null, p_actor_kind text default 'member'
)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.market_order_events (purchase_id, organization_id, actor_id, actor_kind, kind, from_status, to_status, note)
  values (p_purchase_id, p_org_id, auth.uid(), p_actor_kind, p_kind, p_from, p_to, p_note);
$$;

revoke all on function public.market_order_event(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;

/** A HIMMIH notification about an order, on immitrip.com for the buyer or in Business for the shop. */
create or replace function public.market_notify(p_user_id uuid, p_title text, p_body text, p_link text, p_dedupe text)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
  values (p_user_id, 'market_order', left(p_title, 200), left(p_body, 500), 'sent', p_link, p_dedupe)
  on conflict (dedupe_key) do nothing;
$$;

revoke all on function public.market_notify(uuid, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The shapes both sides read
-- ---------------------------------------------------------------------------

/** A listing as the catalogue and the shop read it; the description only when asked (p_full). */
create or replace function public.market_listing_json(m public.market_items, o public.organizations, p_full boolean default false)
returns jsonb language sql stable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', m.id, 'name', m.name, 'price', m.price, 'currency', m.currency,
    'category', m.category, 'subcategory', m.subcategory, 'image', m.image,
    'rating', m.rating, 'sales_count', m.sales_count, 'is_digital', m.is_digital, 'status', m.status,
    'condition', m.condition, 'brand', m.brand, 'is_imported', m.is_imported, 'imported_from', m.imported_from,
    'location_country', m.location_country, 'location_city', m.location_city,
    'pickup_available', m.pickup_available, 'local_contact', m.local_contact, 'shipping_options', m.shipping_options,
    'stock', m.stock, 'created_at', m.created_at, 'published_at', m.published_at, 'updated_at', m.updated_at,
    'organization', case when o.id is null then null else jsonb_build_object(
      'id', o.id, 'name', o.name, 'org_type', o.org_type, 'country_code', o.country_code,
      'verified', o.verification_status = 'VERIFIED') end
  ) || case when p_full then jsonb_build_object('description', m.description) else '{}'::jsonb end;
$$;

revoke all on function public.market_listing_json(public.market_items, public.organizations, boolean) from public, anon, authenticated;

/** An order as the shop and the buyer read it; the address and phone only for those who ship it. */
create or replace function public.market_order_json(p public.market_purchases, p_private boolean)
returns jsonb language sql stable
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', p.id, 'item_id', p.item_id, 'item_name', p.item_name, 'quantity', p.quantity,
    'unit_price', coalesce(p.unit_price, p.price_paid), 'price_paid', p.price_paid, 'is_digital', p.is_digital,
    'status', p.status, 'delivery_method', p.delivery_method, 'delivery_country', p.delivery_country,
    'tracking_code', p.tracking_code, 'created_at', p.created_at, 'status_changed_at', p.status_changed_at,
    'organization_id', p.organization_id,
    'image', (select m.image from public.market_items m where m.id = p.item_id),
    'buyer', (select jsonb_build_object('id', pr.id, 'name', pr.full_name, 'username', pr.username, 'avatar_url', pr.avatar_url)
                from public.profiles pr where pr.id = p.buyer_id)
  ) || case when p_private
         then jsonb_build_object('shipping_address', p.shipping_address, 'contact_phone', p.contact_phone, 'cancel_reason', p.cancel_reason)
         else '{}'::jsonb end;
$$;

revoke all on function public.market_order_json(public.market_purchases, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Business API: the shop
-- ---------------------------------------------------------------------------

/** Counts and money for the shop's home. */
create or replace function public.business_market_summary(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_market_require(p_org_id, 'market.read');
  return jsonb_build_object(
    'verified', (select o.verification_status = 'VERIFIED' from public.organizations o where o.id = p_org_id),
    'listings', coalesce((select jsonb_object_agg(s.status, s.n) from (
       select m.status, count(*) n from public.market_items m where m.organization_id = p_org_id group by m.status) s), '{}'::jsonb),
    'orders', coalesce((select jsonb_object_agg(s.status, s.n) from (
       select p.status, count(*) n from public.market_purchases p where p.organization_id = p_org_id group by p.status) s), '{}'::jsonb),
    'revenue', (select jsonb_build_object(
       'total', coalesce(sum(p.price_paid) filter (where p.status <> 'cancelled'), 0),
       'last_30_days', coalesce(sum(p.price_paid) filter (where p.status <> 'cancelled' and p.created_at > now() - interval '30 days'), 0),
       'orders_30_days', count(*) filter (where p.status <> 'cancelled' and p.created_at > now() - interval '30 days'),
       'units_30_days', coalesce(sum(p.quantity) filter (where p.status <> 'cancelled' and p.created_at > now() - interval '30 days'), 0))
       from public.market_purchases p where p.organization_id = p_org_id),
    'to_fulfil', (select count(*) from public.market_purchases p where p.organization_id = p_org_id and p.status in ('paid', 'processing')),
    'low_stock', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'stock', m.stock) order by m.stock, m.name) from (
       select * from public.market_items m2 where m2.organization_id = p_org_id and m2.status in ('active', 'sold_out')
          and m2.stock is not null and m2.stock <= 3 order by m2.stock, m2.name limit 10) m), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'sales_count', m.sales_count, 'image', m.image)
       order by m.sales_count desc, m.updated_at desc) from (
       select * from public.market_items m2 where m2.organization_id = p_org_id and m2.sales_count > 0
        order by m2.sales_count desc, m2.updated_at desc limit 5) m), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_market_summary(uuid) from public, anon;
grant execute on function public.business_market_summary(uuid) to authenticated;

create or replace function public.business_market_list_listings(p_org_id uuid, p_status text default null)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_market_require(p_org_id, 'market.read');
  return coalesce((
    select jsonb_agg(public.market_listing_json(m, o, false) || jsonb_build_object(
             'open_orders', (select count(*) from public.market_purchases p where p.item_id = m.id and p.status in ('paid', 'processing', 'shipped')))
           order by case m.status when 'active' then 0 when 'sold_out' then 1 when 'paused' then 2 when 'draft' then 3 else 4 end, m.updated_at desc)
      from public.market_items m
      left join public.organizations o on o.id = m.organization_id
     where m.organization_id = p_org_id and (p_status is null or m.status = p_status)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_market_list_listings(uuid, text) from public, anon;
grant execute on function public.business_market_list_listings(uuid, text) to authenticated;

create or replace function public.business_market_get_listing(p_org_id uuid, p_item_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_item public.market_items%rowtype;
  v_org public.organizations%rowtype;
begin
  perform public.business_market_require(p_org_id, 'market.read');
  select * into v_item from public.market_items m where m.id = p_item_id and m.organization_id = p_org_id;
  if v_item.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  select * into v_org from public.organizations o where o.id = p_org_id;
  return public.market_listing_json(v_item, v_org, true) || jsonb_build_object(
    'orders', coalesce((select jsonb_object_agg(s.status, s.n) from (
       select p.status, count(*) n from public.market_purchases p where p.item_id = v_item.id group by p.status) s), '{}'::jsonb),
    'recent_orders', coalesce((select jsonb_agg(public.market_order_json(p, false) order by p.created_at desc) from (
       select * from public.market_purchases p2 where p2.item_id = v_item.id order by p2.created_at desc limit 10) p), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_market_get_listing(uuid, uuid) from public, anon;
grant execute on function public.business_market_get_listing(uuid, uuid) to authenticated;

/** A text field of the listing: trimmed, bounded, null when empty and p_min is 0. */
create or replace function public.market_text(p_value jsonb, p_min integer, p_max integer, p_message text)
returns text language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    v := '';
  elsif jsonb_typeof(p_value) <> 'string' then
    raise exception using message = 'business: ' || p_message, errcode = '22023';
  else
    -- Runs of spaces collapse; line breaks stay (a description keeps its paragraphs).
    v := btrim(regexp_replace(regexp_replace(p_value #>> '{}', '[ \t\r\f\v]+', ' ', 'g'), '\n{3,}', E'\n\n', 'g'));
  end if;
  if char_length(v) < p_min or char_length(v) > p_max then
    raise exception using message = 'business: ' || p_message, errcode = '22023';
  end if;
  return nullif(v, '');
end;
$$;

revoke all on function public.market_text(jsonb, integer, integer, text) from public, anon, authenticated;

/**
 * Creates (p_item_id null) or edits a product. A new product is a draft; publishing is a separate
 * status change (business_market_set_listing_status). Everything the table checks is checked
 * here first, with a message the shop can read.
 */
create or replace function public.business_market_save_listing(p_org_id uuid, p_item_id uuid, p_listing jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_item public.market_items%rowtype;
  v_org public.organizations%rowtype;
  v_name text;
  v_description text;
  v_subcategory text := p_listing ->> 'subcategory';
  v_condition text := coalesce(p_listing ->> 'condition', 'new');
  v_brand text;
  v_city text;
  v_currency text := upper(btrim(coalesce(p_listing ->> 'currency', 'E')));
  v_price numeric(10, 2);
  v_stock integer;
  v_digital boolean := coalesce((p_listing ->> 'is_digital')::boolean, false);
  v_imported boolean := coalesce((p_listing ->> 'is_imported')::boolean, false);
  v_imported_from text := nullif(upper(btrim(coalesce(p_listing ->> 'imported_from', ''))), '');
  v_location text := nullif(upper(btrim(coalesce(p_listing ->> 'location_country', ''))), '');
  v_pickup boolean := coalesce((p_listing ->> 'pickup_available')::boolean, false);
  v_local boolean := coalesce((p_listing ->> 'local_contact')::boolean, false);
  v_shipping jsonb := coalesce(p_listing -> 'shipping_options', '[]'::jsonb);
  v_image text;
  v_owner uuid;
  v_status text;
  v_expected_stock integer;
  v_has_expected boolean := false;
  -- An explicit JSON null for `image` removes the photo; a missing key leaves it as it is.
  v_clear_image boolean := (p_listing ? 'image') and jsonb_typeof(p_listing -> 'image') = 'null';
begin
  perform public.business_market_require(p_org_id, 'market.manage');
  if p_listing is null or jsonb_typeof(p_listing) <> 'object' then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end if;
  -- The stock the editor was looking at: a sale in the meantime must not be overwritten.
  if p_listing ? 'expected_stock' then
    v_has_expected := true;
    begin
      v_expected_stock := case when jsonb_typeof(p_listing -> 'expected_stock') = 'number' then (p_listing ->> 'expected_stock')::numeric::integer end;
    exception when others then
      raise exception 'business: some of the information is not valid' using errcode = '22023';
    end;
  end if;

  v_name := public.market_text(p_listing -> 'name', 3, 150, 'the product name must be 3 to 150 characters');
  v_description := public.market_text(p_listing -> 'description', 10, 5000, 'the product description must be 10 to 5000 characters');
  if not public.market_subcategory_valid(v_subcategory) then
    raise exception 'business: choose a category' using errcode = '22023';
  end if;
  if v_condition not in ('new', 'like_new', 'used', 'refurbished') then
    raise exception 'business: choose the condition of the product' using errcode = '22023';
  end if;
  v_brand := public.market_text(p_listing -> 'brand', 0, 60, 'the brand must be 60 characters or fewer');
  v_city := public.market_text(p_listing -> 'location_city', 0, 80, 'the city must be 80 characters or fewer');
  begin
    v_price := case when jsonb_typeof(p_listing -> 'price') = 'number' then round((p_listing ->> 'price')::numeric, 2) end;
    v_stock := case when jsonb_typeof(p_listing -> 'stock') = 'number' then (p_listing ->> 'stock')::numeric::integer end;
  exception when others then
    raise exception 'business: some of the information is not valid' using errcode = '22023';
  end;
  if v_price is null or v_price < 0.10 or v_price > 99999999.99 or v_currency !~ '^[A-Z]{1,3}$' then
    raise exception 'business: check the price and currency' using errcode = '22023';
  end if;
  if v_stock is not null and (v_stock < 0 or v_stock > 1000000) then
    raise exception 'business: check the stock quantity' using errcode = '22023';
  end if;
  if v_digital then
    -- Nothing to ship, nothing to count: a digital product is never sold out.
    v_stock := null;
    v_imported := false; v_imported_from := null; v_location := null; v_city := null;
    v_pickup := false; v_local := false; v_shipping := '[]'::jsonb;
  else
    if v_location is null or v_location !~ '^[A-Z]{2}$' then
      raise exception 'business: say where the product is' using errcode = '22023';
    end if;
    if not v_imported then
      v_imported_from := null;
    elsif v_imported_from is not null and v_imported_from !~ '^[A-Z]{2}$' then
      raise exception 'business: choose a country' using errcode = '22023';
    end if;
    if not public.market_shipping_options_valid(v_shipping) then
      raise exception 'business: check the shipping destinations' using errcode = '22023';
    end if;
    if jsonb_array_length(v_shipping) = 0 and not v_pickup and not v_local then
      raise exception 'business: choose at least one way to deliver the product' using errcode = '22023';
    end if;
  end if;

  -- The photo is one uploaded for THIS organization (worker /api/biz/market/image), or the one the
  -- product already has (a listing the old form created keeps its picture).
  v_image := public.market_text(p_listing -> 'image', 0, 400, 'upload the photo again');
  if p_item_id is not null then
    select * into v_item from public.market_items m where m.id = p_item_id and m.organization_id = p_org_id for update;
    if v_item.id is null then
      raise exception 'business: not found' using errcode = 'P0002';
    end if;
    if v_item.status = 'archived' then
      raise exception 'business: an archived product cannot be edited' using errcode = '22023';
    end if;
    if v_has_expected and v_item.stock is distinct from v_expected_stock then
      raise exception 'business: the stock changed in the meantime; reload the product' using errcode = '40001';
    end if;
    -- A product on sale keeps a photo: take it off sale first, then change the picture.
    if v_clear_image and v_item.status <> 'draft' and coalesce(v_item.image, '') <> '' then
      raise exception 'business: add a photo before publishing' using errcode = '22023';
    end if;
  end if;
  if v_image is not null
     and v_image !~ ('^/media/market-listings/' || p_org_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
     and v_image is distinct from v_item.image then
    raise exception 'business: upload the photo again' using errcode = '22023';
  end if;

  select * into v_org from public.organizations o where o.id = p_org_id;

  if p_item_id is null then
    if (select count(*) from public.market_items m where m.organization_id = p_org_id and m.status <> 'archived') >= 500 then
      raise exception 'business: this organization has reached its limit of products' using errcode = '54000';
    end if;
    v_owner := public.market_org_owner(p_org_id);
    if v_owner is null then
      raise exception 'business: the organization needs an owner to sell' using errcode = '22023';
    end if;
    insert into public.market_items (
      organization_id, created_by, seller_id, name, description, category, subcategory, currency, price, stock,
      image, is_digital, status, condition, brand, is_imported, imported_from, location_country, location_city,
      pickup_available, local_contact, shipping_options
    ) values (
      p_org_id, auth.uid(), v_owner, v_name, v_description, public.market_db_category(v_subcategory), v_subcategory,
      v_currency, v_price, v_stock, coalesce(v_image, ''), v_digital, 'draft', v_condition, v_brand, v_imported,
      v_imported_from, v_location, v_city, v_pickup, v_local, v_shipping
    ) returning * into v_item;
    perform public.business_audit('market.listing_created', p_org_id, 'market_item', v_item.id, '{}'::jsonb);
  else
    -- Restocking a sold-out product puts it back on sale; running out takes it off.
    v_status := case
      when v_item.status = 'sold_out' and (v_stock is null or v_stock > 0) then 'active'
      when v_item.status = 'active' and v_stock = 0 then 'sold_out'
      else v_item.status end;
    update public.market_items set
      name = v_name, description = v_description, category = public.market_db_category(v_subcategory), subcategory = v_subcategory,
      currency = v_currency, price = v_price, stock = v_stock,
      image = case when v_clear_image then '' else coalesce(v_image, image) end, is_digital = v_digital,
      status = v_status, condition = v_condition, brand = v_brand, is_imported = v_imported, imported_from = v_imported_from,
      location_country = v_location, location_city = v_city, pickup_available = v_pickup, local_contact = v_local,
      shipping_options = v_shipping, updated_at = now()
    where id = v_item.id
    returning * into v_item;
    perform public.business_audit('market.listing_updated', p_org_id, 'market_item', v_item.id, jsonb_build_object('status', v_item.status));
  end if;
  return public.market_listing_json(v_item, v_org, true);
end;
$$;

revoke all on function public.business_market_save_listing(uuid, uuid, jsonb) from public, anon;
grant execute on function public.business_market_save_listing(uuid, uuid, jsonb) to authenticated;

/**
 * draft → active (publish), active ⇄ paused, sold_out → active (restocked) or paused, any → archived
 * (final). Publishing needs a verified organization, a photo and stock: buyers only ever see
 * products of organizations HIMMIH has checked.
 */
create or replace function public.business_market_set_listing_status(p_org_id uuid, p_item_id uuid, p_status text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_item public.market_items%rowtype;
  v_org public.organizations%rowtype;
  v_from text;
begin
  perform public.business_market_require(p_org_id, 'market.manage');
  if p_status is null or p_status not in ('active', 'paused', 'archived') then
    raise exception 'business: invalid status' using errcode = '22023';
  end if;
  select * into v_item from public.market_items m where m.id = p_item_id and m.organization_id = p_org_id for update;
  if v_item.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  v_from := v_item.status;
  if not (
       (p_status = 'active' and v_item.status in ('draft', 'paused', 'sold_out'))
    or (p_status = 'paused' and v_item.status in ('active', 'sold_out'))
    or (p_status = 'archived' and v_item.status <> 'archived')) then
    raise exception 'business: this product cannot change to that status' using errcode = '22023';
  end if;
  select * into v_org from public.organizations o where o.id = p_org_id;
  if p_status = 'active' then
    if v_org.verification_status <> 'VERIFIED' then
      raise exception 'business: verify your organization before publishing products' using errcode = '42501';
    end if;
    if v_item.image is null or v_item.image = '' then
      raise exception 'business: add a photo before publishing' using errcode = '22023';
    end if;
    if v_item.stock is not null and v_item.stock <= 0 then
      raise exception 'business: add stock before publishing' using errcode = '22023';
    end if;
  end if;
  update public.market_items
     set status = p_status,
         published_at = case when p_status = 'active' then coalesce(published_at, now()) else published_at end,
         updated_at = now()
   where id = v_item.id
  returning * into v_item;
  perform public.business_audit('market.listing_status_changed', p_org_id, 'market_item', v_item.id,
    jsonb_build_object('from', v_from, 'to', p_status));
  return public.market_listing_json(v_item, v_org, false);
end;
$$;

revoke all on function public.business_market_set_listing_status(uuid, uuid, text) from public, anon;
grant execute on function public.business_market_set_listing_status(uuid, uuid, text) to authenticated;

/**
 * The shop's orders, newest first: one status, or (p_open) everything still in the shop's hands,
 * a page at a time (p_before = the created_at of the last one shown). The address and phone
 * only reach those who may ship.
 */
create or replace function public.business_market_list_orders(
  p_org_id uuid, p_status text default null, p_limit integer default 50, p_before timestamptz default null, p_open boolean default false
)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_market_require(p_org_id, 'market.read');
  v_private boolean := public.business_role_allows(v_role, 'market.manage');
begin
  return coalesce((
    select jsonb_agg(public.market_order_json(p, v_private) order by p.created_at desc, p.id desc)
      from (
        select * from public.market_purchases p2
         where p2.organization_id = p_org_id
           and (p_status is null or p2.status = p_status)
           and (not coalesce(p_open, false) or p2.status in ('paid', 'processing', 'shipped'))
           and (p_before is null or p2.created_at < p_before)
         order by p2.created_at desc, p2.id desc
         limit least(greatest(coalesce(p_limit, 50), 1), 100)
      ) p
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.business_market_list_orders(uuid, text, integer, timestamptz, boolean) from public, anon;
grant execute on function public.business_market_list_orders(uuid, text, integer, timestamptz, boolean) to authenticated;

create or replace function public.business_market_get_order(p_org_id uuid, p_order_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_market_require(p_org_id, 'market.read');
  v_private boolean := public.business_role_allows(v_role, 'market.manage');
  v_order public.market_purchases%rowtype;
begin
  select * into v_order from public.market_purchases p where p.id = p_order_id and p.organization_id = p_org_id;
  if v_order.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  return public.market_order_json(v_order, v_private) || jsonb_build_object(
    'listing', (select jsonb_build_object('id', m.id, 'name', m.name, 'image', m.image, 'status', m.status, 'stock', m.stock)
                  from public.market_items m where m.id = v_order.item_id),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'kind', e.kind, 'from_status', e.from_status, 'to_status', e.to_status, 'note', e.note,
        'actor_kind', e.actor_kind, 'created_at', e.created_at,
        'actor_name', (select pr.full_name from public.profiles pr where pr.id = e.actor_id)
      ) order by e.id)
      from public.market_order_events e where e.purchase_id = v_order.id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_market_get_order(uuid, uuid) from public, anon;
grant execute on function public.business_market_get_order(uuid, uuid) to authenticated;

/**
 * paid → processing → shipped → delivered; paid or processing → cancelled. Cancelling refunds the
 * buyer from the wallet the sale reached (the organization owner's), gives the stock back and
 * records why. Wallets are locked in the order the purchase locked them (buyer, then seller).
 */
create or replace function public.business_market_set_order_status(
  p_org_id uuid, p_order_id uuid, p_status text, p_note text default null, p_tracking text default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.market_purchases%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_tracking text := nullif(btrim(coalesce(p_tracking, '')), '');
  v_buyer_balance numeric(12, 2);
  v_seller_balance numeric(12, 2);
  v_org_name text;
begin
  perform public.business_market_require(p_org_id, 'market.manage');
  if p_status is null or p_status not in ('processing', 'shipped', 'delivered', 'cancelled') then
    raise exception 'business: invalid status' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 1000 then
    raise exception 'business: the note must be 1000 characters or fewer' using errcode = '22023';
  end if;
  if v_tracking is not null and char_length(v_tracking) > 80 then
    raise exception 'business: the tracking code must be 80 characters or fewer' using errcode = '22023';
  end if;
  select * into v_order from public.market_purchases p where p.id = p_order_id and p.organization_id = p_org_id for update;
  if v_order.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if not (
       (v_order.status = 'paid' and p_status in ('processing', 'shipped', 'cancelled'))
    or (v_order.status = 'processing' and p_status in ('shipped', 'cancelled'))
    or (v_order.status = 'shipped' and p_status = 'delivered')) then
    raise exception 'business: this order cannot change to that status' using errcode = '22023';
  end if;

  if p_status = 'cancelled' then
    -- The same lock order as the purchase (product, buyer's wallet, seller's wallet): two of them
    -- racing on one product queue instead of deadlocking.
    perform 1 from public.market_items m where m.id = v_order.item_id for update;
    select w.balance into v_buyer_balance from public.market_wallets w where w.id = v_order.buyer_id for update;
    select w.balance into v_seller_balance from public.market_wallets w where w.id = v_order.seller_id for update;
    if v_order.seller_id is null or v_seller_balance is null or v_seller_balance < v_order.price_paid then
      raise exception 'business: the wallet of the organization owner cannot cover this refund' using errcode = '22023';
    end if;
    update public.market_wallets
       set balance = balance - v_order.price_paid, total_earned = greatest(total_earned - v_order.price_paid, 0)
     where id = v_order.seller_id;
    insert into public.market_wallets (id, balance) values (v_order.buyer_id, 0) on conflict (id) do nothing;
    update public.market_wallets
       set balance = balance + v_order.price_paid, total_spent = greatest(total_spent - v_order.price_paid, 0)
     where id = v_order.buyer_id;
    update public.market_items
       set stock = case when stock is null then null else stock + v_order.quantity end,
           sales_count = greatest(sales_count - v_order.quantity, 0),
           status = case when status = 'sold_out' then 'active' else status end,
           updated_at = now()
     where id = v_order.item_id and status <> 'archived';
  end if;

  update public.market_purchases
     set status = p_status,
         status_changed_at = now(),
         tracking_code = case when p_status = 'shipped' then coalesce(v_tracking, tracking_code) else tracking_code end,
         cancel_reason = case when p_status = 'cancelled' then v_note else cancel_reason end,
         updated_at = now()
   where id = v_order.id;
  perform public.market_order_event(v_order.id, p_org_id, case when p_status = 'cancelled' then 'cancelled' else 'status_changed' end,
    v_order.status, p_status, v_note);
  perform public.business_audit('market.order_status_changed', p_org_id, 'market_purchase', v_order.id,
    jsonb_build_object('from', v_order.status, 'to', p_status));

  select o.name into v_org_name from public.organizations o where o.id = p_org_id;
  perform public.market_notify(v_order.buyer_id,
    case p_status when 'shipped' then 'A sua encomenda foi enviada' when 'delivered' then 'Encomenda entregue'
                  when 'cancelled' then 'Encomenda cancelada e reembolsada' else 'A sua encomenda está a ser preparada' end,
    left(v_order.item_name, 120) || ' · ' || coalesce(left(v_org_name, 120), 'HIMMIH BUY')
      || case when p_status = 'shipped' and v_tracking is not null then ' · ' || v_tracking else '' end,
    '/market?tab=purchases', 'market_order:' || v_order.id::text || ':' || p_status);

  select * into v_order from public.market_purchases p where p.id = v_order.id;
  return public.market_order_json(v_order, true);
end;
$$;

revoke all on function public.business_market_set_order_status(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.business_market_set_order_status(uuid, uuid, text, text, text) to authenticated;

create or replace function public.business_market_add_order_note(p_org_id uuid, p_order_id uuid, p_note text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_order public.market_purchases%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform public.business_market_require(p_org_id, 'market.manage');
  if v_note is null or char_length(v_note) > 1000 then
    raise exception 'business: the note must be 1000 characters or fewer' using errcode = '22023';
  end if;
  select * into v_order from public.market_purchases p where p.id = p_order_id and p.organization_id = p_org_id;
  if v_order.id is null then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  perform public.market_order_event(v_order.id, p_org_id, 'note', null, null, v_note);
  perform public.business_audit('market.order_note_added', p_org_id, 'market_purchase', v_order.id, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.business_market_add_order_note(uuid, uuid, text) from public, anon;
grant execute on function public.business_market_add_order_note(uuid, uuid, text) to authenticated;

/** For the Worker's photo upload: may the caller add photos to this organization's products? */
create or replace function public.business_market_can_upload(p_org_id uuid)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_market_require(p_org_id, 'market.manage');
  return true;
end;
$$;

revoke all on function public.business_market_can_upload(uuid) from public, anon;
grant execute on function public.business_market_can_upload(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The social API: the catalogue, one listing, the buyer's orders, the purchase
-- ---------------------------------------------------------------------------

/**
 * One page of HIMMIH BUY: products on sale from active organizations, with the organization's
 * name and verification already inside. The social app makes this one call per page.
 */
create or replace function public.market_browse(
  p_subcategory text default null, p_condition text default null, p_kind text default null,
  p_sort text default 'newest', p_offset integer default 0, p_limit integer default 24
)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if not public.business_flag('business.market.enabled') then
    return jsonb_build_object('enabled', false, 'items', '[]'::jsonb);
  end if;
  return jsonb_build_object('enabled', true, 'items', coalesce((
    select jsonb_agg(x.item order by x.k1 desc, x.k2 asc, x.k3 desc, x.k4 desc, x.id desc)
      from (
        select m.id,
               case when p_sort = 'best_selling' then m.sales_count else 0 end as k1,
               case when p_sort = 'price_asc' then m.price else 0 end as k2,
               case when p_sort = 'price_desc' then m.price else 0 end as k3,
               coalesce(m.published_at, m.created_at) as k4,
               public.market_listing_json(m, o, false)
                 || jsonb_build_object('is_mine', public.business_member_role(m.organization_id) is not null) as item
          from public.market_items m
          join public.organizations o on o.id = m.organization_id
         where m.status = 'active' and o.status = 'active' and o.verification_status = 'VERIFIED'
           and (p_subcategory is null or m.subcategory = p_subcategory)
           and (p_condition is null or m.condition = p_condition)
           and (p_kind is null or p_kind = 'all' or (p_kind = 'digital') = m.is_digital)
         order by k1 desc, k2 asc, k3 desc, k4 desc, m.id desc
        offset least(greatest(coalesce(p_offset, 0), 0), 10000)
         limit least(greatest(coalesce(p_limit, 24), 1), 48)
      ) x
  ), '[]'::jsonb));
end;
$$;

revoke all on function public.market_browse(text, text, text, text, integer, integer) from public, anon;
grant execute on function public.market_browse(text, text, text, text, integer, integer) to authenticated;

/** The products a search found, for its results (on sale only). */
create or replace function public.market_items_by_ids(p_ids uuid[])
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if not public.business_flag('business.market.enabled') then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(public.market_listing_json(m, o, false)
             || jsonb_build_object('is_mine', public.business_member_role(m.organization_id) is not null))
      from public.market_items m
      join public.organizations o on o.id = m.organization_id
     where m.id = any (p_ids[1:50]) and m.status = 'active' and o.status = 'active' and o.verification_status = 'VERIFIED'
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.market_items_by_ids(uuid[]) from public, anon;
grant execute on function public.market_items_by_ids(uuid[]) to authenticated;

/** One product's page: everything, plus whether it can be bought right now. Null when there is no such product. */
create or replace function public.market_get_item(p_item_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_item public.market_items%rowtype;
  v_org public.organizations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  select * into v_item from public.market_items m where m.id = p_item_id and m.status <> 'draft';
  if v_item.id is null then
    return null;
  end if;
  select * into v_org from public.organizations o where o.id = v_item.organization_id;
  return public.market_listing_json(v_item, v_org, true) || jsonb_build_object(
    'is_mine', v_item.organization_id is not null and public.business_member_role(v_item.organization_id) is not null,
    'available', v_item.status = 'active' and v_org.status = 'active' and v_org.verification_status = 'VERIFIED'
                 and public.business_flag('business.market.enabled')
  );
end;
$$;

revoke all on function public.market_get_item(uuid) from public, anon;
grant execute on function public.market_get_item(uuid) to authenticated;

/** The buyer's own orders, newest first, with where each one stands. */
create or replace function public.market_my_purchases()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg((public.market_order_json(p, true) - 'cancel_reason') || jsonb_build_object(
             'organization', (select jsonb_build_object('id', o.id, 'name', o.name, 'verified', o.verification_status = 'VERIFIED')
                                from public.organizations o where o.id = p.organization_id),
             'seller_name', (select coalesce(pr.full_name, pr.username) from public.profiles pr where pr.id = p.seller_id))
           order by p.created_at desc)
      from (select * from public.market_purchases p2 where p2.buyer_id = auth.uid() order by p2.created_at desc limit 100) p
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.market_my_purchases() from public, anon;
grant execute on function public.market_my_purchases() to authenticated;

-- The purchase, rewritten: quantity, stock, the organization, the delivery chosen and the order
-- pipeline. Same name and the same three arguments the social app already sends, plus two with
-- defaults; the old signature is dropped so a call by name is never ambiguous.
drop function if exists public.process_market_purchase(uuid, text, text);

create or replace function public.process_market_purchase(
  item_id_param uuid,
  shipping_address_param text default null,
  contact_phone_param text default null,
  quantity_param integer default 1,
  delivery_param text default null
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_buyer_id uuid := auth.uid();
  v_item public.market_items%rowtype;
  v_org public.organizations%rowtype;
  v_seller_id uuid;
  v_quantity integer := coalesce(quantity_param, 1);
  v_total numeric(10, 2);
  v_buyer_balance numeric(12, 2);
  v_method text;
  v_country text;
  v_status text;
  v_purchase_id uuid;
  v_address text := nullif(btrim(coalesce(shipping_address_param, '')), '');
  v_phone text := nullif(btrim(coalesce(contact_phone_param, '')), '');
begin
  if v_buyer_id is null then
    raise exception 'Não autorizado. Usuário precisa estar autenticado.' using errcode = '42501';
  end if;
  if public.has_pending_compliance() then
    raise exception 'A sua conta está bloqueada de momento.' using errcode = '42501';
  end if;
  if not public.business_flag('business.market.enabled') then
    raise exception 'O HIMMIH BUY não está disponível de momento.' using errcode = 'D0001';
  end if;
  if v_quantity < 1 or v_quantity > 99 then
    raise exception 'Quantidade inválida.' using errcode = '22023';
  end if;

  select * into v_item from public.market_items m where m.id = item_id_param for update;
  if v_item.id is null then
    raise exception 'Produto não encontrado.' using errcode = 'P0002';
  end if;
  if v_item.status <> 'active' or v_item.organization_id is null then
    raise exception 'Este anúncio não está mais ativo.' using errcode = 'D0001';
  end if;
  select * into v_org from public.organizations o where o.id = v_item.organization_id;
  if v_org.status is distinct from 'active' or v_org.verification_status is distinct from 'VERIFIED' then
    raise exception 'Este anúncio não está mais ativo.' using errcode = 'D0001';
  end if;
  if public.business_member_role(v_item.organization_id) is not null then
    raise exception 'Você não pode comprar um produto da sua própria organização.' using errcode = 'D0002';
  end if;
  v_seller_id := coalesce(public.market_org_owner(v_item.organization_id), v_item.seller_id);
  if v_seller_id is null then
    raise exception 'Este anúncio não está mais ativo.' using errcode = 'D0001';
  end if;

  if v_item.is_digital then
    v_quantity := 1;
    v_method := 'digital';
    v_address := null;
    v_phone := null;
  else
    if v_address is null or char_length(v_address) < 5 then
      raise exception 'Endereço de entrega é obrigatório para produtos físicos.' using errcode = 'D0003';
    end if;
    if delivery_param ~ '^ship:[A-Z]{2}$' then
      v_country := substring(delivery_param from 6 for 2);
      if not exists (select 1 from jsonb_array_elements(v_item.shipping_options) s where s ->> 'to' = v_country) then
        raise exception 'O vendedor não envia para esse país.' using errcode = 'D0003';
      end if;
      v_method := 'ship';
    elsif delivery_param = 'pickup' and v_item.pickup_available then
      v_method := 'pickup';
    elsif delivery_param = 'local' and v_item.local_contact then
      v_method := 'local';
    elsif (delivery_param is null or delivery_param = '')
          and jsonb_array_length(v_item.shipping_options) = 0 and not v_item.pickup_available and not v_item.local_contact then
      -- A product with no delivery way declared (one the old form wrote): the address says it all.
      v_method := null;
    else
      raise exception 'Escolha uma forma de entrega disponível.' using errcode = 'D0003';
    end if;
    if v_item.stock is not null and v_item.stock < v_quantity then
      raise exception 'Sem stock suficiente para esta quantidade.' using errcode = 'D0005';
    end if;
  end if;
  if v_item.price * v_quantity > 99999999.99 then
    raise exception 'Quantidade inválida.' using errcode = '22023';
  end if;
  v_total := round(v_item.price * v_quantity, 2);

  select w.balance into v_buyer_balance from public.market_wallets w where w.id = v_buyer_id for update;
  if not found then
    raise exception 'Carteira do comprador não encontrada.' using errcode = 'P0002';
  end if;
  if v_buyer_balance < v_total then
    raise exception 'Saldo insuficiente em PanfiloCoins para efetuar esta compra.' using errcode = 'D0004';
  end if;

  update public.market_wallets
     set balance = balance - v_total, total_spent = total_spent + v_total
   where id = v_buyer_id;
  insert into public.market_wallets (id, balance, total_earned) values (v_seller_id, v_total, v_total)
  on conflict (id) do update
     set balance = public.market_wallets.balance + excluded.balance,
         total_earned = public.market_wallets.total_earned + excluded.total_earned;

  v_status := case when v_item.is_digital then 'delivered' else 'paid' end;
  insert into public.market_purchases (
    item_id, item_name, price_paid, unit_price, quantity, buyer_id, seller_id, organization_id, is_digital,
    shipping_address, contact_phone, status, delivery_method, delivery_country
  ) values (
    v_item.id, v_item.name, v_total, v_item.price, v_quantity, v_buyer_id, v_seller_id, v_item.organization_id, v_item.is_digital,
    v_address, v_phone, v_status, v_method, v_country
  ) returning id into v_purchase_id;
  perform public.market_order_event(v_purchase_id, v_item.organization_id, 'paid', null, v_status, null, 'buyer');

  update public.market_items
     set sales_count = sales_count + v_quantity,
         stock = case when stock is null then null else stock - v_quantity end,
         status = case when stock is not null and stock - v_quantity <= 0 and not is_digital then 'sold_out' else status end,
         updated_at = now()
   where id = v_item.id;

  perform public.market_notify(v_seller_id, 'Nova encomenda no HIMMIH BUY',
    left(v_item.name, 120) || ' × ' || v_quantity || ' · ' || v_total::text || ' PpC',
    '/business-sso', 'market_order:' || v_purchase_id::text || ':paid');

  return jsonb_build_object(
    'success', true, 'purchase_id', v_purchase_id, 'price_paid', v_total, 'item_name', v_item.name,
    'is_digital', v_item.is_digital, 'quantity', v_quantity, 'status', v_status,
    'buyer_id', v_buyer_id, 'seller_id', v_seller_id, 'organization_id', v_item.organization_id
  );
end;
$$;

revoke all on function public.process_market_purchase(uuid, text, text, integer, text) from public, anon;
grant execute on function public.process_market_purchase(uuid, text, text, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Search: a product's text carries its organization's name
-- ---------------------------------------------------------------------------

-- Patched in place (read, substitute, assert). A database built without 20261006130000 (the
-- disposable test database) has the branch without the seller's name; it is left as it is.
do $patch_search$
declare
  v_def text;
  v_old_text constant text := E'concat_ws('' '', m.category, p.full_name, p.username),';
  v_new_text constant text := E'concat_ws('' '', m.category, m.subcategory, m.brand, o.name, p.full_name, p.username),';
  v_old_join constant text := E'LEFT JOIN public.profiles p ON p.id = m.seller_id\n       WHERE m.id = p_entity_id;';
  v_new_join constant text := E'LEFT JOIN public.profiles p ON p.id = m.seller_id\n        LEFT JOIN public.organizations o ON o.id = m.organization_id\n       WHERE m.id = p_entity_id;';
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'search_project_entity'
     and pg_get_function_identity_arguments(p.oid) = 'p_entity_type text, p_entity_id uuid';
  if v_def is null then
    raise exception 'search_project_entity(text, uuid) not found - cannot patch';
  end if;
  if position(v_new_text in v_def) > 0 then
    return;
  end if;
  if position(v_old_text in v_def) = 0 or position(v_old_join in v_def) = 0 then
    if position('p.id = m.seller_id' in v_def) = 0 and position(E'WHEN ''market_item'' THEN' in v_def) > 0 then
      raise notice 'search_project_entity: the market_item branch predates the seller-name text (20261006130000); left as it is';
      return;
    end if;
    raise exception 'search_project_entity does not contain the expected market_item text, refusing a no-op patch';
  end if;
  execute replace(replace(v_def, v_old_text, v_new_text), v_old_join, v_new_join);
end;
$patch_search$;

create or replace function public.search_sync_organization_listings()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  -- A product's search text carries its organization's name.
  for v_id in select m.id from public.market_items m where m.organization_id = new.id loop
    perform public.search_project_entity('market_item', v_id);
  end loop;
  return null;
end;
$$;

revoke all on function public.search_sync_organization_listings() from public, anon, authenticated;

drop trigger if exists search_sync_organization_listings on public.organizations;
create trigger search_sync_organization_listings
  after update of name on public.organizations
  for each row
  when (old.name is distinct from new.name)
  execute function public.search_sync_organization_listings();

-- Every product is projected once more: archived ones leave the index, the rest carry their organization.
select public.search_project_entity('market_item', m.id) from public.market_items m;

NOTIFY pgrst, 'reload schema';
