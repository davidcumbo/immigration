-- Rollback of 20261025100000_admin_dashboard_overview.sql (the staff console's "Geral" in one read).
-- The function is additive and read-only: dropping it only empties the console's admin dashboard
-- (the tab shows its error and a retry). Roll the console's frontend back first, then run this.
drop function if exists public.admin_dashboard_overview();
