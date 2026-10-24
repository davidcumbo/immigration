-- public.reviews as production has it before 20261024140000_verified_specialist_reviews.sql
-- (information_schema.columns, pg_constraint, pg_trigger, pg_policies and the table ACL read on
-- 2026-10-24), on top of platform_local_shim.sql, which created the columns the hub reads, and
-- specialist_local_shim.sql, which created reviews_public_select.
-- Used ONLY by supabase/tests/run_platform_db_tests.sh / the PGlite runner against a disposable
-- *_test database. `if not exists` throughout, like the shims before it.

alter table public.reviews add column if not exists comment text;
alter table public.reviews drop constraint if exists reviews_user_id_fkey;
alter table public.reviews
  add constraint reviews_user_id_fkey foreign key (user_id) references public.profiles(id) on delete cascade;
alter table public.reviews drop constraint if exists reviews_rating_security_check;
alter table public.reviews
  add constraint reviews_rating_security_check check (rating is null or (rating >= 1 and rating <= 5)) not valid;
create index if not exists idx_reviews_business_id on public.reviews (business_id);
create index if not exists idx_reviews_user_id on public.reviews (user_id);

-- The platform's text guard (20260825103000), a placeholder with production's privileges: the
-- runner replaces its body with the production one before any migration runs.
create or replace function public.enforce_platform_text_safety() returns trigger language plpgsql as $$ begin return new; end $$;
revoke all on function public.enforce_platform_text_safety() from public, anon, authenticated;
drop trigger if exists enforce_platform_text_safety_trigger on public.reviews;
create trigger enforce_platform_text_safety_trigger before insert or update on public.reviews
  for each row execute function public.enforce_platform_text_safety('comment', '6000');

-- Every signed-in account inserts, edits and deletes its own rows; an administrator any row.
revoke all on public.reviews from anon, authenticated;
grant select, insert, update, delete on public.reviews to authenticated;
drop policy if exists reviews_insert_own on public.reviews;
create policy reviews_insert_own on public.reviews for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists reviews_update_own on public.reviews;
create policy reviews_update_own on public.reviews for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists reviews_delete_own on public.reviews;
create policy reviews_delete_own on public.reviews for delete to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists reviews_admin_all on public.reviews;
create policy reviews_admin_all on public.reviews for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
drop policy if exists compliance_gate_insert_reviews on public.reviews;
create policy compliance_gate_insert_reviews on public.reviews as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));
drop policy if exists compliance_gate_update_reviews on public.reviews;
create policy compliance_gate_update_reviews on public.reviews as restrictive for update to authenticated
  using (not (select public.has_pending_compliance()));
