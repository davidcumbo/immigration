-- Production hardening, Step 1: security cleanup ahead of the write-protection work.
--
-- (1) enforce_ad_submission_review is a BEFORE INSERT/UPDATE trigger function on
--     advertisements, but it carries an explicit ACL granting EXECUTE to PUBLIC
--     (which includes anon) in addition to authenticated/service_role/postgres.
--     Trigger firing does not check function-level EXECUTE privilege (only table
--     privileges + the trigger definer's rights matter), so this grant serves no
--     purpose and only widens the function's directly-callable surface. Revoke it.
revoke execute on function public.enforce_ad_submission_review() from public, anon;

-- (2) Four turismo_journey_* SELECT policies compare against raw auth.uid() instead
--     of (select auth.uid()), so Postgres re-evaluates it per row instead of once per
--     statement (initplan). Same fix already applied everywhere else in this schema.
drop policy if exists "Likes on readable journey comments are visible" on public.turismo_journey_comment_likes;
create policy "Likes on readable journey comments are visible"
  on public.turismo_journey_comment_likes
  for select
  using (
    exists (
      select 1
      from turismo_journey_comments c
      join turismo_journeys j on j.id = c.journey_id
      where c.id = turismo_journey_comment_likes.comment_id
        and (j.status = 'published' or (select auth.uid()) = j.user_id)
    )
  );

drop policy if exists "Comments on readable journeys are visible" on public.turismo_journey_comments;
create policy "Comments on readable journeys are visible"
  on public.turismo_journey_comments
  for select
  using (
    exists (
      select 1
      from turismo_journeys j
      where j.id = turismo_journey_comments.journey_id
        and (j.status = 'published' or (select auth.uid()) = j.user_id)
    )
  );

drop policy if exists "Readable journey reposts are visible" on public.turismo_journey_reposts;
create policy "Readable journey reposts are visible"
  on public.turismo_journey_reposts
  for select
  using (
    exists (
      select 1
      from turismo_journeys j
      where j.id = turismo_journey_reposts.journey_id
        and (j.status = 'published' or (select auth.uid()) = j.user_id)
    )
  );

drop policy if exists "Readable journey stamps are visible" on public.turismo_journey_stamps;
create policy "Readable journey stamps are visible"
  on public.turismo_journey_stamps
  for select
  using (
    exists (
      select 1
      from turismo_journeys j
      where j.id = turismo_journey_stamps.journey_id
        and (j.status = 'published' or (select auth.uid()) = j.user_id)
    )
  );
