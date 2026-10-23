-- The three tables session_pulse() reads besides notifications, for the platform suite
-- (run_platform_db_tests.sh). The session and chat suite has its own, fuller shim
-- (session_chat_local_shim.sql); this one carries only the columns the pulse reads.
create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  receiver_id uuid,
  is_read boolean not null default false
);
create table if not exists public.admin_user_messages (
  id uuid primary key default gen_random_uuid(),
  receiver_id uuid,
  is_read boolean not null default false
);
create table if not exists public.compliance_demands (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  status text not null default 'pending'
);
grant select on public.direct_messages, public.admin_user_messages, public.compliance_demands to authenticated;
