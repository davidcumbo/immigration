-- Ops backup runs (2026-12-14). Metadata for the dedicated backup-worker.
-- Clients never touch this table: reads/writes go through SECURITY DEFINER RPCs
-- that require is_admin() (which already enforces staff_second_factor_ok()).

create table if not exists public.ops_backup_runs (
  id uuid primary key default gen_random_uuid(),
  type text not null
    check (type in ('daily', 'weekly', 'manual', 'restore_test', 'retention', 'config')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running'
    check (status in ('running', 'ok', 'failed', 'untrusted', 'skipped')),
  file_path text,
  size_bytes bigint,
  checksum text,
  tables_count integer,
  error_message text,
  triggered_by text not null default 'cron',
  restore_test boolean not null default false,
  reason text,
  meta jsonb not null default '{}'::jsonb
);

create index if not exists ops_backup_runs_started_idx
  on public.ops_backup_runs (started_at desc);

create index if not exists ops_backup_runs_status_idx
  on public.ops_backup_runs (status, started_at desc);

alter table public.ops_backup_runs enable row level security;
revoke all on table public.ops_backup_runs from public, anon, authenticated;
grant select, insert, update, delete on table public.ops_backup_runs to service_role;

create or replace function public.ops_backup_run_start(
  p_type text,
  p_triggered_by text default 'cron',
  p_reason text default null,
  p_restore_test boolean default false
)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_id uuid;
begin
  if p_type is null or p_type not in ('daily', 'weekly', 'manual', 'restore_test', 'retention', 'config') then
    raise exception 'invalid backup type' using errcode = '22023';
  end if;
  insert into public.ops_backup_runs (type, triggered_by, reason, restore_test, status)
  values (p_type, coalesce(nullif(trim(p_triggered_by), ''), 'cron'), nullif(trim(p_reason), ''), coalesce(p_restore_test, false), 'running')
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.ops_backup_run_finish(
  p_id uuid,
  p_status text,
  p_file_path text default null,
  p_size_bytes bigint default null,
  p_checksum text default null,
  p_tables_count integer default null,
  p_error_message text default null,
  p_meta jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if p_status is null or p_status not in ('ok', 'failed', 'untrusted', 'skipped') then
    raise exception 'invalid backup status' using errcode = '22023';
  end if;
  update public.ops_backup_runs
     set finished_at = now(),
         status = p_status,
         file_path = coalesce(p_file_path, file_path),
         size_bytes = coalesce(p_size_bytes, size_bytes),
         checksum = coalesce(p_checksum, checksum),
         tables_count = coalesce(p_tables_count, tables_count),
         error_message = case when p_status = 'ok' then null else left(coalesce(p_error_message, error_message), 2000) end,
         meta = coalesce(p_meta, '{}'::jsonb)
   where id = p_id;
  return found;
end;
$$;

create or replace function public.ops_backup_runs_list(p_limit integer default 30)
returns setof public.ops_backup_runs
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
    select *
      from public.ops_backup_runs
     order by started_at desc
     limit v_limit;
end;
$$;

revoke all on function public.ops_backup_run_start(text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.ops_backup_run_finish(uuid, text, text, bigint, text, integer, text, jsonb) from public, anon, authenticated;
revoke all on function public.ops_backup_runs_list(integer) from public, anon, authenticated;

grant execute on function public.ops_backup_run_start(text, text, text, boolean) to service_role;
grant execute on function public.ops_backup_run_finish(uuid, text, text, bigint, text, integer, text, jsonb) to service_role;
grant execute on function public.ops_backup_runs_list(integer) to authenticated, service_role;
