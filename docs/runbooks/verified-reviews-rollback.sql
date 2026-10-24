-- Rollback of 20261024140000_verified_specialist_reviews.sql.
--
-- Puts public.reviews back as production had it before the migration (2026-10-24: members insert,
-- edit and delete their own rows straight from the browser) and returns the legacy reviews the
-- migration moved to reviews_unverified_20261024. Reviews written since stay, without their session.
--
-- ORDER: first the frontend (redeploy the Pages deployment that preceded the verified-reviews
-- release — its tab reads and writes the table directly), THEN this script; the new tab calls
-- specialist_reviews / review_submit / review_delete, which this script drops.
--
-- Run as postgres, in one transaction (the begin/commit below). Rehearsed on production together with
-- the migration inside one rolled-back transaction before the release.

begin;
set local lock_timeout = '5s';

drop function if exists public.specialist_reviews(uuid, timestamptz, uuid, integer);
drop function if exists public.review_submit(uuid, integer, text);
drop function if exists public.review_delete(uuid);
drop function if exists public.review_json(uuid);
drop trigger if exists reviews_integrity_guard on public.reviews;
drop function if exists public.reviews_integrity_guard();

alter table public.reviews drop constraint if exists reviews_booking_id_fkey;
alter table public.reviews drop constraint if exists reviews_one_per_customer;
alter table public.reviews drop constraint if exists reviews_comment_length;
drop index if exists public.reviews_business_created_idx;
drop index if exists public.reviews_booking_idx;
create index if not exists idx_reviews_business_id on public.reviews (business_id);
alter table public.reviews
  alter column business_id drop not null,
  alter column user_id drop not null,
  alter column rating drop not null,
  alter column comment drop not null,
  alter column created_at drop not null;
alter table public.reviews
  drop column if exists booking_id,
  drop column if exists session_month,
  drop column if exists edited_at;

-- The legacy reviews, for the accounts and pages that still exist.
insert into public.reviews (id, business_id, user_id, rating, comment, created_at)
select u.id, u.business_id, u.user_id, u.rating, u.comment, u.created_at
  from public.reviews_unverified_20261024 u
 where exists (select 1 from public.business_profiles bp where bp.id = u.business_id)
   and exists (select 1 from public.profiles p where p.id = u.user_id)
on conflict (id) do nothing;

-- The member write path, as it was.
grant insert, update on public.reviews to authenticated;
drop policy if exists reviews_insert_own on public.reviews;
create policy reviews_insert_own on public.reviews for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists reviews_update_own on public.reviews;
create policy reviews_update_own on public.reviews for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists reviews_delete_own on public.reviews;
create policy reviews_delete_own on public.reviews for delete to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists compliance_gate_insert_reviews on public.reviews;
create policy compliance_gate_insert_reviews on public.reviews as restrictive for insert to authenticated
  with check (not (select public.has_pending_compliance()));
drop policy if exists compliance_gate_update_reviews on public.reviews;
create policy compliance_gate_update_reviews on public.reviews as restrictive for update to authenticated
  using (not (select public.has_pending_compliance()));

-- Checks: the table is writable by its authors again, and the RPCs are gone.
do $$
begin
  if not has_table_privilege('authenticated', 'public.reviews', 'INSERT') then
    raise exception 'rollback check: authenticated cannot insert reviews';
  end if;
  if to_regprocedure('public.review_submit(uuid,integer,text)') is not null then
    raise exception 'rollback check: review_submit still exists';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reviews' and column_name = 'booking_id') then
    raise exception 'rollback check: reviews.booking_id still exists';
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
