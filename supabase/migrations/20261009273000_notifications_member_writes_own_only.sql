-- ════════════════════════════════════════════════════════════════════════════════════════
-- Notifications: a member reads, marks read and deletes only what is addressed to them
-- ════════════════════════════════════════════════════════════════════════════════════════
--
-- THE GAP (live policies, read from pg_policy on 2026-10-10). Any member may create a business page
-- (business_profiles_insert: owner_id = auth.uid()), and three policies then treated owning a page
-- as the right to write notifications for whoever the row names:
--   notifications_insert_own_or_business  INSERT  user_id = auth.uid() OR business_id is one of my pages
--   notifications_update_business_owner   UPDATE  business_id is one of my pages (any column, any user_id)
--   notifications_delete_business_owner   DELETE  business_id is one of my pages
-- So any member could write a notification, with a title, text and link of their choosing, into ANY
-- account; rewrite, re-address, mark read or delete every notification carrying their page's id,
-- including the booking reminders create_booking_reminders() writes to CUSTOMERS with that id (the
-- business page's "mark all read" did mark them read); and, through notifications_select_business_owner,
-- read those customers' reminders. The review of 20261009270000 reproduced it on production in an
-- aborted transaction: a page owner with is_admin() = false, as role authenticated, wrote one
-- notification for 15 other accounts and toggled them 10 times.
-- notifications_update_own carried a second, smaller gap: the table-wide UPDATE privilege let a
-- member rewrite every column of their own rows — business_id (the row then appeared on another
-- page's list), title, content, link_path, email_status and email_params (which
-- dispatch_notification_email() e-mails) — and flip is_read back and forth at will.
--
-- WHO WRITES NOTIFICATIONS LEGITIMATELY (checked 2026-10-10, repository and pg_proc):
--   * Eighteen SECURITY DEFINER functions owned by postgres, the table's owner (row security is not
--     forced, so they bypass it): business_invite_member, community_help_notify_user,
--     community_send_communication, create_booking_reminders, create_journey_document_reminders,
--     dispatch_notification_email, market_notify, moderate_accommodation, moderate_business,
--     moderate_menu, moderate_post, moderate_service, notify_new_event (trigger on events),
--     notify_new_follow, notify_owner_pending_booking (trigger on bookings), queue_event_notification,
--     shorts_notify_author, specialist_verification_notify, talent_notify. Nothing here touches them,
--     and none of them runs as the caller.
--   * The browser, as role authenticated, only to read, mark read and delete:
--       NotificationsPage  update {is_read: true} where user_id = me and is_read = false;
--                          delete where id = …; delete where user_id = me ("clear all")
--       BusinessPage       select where business_id = page; update {is_read: true} where
--                          business_id = page and is_read = false; delete where id = …
--     pg_stat_statements since 2026-09-02, role authenticated: 41 is_read updates by user_id, 14
--     deletes by id, 2 deletes by user_id — no INSERT, and no UPDATE of any other column.
--   * No Worker route, edge function, view or rule writes or reads this table.
--
-- AFTER THIS FILE, for role authenticated (anon has no privilege on this table; service_role and
-- the SECURITY DEFINER functions above are unchanged):
--   INSERT  nothing: no policy, and the INSERT privilege is revoked. This restores the design of
--           20240410_optimization ("Only triggers/functions can insert").
--   SELECT  own and due only (notifications_select_own, unchanged). A page owner no longer reads
--           other accounts' notifications that carry the page's id. Every notification the product
--           writes TO an owner about the page has user_id = that owner, so the page's list keeps all
--           of them (production: 29 of the 45 page-tagged rows; the other 16 are customers' own
--           booking reminders, of which create_booking_reminders writes the owner a separate copy).
--   UPDATE  own and due rows, only the is_read column (a column privilege), and only to true.
--   DELETE  own and due rows (notifications_delete_own). 20240413 allowed a member to delete their
--           own notifications; the live policy had lost that branch, so the notifications page's
--           delete and "clear all" did nothing on the server (16 such calls since 2026-09-02, all
--           without effect). A notification scheduled for later stays invisible, and now also
--           undeletable, until it is due — the rule notifications_update_own already applies, so
--           "clear all" cannot silently remove a reminder the member has not seen yet.
--
-- What it also means for the session pulse (20261009270000): a member's own statements on this
-- table can now only flip their OWN unread-notifications flag, once per notification the platform
-- wrote them; the trigger's per-member budget bounds the rest (see that migration).
--
-- ROLLBACK (puts back the exact live state of 2026-10-10, gap included):
--   drop policy if exists notifications_delete_own on public.notifications;
--   grant insert, update on public.notifications to authenticated;
--   drop policy if exists notifications_update_own on public.notifications;
--   create policy notifications_update_own on public.notifications for update to authenticated
--     using ((user_id = (select auth.uid())) and ((scheduled_for is null) or (scheduled_for <= now())))
--     with check ((user_id = (select auth.uid())) and ((scheduled_for is null) or (scheduled_for <= now())));
--   create policy notifications_select_business_owner on public.notifications for select to authenticated
--     using ((business_id is not null) and (business_id in (select bp.id from business_profiles bp
--       where (bp.owner_id = (select auth.uid())))) and ((scheduled_for is null) or (scheduled_for <= now())));
--   create policy notifications_insert_own_or_business on public.notifications for insert to authenticated
--     with check ((user_id = (select auth.uid())) or ((business_id is not null) and (business_id in
--       (select bp.id from business_profiles bp where (bp.owner_id = (select auth.uid()))))));
--   create policy notifications_update_business_owner on public.notifications for update to authenticated
--     using ((business_id is not null) and (business_id in (select bp.id from business_profiles bp
--       where (bp.owner_id = (select auth.uid())))))
--     with check ((business_id is not null) and (business_id in (select bp.id from business_profiles bp
--       where (bp.owner_id = (select auth.uid())))));
--   create policy notifications_delete_business_owner on public.notifications for delete to authenticated
--     using ((business_id is not null) and (business_id in (select bp.id from business_profiles bp
--       where (bp.owner_id = (select auth.uid())))));

-- ── INSERT: only the SECURITY DEFINER writers ──────────────────────────────────────────────
drop policy if exists notifications_insert_own_or_business on public.notifications;
revoke insert on public.notifications from authenticated;

-- ── SELECT: own and due (notifications_select_own stays exactly as it is) ──────────────────
drop policy if exists notifications_select_business_owner on public.notifications;

-- ── UPDATE: own and due, is_read only, and only to mark read ───────────────────────────────
drop policy if exists notifications_update_business_owner on public.notifications;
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
    and is_read
  );
revoke update on public.notifications from authenticated;
grant update (is_read) on public.notifications to authenticated;

-- ── DELETE: own and due ────────────────────────────────────────────────────────────────────
drop policy if exists notifications_delete_business_owner on public.notifications;
drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    and (scheduled_for is null or scheduled_for <= now())
  );

-- ── Fail loudly if the result is not what this file promises ───────────────────────────────
do $check$
declare
  v_policies text;
begin
  select string_agg(polname || ':' || polcmd::text, ',' order by polname) into v_policies
    from pg_policy where polrelid = 'public.notifications'::regclass;
  if v_policies is distinct from 'notifications_delete_own:d,notifications_select_own:r,notifications_update_own:w' then
    raise exception 'notifications policies are not the expected three: %', v_policies;
  end if;
  if has_table_privilege('authenticated', 'public.notifications', 'INSERT')
     or has_table_privilege('authenticated', 'public.notifications', 'UPDATE')
     or has_column_privilege('authenticated', 'public.notifications', 'user_id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.notifications', 'business_id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.notifications', 'email_status', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.notifications', 'is_read', 'UPDATE')
     or not has_table_privilege('authenticated', 'public.notifications', 'SELECT')
     or not has_table_privilege('authenticated', 'public.notifications', 'DELETE')
     or has_table_privilege('anon', 'public.notifications', 'INSERT')
     or has_table_privilege('anon', 'public.notifications', 'UPDATE')
     or has_table_privilege('anon', 'public.notifications', 'DELETE') then
    raise exception 'notifications privileges for authenticated/anon are not what this migration sets';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.notifications'::regclass) then
    raise exception 'row level security is off on public.notifications';
  end if;
end
$check$;
