-- Follow-up to 20260807150000_cron_jobs_to_daily.sql (same day): owner asked to
-- keep reservation emails responsive. dispatch_pending_notification_emails() is
-- the single dispatcher for every notification type (booking_request,
-- appointment_reminder, journey_documents_reminder), so daily would have
-- delayed the "new booking request" email to business owners by up to 24h, and
-- create_booking_reminders()'s "1 hour before" window only produces a real
-- reminder when evaluated close to that mark — daily broke it outright.
--
-- Reverts both to the 5-minute cadence already validated earlier today
-- (0.08-0.48s runs, after the original every-1-minute misconfiguration that
-- caused the 2026-08-07 outage was fixed) — NOT back to every-1-minute.
-- delete-expired-turism-post (unrelated to bookings/email) stays daily.
SELECT cron.schedule(
  'booking-reminders',
  '*/5 * * * *',
  $$ SELECT public.create_booking_reminders(); $$
);

SELECT cron.schedule(
  'dispatch-notification-emails',
  '2-59/5 * * * *',
  $$ SELECT public.dispatch_pending_notification_emails(); $$
);
