-- public.notifications for a test database that has none (the Ads one), with the columns every
-- producer writes, as production has them (the same slice as business_local_shim.sql and
-- relocation_local_shim.sql). Used by supabase/tests/run_ads_db_tests.sh before
-- 20261107100000_payment_decision_notices.sql, whose Ads deposit notices land here.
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
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
