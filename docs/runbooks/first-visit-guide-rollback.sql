-- Rollback of 20261107180000_first_visit_guide.sql: the first-visit guide's progress, functions and switch go away.
-- Nothing else depends on them: until the Worker sees the functions again it answers 404 GUIDE_OFF and the app shows no
-- bubble (src/guide/GuideHost.tsx). The members' progress is deleted with the table; this device's copy in each browser
-- stays and does no harm. Rehearsed inside BEGIN ... ROLLBACK by supabase/tests/first_visit_guide_live.mjs.
-- Apply it as one statement, then delete the row 20261107180000 from supabase_migrations.schema_migrations in the
-- same transaction.
--
-- To silence the guide WITHOUT losing anyone's progress, do not roll back: switch it off instead —
--   update public.platform_settings set bool_value = false where key = 'first_visit_guide_enabled';

drop function if exists public.first_visit_guide_set(text, integer, boolean);
drop function if exists public.first_visit_guide_get();
drop table if exists public.first_visit_guide_progress;
drop function if exists public.first_visit_guide_chapters();
delete from public.platform_settings where key = 'first_visit_guide_enabled';
