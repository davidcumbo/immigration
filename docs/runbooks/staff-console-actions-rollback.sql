-- Rollback of 20261025110000_staff_console_actions.sql (the console's decisions as server functions).
-- Roll the console's frontend back first (it calls these functions); then run this. The functions
-- only ever changed rows through the same rules the tables hold, so nothing else needs undoing.
drop function if exists public.staff_resolve_report(uuid, text);
drop function if exists public.staff_review_activation(uuid, text);
drop function if exists public.staff_set_business_status(uuid, text, text, integer);
