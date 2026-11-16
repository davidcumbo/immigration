-- Extra platform surface the HIMMIH Business migrations read, on top of ads_local_shim.sql.
-- Used ONLY by supabase/tests/run_business_db_tests.sh against a disposable *_test database.
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.business_profiles add column if not exists business_name text;
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text,
  content text,
  status text not null default 'pending',
  link_path text,
  is_read boolean not null default false,
  dedupe_key text not null unique,
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists current_city text;
alter table public.profiles add column if not exists country text;
alter table public.profiles add column if not exists profession text;
alter table public.profiles add column if not exists spoken_languages text[];
-- The legacy jobs board the Talent migration closes for writes.
create table if not exists public.jobs (id uuid primary key default gen_random_uuid(), author_id uuid, title text, description text, country text, location text, created_at timestamptz default now());
-- The platform objects the legacy-jobs retirement migration moves to HIMMIH Talent: saved items
-- (with the old FK to public.jobs), and a minimal search document store whose two write helpers
-- have the production signatures, so the job projection can be asserted.
create table if not exists public.saved_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null,
  job_id uuid,
  constraint saved_items_job_id_fkey foreign key (job_id) references public.jobs(id) on delete cascade
);
create table if not exists public.search_documents (
  entity_type text not null, entity_id uuid not null, title text, link_path text, country text,
  deleted_at timestamptz, primary key (entity_type, entity_id)
);
create table if not exists public.path_content_tags (kind text, target_id uuid);
create or replace function public.search_doc_upsert(p_type text, p_id uuid, p_owner uuid, p_title text, p_summary text, p_extra text,
  p_category text, p_country text, p_city text, p_language text, p_visibility text, p_thumb text, p_link text,
  p_created timestamptz, p_updated timestamptz) returns void language sql as $$
  insert into public.search_documents (entity_type, entity_id, title, link_path, country) values (p_type, p_id, p_title, p_link, p_country)
  on conflict (entity_type, entity_id) do update set title = excluded.title, link_path = excluded.link_path, country = excluded.country, deleted_at = null;
$$;
create or replace function public.search_doc_remove(p_type text, p_id uuid) returns void language sql as $$
  update public.search_documents set deleted_at = now() where entity_type = p_type and entity_id = p_id and deleted_at is null;
$$;
-- Account preferences (profiles.theme, profiles.preferred_language) and HIMMIH page logos.
alter table public.profiles add column if not exists theme text not null default 'dark';
alter table public.profiles add column if not exists preferred_language varchar(2) default 'en';
alter table public.business_profiles add column if not exists logo_url text;

-- ---------------------------------------------------------------------------
-- HIMMIH BUY (20261008120000_himmih_business_market.sql) starts from the market the social app
-- built: market_wallets, market_items and market_purchases as production had them on 2026-10-08
-- (20260711000000 + 20260724000003 + 20260726000002 + 20260911160000 + 20261007160000, read from
-- pg_constraint, pg_policies, information_schema.role_table_grants and pg_trigger), plus the
-- compliance lock the purchase checks (a switch here, a table lookup in production).
-- ---------------------------------------------------------------------------
create or replace function public.has_pending_compliance() returns boolean language sql stable security definer as $$
  select coalesce(nullif(current_setting('test.pending_compliance', true), '')::boolean, false);
$$;
create or replace function public.set_current_timestamp_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
create table public.market_wallets (
  id uuid primary key references public.profiles(id) on delete cascade,
  balance numeric(12, 2) not null default 0 check (balance >= 0),
  total_spent numeric(12, 2) not null default 0 check (total_spent >= 0),
  total_earned numeric(12, 2) not null default 0 check (total_earned >= 0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  free_coins_claimed_at timestamptz
);
alter table public.market_wallets enable row level security;
grant select on public.market_wallets to authenticated;
create policy "Users can view their own wallet" on public.market_wallets for select to authenticated using ((select auth.uid()) = id);
create trigger set_updated_at_market_wallets before update on public.market_wallets for each row execute function public.set_current_timestamp_updated_at();
create or replace function public.handle_new_profile_wallet() returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin insert into public.market_wallets (id, balance) values (new.id, 0) on conflict (id) do nothing; return new; end;
$$;
create trigger on_profile_created_create_wallet after insert on public.profiles for each row execute function public.handle_new_profile_wallet();

create or replace function public.market_shipping_options_valid(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 12 then false
    else
      not exists (
        select 1 from jsonb_array_elements(p) as o
        where jsonb_typeof(o) <> 'object'
           or (case when jsonb_typeof(o) = 'object' then (select count(*) from jsonb_object_keys(o)) else 0 end) <> 3
           or coalesce(o ->> 'to', '') !~ '^[A-Z]{2}$'
           or jsonb_typeof(o -> 'to') is distinct from 'string'
           or jsonb_typeof(o -> 'price') is distinct from 'number'
           or (case when jsonb_typeof(o -> 'price') = 'number' then (o ->> 'price')::numeric else -1 end) < 0
           or (case when jsonb_typeof(o -> 'price') = 'number' then (o ->> 'price')::numeric else 0 end) > 1000000
           or jsonb_typeof(o -> 'days') is distinct from 'number'
           or (case when jsonb_typeof(o -> 'days') = 'number' then (o ->> 'days')::numeric else 0 end) not between 1 and 180
           or (case when jsonb_typeof(o -> 'days') = 'number' then (o ->> 'days')::numeric <> floor((o ->> 'days')::numeric) else true end)
      )
      and (select count(distinct e ->> 'to') from jsonb_array_elements(p) as e) = jsonb_array_length(p)
  end;
$$;
revoke all on function public.market_shipping_options_valid(jsonb) from public, anon;
grant execute on function public.market_shipping_options_valid(jsonb) to authenticated;

create table public.market_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) >= 3 and char_length(name) <= 150),
  price numeric(10, 2) not null check (price >= 0.10),
  category text not null check (category in ('apparel', 'guides', 'services', 'gastronomy', 'art')),
  description text not null check (char_length(description) >= 10),
  image text not null,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  rating numeric(3, 2) default 5.00 check (rating >= 1.00 and rating <= 5.00),
  sales_count integer not null default 0 check (sales_count >= 0),
  is_digital boolean not null default false,
  status text not null default 'active' check (status in ('active', 'inactive', 'sold_out')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  condition text not null default 'new' check (condition in ('new', 'like_new', 'used', 'refurbished')),
  brand text check (brand is null or char_length(brand) between 1 and 60),
  is_imported boolean not null default false,
  imported_from text check (imported_from is null or (is_imported and imported_from ~ '^[A-Z]{2}$')),
  location_country text check (location_country is null or location_country ~ '^[A-Z]{2}$'),
  location_city text check (location_city is null or char_length(location_city) between 1 and 80),
  pickup_available boolean not null default false,
  local_contact boolean not null default false,
  shipping_options jsonb not null default '[]'::jsonb check (public.market_shipping_options_valid(shipping_options)),
  constraint market_items_digital_delivery_check
    check (not is_digital or (shipping_options = '[]'::jsonb and not pickup_available and not local_contact))
);
create index idx_market_items_status_category on public.market_items (status, category);
create index idx_market_items_seller on public.market_items (seller_id);
alter table public.market_items enable row level security;
grant select, insert, update, delete on public.market_items to authenticated;
create policy "Anyone authenticated can view active listings" on public.market_items for select to authenticated
  using (status = 'active' or (select auth.uid()) = seller_id);
create policy "Users can create their own listings" on public.market_items for insert to authenticated
  with check ((select auth.uid()) = seller_id);
create policy "Sellers can update their own listings" on public.market_items for update to authenticated
  using ((select auth.uid()) = seller_id) with check ((select auth.uid()) = seller_id);
create policy "Sellers can delete their own listings" on public.market_items for delete to authenticated
  using ((select auth.uid()) = seller_id);
create policy compliance_gate_insert_market_items on public.market_items as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));
create policy compliance_gate_update_market_items on public.market_items as restrictive for update to authenticated
  using (not (select public.has_pending_compliance()));
create policy market_items_select_public on public.market_items for select to anon using (status = 'active');
create trigger set_updated_at_market_items before update on public.market_items for each row execute function public.set_current_timestamp_updated_at();

create table public.market_purchases (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references public.market_items(id) on delete set null,
  item_name text not null,
  price_paid numeric(10, 2) not null check (price_paid >= 0),
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  is_digital boolean not null default false,
  shipping_address text, contact_phone text,
  status text not null default 'completed' check (status in ('pending', 'processing', 'completed', 'cancelled')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index idx_market_purchases_buyer on public.market_purchases (buyer_id);
create index idx_market_purchases_seller on public.market_purchases (seller_id);
alter table public.market_purchases enable row level security;
grant select on public.market_purchases to authenticated;
create policy "Buyers and Sellers can view their related purchases" on public.market_purchases for select to authenticated
  using ((select auth.uid()) = buyer_id or (select auth.uid()) = seller_id);
create policy compliance_gate_insert_market_purchases on public.market_purchases as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));
create policy compliance_gate_update_market_purchases on public.market_purchases as restrictive for update to authenticated
  using (not (select public.has_pending_compliance()));
create trigger set_updated_at_market_purchases before update on public.market_purchases for each row execute function public.set_current_timestamp_updated_at();

-- The cart's target column (20261007160000), which the new read policy on market_items looks at.
alter table public.saved_items add column if not exists market_item_id uuid references public.market_items(id) on delete cascade;
create unique index if not exists idx_unique_user_market_item on public.saved_items (user_id, market_item_id) where market_item_id is not null;

-- What the old form left behind, for the migration's data move to be proven: a hidden listing by a
-- seller with no organization (its sub-category and currency in the description's suffix), and one
-- completed purchase of it. Fixed ids, so business_market_authorization.sql can look at them.
insert into auth.users (id, email) values ('0a000000-0000-4000-8000-00000000000a', 'legacy-seller@market-shim.invalid');
insert into public.profiles (id, full_name) values ('0a000000-0000-4000-8000-00000000000a', 'Legacy Seller');
insert into public.market_items (id, name, price, category, description, image, seller_id, status, sales_count)
values ('0b000000-0000-4000-8000-00000000000b', 'Ténis antigos', 125, 'apparel',
        E'Ténis novos, nunca usados.\n\n[cat:tenis_sapatilhas][cur:USD]', 'https://immitrip.com/t.jpg',
        '0a000000-0000-4000-8000-00000000000a', 'inactive', 1);
insert into public.market_purchases (id, item_id, item_name, price_paid, buyer_id, seller_id, is_digital, shipping_address, status)
values ('0c000000-0000-4000-8000-00000000000c', '0b000000-0000-4000-8000-00000000000b', 'Ténis antigos', 125,
        '0a000000-0000-4000-8000-00000000000a', '0a000000-0000-4000-8000-00000000000a', false, 'Rua Antiga, 1', 'completed');

-- The journey the relocated person consents to share progress from (production columns after
-- 20261022100000_immitrip_relocation_foundation.sql): the stage and the action-plan task states.
create table if not exists public.journey_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  current_stage text,
  destination_country text,
  updated_at timestamptz not null default now()
);
create table if not exists public.journey_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  status text not null default 'todo',
  is_completed boolean not null default false,
  due_date date,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.journey_profiles enable row level security;
alter table public.journey_tasks enable row level security;
revoke all on public.journey_profiles, public.journey_tasks from anon, authenticated;

-- Panfilo.ai's metering as Panfilo.ai for business reads it (20260726000000, 20260814120000,
-- 20260814130000, 20261003120000 and 20261005160000): what a feature is, what a model costs, what one
-- credit is worth, the platform's Panfilo.ai plans (their caps), and the credits-for-tokens rule.
create table if not exists public.ai_credit_costs (
  feature_key text primary key, credit_cost integer not null default 1 check (credit_cost > 0), is_advanced boolean not null default false
);
insert into public.ai_credit_costs (feature_key, credit_cost, is_advanced) values ('glm_chat', 1, false), ('gemini_generate', 10, true)
on conflict (feature_key) do nothing;
create table if not exists public.ai_model_prices (
  model_id text primary key, label text not null, input_usd_per_mtok numeric(12, 6) not null, output_usd_per_mtok numeric(12, 6) not null,
  is_active boolean not null default true,
  long_context_tokens integer, long_input_usd_per_mtok numeric(12, 6), long_output_usd_per_mtok numeric(12, 6)
);
alter table public.ai_model_prices add column if not exists long_context_tokens integer;
alter table public.ai_model_prices add column if not exists long_input_usd_per_mtok numeric(12, 6);
alter table public.ai_model_prices add column if not exists long_output_usd_per_mtok numeric(12, 6);
insert into public.ai_model_prices (model_id, label, input_usd_per_mtok, output_usd_per_mtok) values
  ('@cf/zai-org/glm-5.3-flash', 'GLM-5.3-Flash', 0.15, 0.50), ('@cf/zai-org/glm-4.7-flash', 'GLM-4.7-Flash', 0.0605, 0.40)
on conflict (model_id) do nothing;
create table if not exists public.ai_settings (
  id boolean primary key default true check (id), credit_value_usd numeric(12, 6) not null default 0.001,
  reservation_ttl_minutes integer not null default 15, max_input_tokens integer not null default 200000, max_output_tokens integer not null default 16384
);
insert into public.ai_settings (id) values (true) on conflict (id) do nothing;
create table if not exists public.ai_plans (
  id uuid primary key default gen_random_uuid(), code text not null unique, name text not null,
  session_window_hours integer not null default 5, session_limit integer not null default 0, weekly_limit integer not null default 0,
  weekly_advanced_limit integer not null default 0, is_default boolean not null default false, is_active boolean not null default true,
  sort_order integer not null default 100
);
insert into public.ai_plans (code, name, session_limit, weekly_limit, weekly_advanced_limit, is_default, sort_order) values
  ('passaporte', 'Passaporte', 150, 1200, 100, true, 10), ('visa', 'Visa', 300, 2500, 250, false, 20)
on conflict (code) do nothing;
create or replace function public.ai_credits_for_tokens(p_model_id text, p_input_tokens bigint, p_output_tokens bigint)
returns integer language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare
  v_price public.ai_model_prices%rowtype;
  v_credit_value numeric;
begin
  select * into v_price from public.ai_model_prices where model_id = p_model_id;
  if not found then
    raise exception 'Modelo de IA sem preço configurado: %', p_model_id using errcode = 'P0002';
  end if;
  select credit_value_usd into v_credit_value from public.ai_settings where id;
  if v_price.long_context_tokens is not null and greatest(p_input_tokens, 0) > v_price.long_context_tokens then
    return greatest(1, ceil(((greatest(p_input_tokens, 0) * v_price.long_input_usd_per_mtok + greatest(p_output_tokens, 0) * v_price.long_output_usd_per_mtok) / 1000000.0) / v_credit_value))::integer;
  end if;
  return greatest(1, ceil(((greatest(p_input_tokens, 0) * v_price.input_usd_per_mtok + greatest(p_output_tokens, 0) * v_price.output_usd_per_mtok) / 1000000.0) / v_credit_value))::integer;
end;
$$;

-- The places and interests a member shows on their profile, as the audience snapshot of Panfilo.ai for
-- business reads them (20260806140000 interests, the geography work's country_code and
-- 20261009240000 destination_country_code).
alter table public.profiles add column if not exists country_code text;
alter table public.profiles add column if not exists destination_country_code text;
alter table public.profiles add column if not exists interests text[] not null default '{}'::text[];
