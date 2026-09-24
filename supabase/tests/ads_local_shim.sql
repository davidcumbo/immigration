-- Minimal local stand-in for the Supabase platform pieces the HIMMIH Ads migrations rely on.
-- Used ONLY by supabase/tests/run_ads_db_tests.sh against a disposable *_test database.
-- The central text-safety trigger and security-inheritance event trigger are NOT copied
-- here: the runner extracts them from the real migrations so the tests exercise them as-is.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; end if; end $$;
grant usage on schema public to anon, authenticated, service_role;
create schema auth; grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz default now(), created_at timestamptz default now());
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
grant execute on all functions in schema auth to anon, authenticated, service_role;
-- Mirrors this project's ALTER DEFAULT PRIVILEGES: new public tables are granted to client roles.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create table public.profiles (id uuid primary key references auth.users(id), full_name text, role text default 'user', status text default 'active', is_banned boolean default false, birth_date date);
create table public.business_profiles (id uuid primary key default gen_random_uuid(), owner_id uuid references auth.users(id), name text, status text default 'active', is_verified boolean default false);
create table public.user_roles (user_id uuid primary key references auth.users(id), role text not null default 'user', financial_role text, updated_at timestamptz not null default now());
CREATE OR REPLACE FUNCTION public.is_admin() RETURNS BOOLEAN AS $$
BEGIN RETURN coalesce((SELECT role = 'admin' FROM public.profiles WHERE id = auth.uid()), false); END; $$ LANGUAGE plpgsql SECURITY DEFINER;
create or replace function public.fin_block_mutation() returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin raise exception '% is append-only; % is not permitted', tg_table_name, tg_op using errcode = '42501'; end; $$;
