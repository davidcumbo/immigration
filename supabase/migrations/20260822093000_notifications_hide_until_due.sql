-- A scheduled notification must stay invisible until it is due.
--
-- The bug: the day-before event reminder added in 20260821210000 is written at
-- registration time with scheduled_for set to the eve of the event, and
-- dispatch_pending_notification_emails() correctly holds the EMAIL back until
-- then. But the in-app list reads public.notifications directly and filtered
-- only on user_id, so the row itself was visible the moment it was created —
-- a member registering on the 22nd for an event on the 28th immediately saw
-- "O evento é amanhã." in their notifications, and it counted toward the
-- unread badge. The email was never wrongly sent; only the in-app row leaked.
--
-- Fixed here rather than in the page query because scheduled_for already means
-- "do not act on this yet" for the dispatcher, and every read path should
-- agree without re-deriving the rule. Verified before changing: event_reminder
-- is the ONLY type in this table with scheduled_for ahead of created_at, so no
-- existing notification changes visibility.
--
-- The dispatcher is unaffected: it is SECURITY DEFINER and bypasses RLS, so it
-- still sees pending future rows in order to send them when they come due.

-- Readable only once due. A null scheduled_for means "no schedule", i.e. now.
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and (scheduled_for is null or scheduled_for <= now())
  );

drop policy if exists notifications_select_business_owner on public.notifications;
create policy notifications_select_business_owner on public.notifications
  for select to authenticated
  using (
    business_id is not null
    and business_id in (
      select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid())
    )
    and (scheduled_for is null or scheduled_for <= now())
  );

-- The same cutoff on UPDATE, which matters for one specific reason: the
-- notifications page marks everything read with a blanket
-- update(is_read=true).eq(user_id). Without this, that would flip a not-yet-due
-- reminder to read while it was still hidden, so it would surface on the eve of
-- the event already marked as read and never raise the unread badge — quietly
-- defeating the reminder it exists to deliver.
drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and (scheduled_for is null or scheduled_for <= now())
  )
  with check (
    user_id = (select auth.uid())
    and (scheduled_for is null or scheduled_for <= now())
  );
