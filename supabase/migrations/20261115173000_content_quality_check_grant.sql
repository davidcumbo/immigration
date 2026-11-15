-- profiles.content_quality CHECK calls content_quality_prefs_valid on every row UPDATE.
-- The function had EXECUTE revoked from authenticated (20261113120000 / 13143000 / 13170000),
-- so a member updating any own-row column — including profiles.theme (Settings › Aparência) —
-- failed with "permission denied for function content_quality_prefs_valid". The look then
-- stayed on the device only and the account kept the previous value (e.g. pink).
--
-- Same grant pattern as accessibility_prefs_valid (20261107200000): authenticated may run the
-- validator so the CHECK can pass; the SECURITY DEFINER writers stay the write path for the
-- jsonb itself. Theme / language / accessibility continue to use the profiles columns.

revoke all on function public.content_quality_prefs_valid(jsonb) from public, anon;
grant execute on function public.content_quality_prefs_valid(jsonb) to authenticated, service_role;
