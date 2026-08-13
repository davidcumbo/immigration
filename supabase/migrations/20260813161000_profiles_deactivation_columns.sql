-- profiles was missing deactivated_until/deactivation_reason — business_profiles
-- already has both, and the existing (pre-worker) AdminPage.tsx code already
-- tried to write these exact column names for USER deactivation too
-- (confirmDeactivation's 'user' branch, handleUserAction's 'activate' branch),
-- so every admin "deactivate this user" action has been silently failing with
-- a real Postgres error since before this feature. worker_manage_user (this
-- same migration set) needs these columns to implement deactivate/activate
-- for users at parity with businesses, which also fixes that dormant bug.

alter table public.profiles
  add column if not exists deactivated_until timestamptz,
  add column if not exists deactivation_reason text;
