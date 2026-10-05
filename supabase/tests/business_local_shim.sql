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
