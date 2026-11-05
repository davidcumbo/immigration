-- push_announce_notification() (20261105130000) is a trigger function: it is only ever run by the
-- trigger on notifications, which needs no EXECUTE privilege from whoever writes the row. The
-- project's default privileges nevertheless left it executable by `authenticated`; every other
-- SECURITY DEFINER trigger function of the platform is executable by its owner and the service
-- role alone (enforce_admin_status_changes, feed_notify_edge, …), so this one is brought in line.
-- Nothing else changes: the trigger keeps firing, the registration functions keep their grants.

revoke all on function public.push_announce_notification() from public, anon, authenticated;
