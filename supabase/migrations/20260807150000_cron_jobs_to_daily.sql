-- Owner request 2026-08-07: reduce every cron job to once daily to free up CPU
-- headroom on the Micro-tier instance. 3 of 6 jobs were already daily
-- (delete-expired-topics 03:00, delete-notifications-old 01:00,
-- journey-document-reminders 09:00) — this brings the remaining 3 in line.
--
-- Superseded minutes later by 20260807150500_restore_booking_email_cron_frequency.sql
-- for booking-reminders/dispatch-notification-emails — see that file. Only
-- delete-expired-turism-post's move to daily stuck.
SELECT cron.schedule(
  'delete-expired-turism-post',
  '0 4 * * *',
  $$ select public.delete_expired_turism_post(); $$
);

SELECT cron.schedule(
  'booking-reminders',
  '0 5 * * *',
  $$ SELECT public.create_booking_reminders(); $$
);

SELECT cron.schedule(
  'dispatch-notification-emails',
  '0 6 * * *',
  $$ SELECT public.dispatch_pending_notification_emails(); $$
);
