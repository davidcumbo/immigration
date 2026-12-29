-- Minimal local stand-in for the tables the trust migrations touch.
-- Used ONLY by supabase/tests/run_trust_db_tests.sh against a disposable *_test database.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
  end if;
end $$;

grant usage on schema public to anon, authenticated, service_role;
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz,
  created_at timestamptz default now()
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
grant execute on all functions in schema auth to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key references auth.users(id),
  full_name text,
  role text default 'user',
  status text default 'active',
  avatar_url text,
  created_at timestamptz default now()
);
create table public.user_roles (
  user_id uuid primary key references auth.users(id),
  role text not null default 'user'
);
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin')
$$;
create or replace function public.worker_has_permission(p_permission text) returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select public.is_admin()
$$;

create table public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  title text,
  slug text,
  content text,
  summary text,
  cover_image text,
  author_id uuid,
  is_published boolean default true,
  is_news boolean default false
);
create table public.posts (
  id uuid primary key,
  author_id uuid references public.profiles(id),
  content text,
  title text,
  status text default 'approved',
  youtube_url text,
  moderation_note text
);
create table public.moderation_log (
  event_id uuid primary key default gen_random_uuid(),
  target_id uuid,
  user_id uuid,
  content_type text,
  verdict text
);
create table public.direct_messages (
  id uuid primary key,
  sender_id uuid references public.profiles(id),
  receiver_id uuid references public.profiles(id),
  content text,
  created_at timestamptz default now()
);
create table public.direct_message_reactions (
  message_id uuid not null references public.direct_messages (id) on delete cascade,
  user_id uuid not null,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts(id),
  story_id uuid,
  parent_id uuid,
  author_id uuid references public.profiles(id),
  content text,
  media_url text,
  likes_count integer default 0,
  created_at timestamptz default now()
);
alter table public.comments enable row level security;
create policy comments_select_open on public.comments
  for select to authenticated
  using (true);
create policy comments_insert_own on public.comments
  for insert to authenticated
  with check (author_id = (select auth.uid()));
create table public.publicity_screens (
  id uuid primary key,
  user_id uuid references public.profiles(id),
  media_url text,
  type text,
  description text,
  link text,
  public_id text,
  contact text,
  target_screen text,
  created_at timestamptz default now()
);
create table public.turismo_posts (
  id uuid primary key,
  user_id uuid references public.profiles(id),
  status text default 'ready',
  media_url text,
  media_type text,
  description text,
  created_at timestamptz default now(),
  expires_at timestamptz
);
create table public.shorts (
  id uuid primary key,
  author_user_id uuid references public.profiles(id),
  status text default 'published',
  moderation_status text default 'approved',
  moderation_reason text,
  moderated_at timestamptz,
  deleted_at timestamptz,
  constraint shorts_published_requires_media check (
    status <> 'published' or moderation_status = 'approved'
  )
);
create table public.messages (
  id uuid primary key,
  topic_id uuid,
  sender_id uuid
);
create table public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid,
  reporter_id uuid
);
create table public.group_topics (
  id uuid primary key default gen_random_uuid(),
  group_id uuid,
  created_by uuid references public.profiles(id),
  name text,
  frozen_at timestamptz,
  deleted_at timestamptz
);
create table public.dating_likes (
  liker_id uuid not null,
  liked_id uuid not null,
  primary key (liker_id, liked_id)
);
create table public.dating_profiles (
  user_id uuid primary key references public.profiles(id),
  participating boolean default false
);
create table public.business_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id),
  business_name text,
  status text default 'active',
  is_verified boolean default false,
  updated_at timestamptz default now(),
  category text,
  categories text[]
);
create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.business_profiles(id),
  title text,
  description text default '',
  session_minutes integer default 60,
  price numeric default 0,
  status text default 'pending'
);
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  business_id uuid,
  status text,
  starts_at timestamptz,
  customer_note text
);
create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  business_id uuid,
  user_id uuid,
  rating integer,
  comment text,
  created_at timestamptz default now()
);
create table public.organizations (
  id uuid primary key,
  name text,
  legal_name text,
  org_type text,
  country_code text,
  created_by uuid,
  website_url text,
  verification_status text
);
create table public.organization_members (
  organization_id uuid,
  user_id uuid,
  role text
);
create table public.organization_tax_ids (
  organization_id uuid,
  country_code text,
  tax_id text,
  updated_by uuid
);
create table public.talent_jobs (
  id uuid primary key,
  organization_id uuid,
  title text,
  description text,
  employment_type text,
  workplace text,
  country_code text,
  status text,
  created_by uuid
);
create table public.events (
  id uuid primary key,
  organizer_id uuid,
  title text
);
create table public.accommodations (
  id uuid primary key,
  owner_id uuid,
  price numeric,
  images text[],
  status text
);
create table public.market_items (
  id uuid primary key,
  seller_id uuid,
  organization_id uuid,
  name text,
  description text,
  price numeric,
  image text,
  status text,
  updated_at timestamptz default now()
);
create table public.interactive_menus (
  id uuid primary key,
  business_id uuid
);
create table public.menu_services (
  id uuid primary key default gen_random_uuid(),
  menu_id uuid,
  name text,
  description text,
  price numeric,
  time text,
  includes text[],
  requirements text[]
);
create or replace function public.market_org_owner(p_organization_id uuid)
returns uuid language sql stable as $$
  select created_by from public.organizations where id = p_organization_id
$$;
create table public.specialist_verifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid,
  legal_name text,
  country_code text,
  tax_id text,
  registration_number text,
  website_url text,
  submitted_by uuid references public.profiles(id),
  status text default 'PENDING',
  revoked_by uuid
);
create table public.specialist_verification_locations (
  verification_id uuid,
  latitude double precision,
  longitude double precision,
  accuracy_m double precision,
  located_at timestamptz
);
create or replace function public.business_account_blocked(p_uid uuid) returns boolean language sql stable as $$ select false $$;
create or replace function public.users_are_blocked(a uuid, b uuid) returns boolean language sql stable as $$ select false $$;
create or replace function public.business_normalize_tax_id(p_country text, p_tax text) returns text language sql immutable as $$ select nullif(btrim(coalesce(p_tax, '')), '') $$;
create or replace function public.business_tax_id_valid(p_country text, p_tax text) returns boolean language sql immutable as $$ select p_tax is not null and char_length(p_tax) >= 5 $$;
create or replace function public.business_website_valid(p_url text) returns boolean language sql immutable as $$ select p_url like 'https://%' $$;
create or replace function public.specialist_verification_policy(p_key text) returns boolean language sql stable as $$ select false $$;
create or replace function public.specialist_verification_log(p_action text, p_business uuid, p_verification uuid, p_actor text, p_meta jsonb) returns void language plpgsql as $$ begin return; end; $$;
create or replace function public.specialist_request_verification(
  uuid, text, text, text, text, text,
  double precision, double precision, double precision, timestamptz
) returns jsonb language sql as $$ select '{}'::jsonb $$;
create or replace function public.specialist_admin_verification_detail(p_verification_id uuid)
returns jsonb language plpgsql as $$
declare
  v_ver public.specialist_verifications%rowtype;
begin
  select * into v_ver from public.specialist_verifications where id = p_verification_id;
  return jsonb_build_object(
    'revoked_by', (select p.full_name from public.profiles p where p.id = v_ver.revoked_by)
  );
end;
$$;
create or replace function public.specialist_refuse(p_status integer, p_code text, p_message text)
returns void language plpgsql as $$
begin
  raise exception '%', p_message;
end;
$$;
-- The L0 migration patches this body in place. The needle must match production's create branch.
create or replace function public.service_save(p_payload jsonb, p_id uuid default null)
returns jsonb
language plpgsql
as $$
declare
    v_business uuid;
    v_uid uuid := auth.uid();
begin
    if v_business is null then
      perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
    end if;
    perform public.community_rate_limit('service.save', 30, 3600);
    return '{}'::jsonb;
end;
$$;
create or replace function public.booking_refuse(p_status integer, p_code text, p_message text, p_field text default null)
returns void language plpgsql as $$
begin
  raise exception '%', p_message;
end;
$$;
create or replace function public.community_rate_limit(p_action text, p_max integer, p_window integer)
returns void language plpgsql as $$
begin
  return;
end;
$$;
create table public.community_rate_limits (
  actor_id uuid not null,
  action text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (actor_id, action, window_start)
);

grant select, insert, update, delete on public.profiles to authenticated, service_role;
grant select, insert, update, delete on public.posts to authenticated, service_role;
grant select, insert, update, delete on public.direct_messages to authenticated, service_role;
grant select, insert, update, delete on public.comments to authenticated, service_role;
grant select, insert, update, delete on public.group_topics to authenticated, service_role;
grant select, insert, update, delete on public.dating_likes to authenticated, service_role;
grant select, insert, update, delete on public.dating_profiles to authenticated, service_role;
grant select, insert, update, delete on public.business_profiles to authenticated, service_role;
grant select, insert, update, delete on public.community_rate_limits to service_role;
grant select on public.user_roles to authenticated, service_role;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (
  name text primary key,
  decrypted_secret text not null
);
insert into vault.decrypted_secrets (name, decrypted_secret)
values ('journey_ai_review_signing_key', 'test-only-signing-key-0123456789abcdef0123456789')
on conflict (name) do nothing;
revoke all on vault.decrypted_secrets from public, anon, authenticated;
