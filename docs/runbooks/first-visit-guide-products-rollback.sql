-- Rollback of 20261107190000_first_visit_guide_products.sql: HIMMIH Ads and Business lose their guide;
-- the social app's guide (20261107180000) is untouched. The members' Ads and Business progress is deleted
-- first, so the chapter list can go back to the social app's 22 names without a row outside it. Until the
-- functions return, the two apps' gateways answer an error and their guides show nothing. Rehearsed inside
-- BEGIN ... ROLLBACK by supabase/tests/first_visit_guide_live.mjs --products. Apply it as one statement,
-- then delete the row 20261107190000 from supabase_migrations.schema_migrations in the same transaction.

delete from public.first_visit_guide_progress where left(chapter, 4) in ('ads_', 'biz_');

drop function if exists public.ads_guide_set(text, integer, boolean);
drop function if exists public.ads_guide_get();
drop function if exists public.business_guide_set(text, integer, boolean);
drop function if exists public.business_guide_get();
drop function if exists public.first_visit_guide_scoped(jsonb, text);

create or replace function public.first_visit_guide_chapters()
returns text[]
language sql
immutable
parallel safe
as $$
  select array['feed', 'menu', 'journey', 'interview', 'read_aloud', 'community', 'country_community', 'communities',
               'groups', 'group', 'relationships', 'jobs', 'talent', 'specialists', 'services', 'market',
               'events', 'event_create', 'shorts', 'pins', 'turismo', 'accessibility']::text[]
$$;
