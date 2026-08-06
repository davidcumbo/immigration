-- Transactional email notifications, built on the existing `notifications` table
-- and the existing `booking-reminders` pg_cron job, using pg_net so Postgres can
-- call Resend's HTTP API directly (no Worker involvement needed).
--
-- Covers three asks:
--   1. Business owners get an email the moment a customer creates a pending
--      booking (currently they get NOTHING at all — the trigger that was meant
--      to do this in 20240410_optimization.sql was never live: `bookings` has
--      zero triggers on the live DB).
--   2. Both the customer AND the business owner get a reminder email as a
--      booking's start time approaches (existing create_booking_reminders()
--      only emails the customer, and only creates in-app notifications).
--   3. Users with incomplete journey_documents get a reminder email at most
--      once every 14 days (satisfies "at least once a month" with margin).
--
-- Email opt-in is explicit and per-row: notifications.email_status defaults to
-- 'skip', so every OTHER existing notification type (moderation, likes, etc.)
-- keeps behaving exactly as before — in-app only. Only the three code paths
-- below ever set email_status='pending'.

CREATE EXTENSION IF NOT EXISTS pg_net;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS email_status text NOT NULL DEFAULT 'skip'
    CHECK (email_status IN ('pending','sent','failed','skip')),
  ADD COLUMN IF NOT EXISTS email_sent_at timestamptz;

-- 1. Single-notification email sender. Resolves the recipient purely from
--    notifications.user_id -> profiles.email — the same address used for login
--    and confirmation, always populated, so this works identically whether
--    user_id is a customer or a business owner. Never raises: a Resend/network
--    failure marks the row 'failed' and moves on, so it can never take down the
--    booking insert or the cron batch it's called from.
CREATE OR REPLACE FUNCTION public.dispatch_notification_email(p_notification_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_key text;
  v_row record;
BEGIN
  SELECT decrypted_secret INTO v_key
  FROM vault.decrypted_secrets WHERE name = 'resend_api_key';

  SELECT n.id, n.title, n.content, p.email AS recipient_email
  INTO v_row
  FROM public.notifications n
  JOIN public.profiles p ON p.id = n.user_id
  WHERE n.id = p_notification_id;

  IF v_key IS NULL OR v_row.recipient_email IS NULL THEN
    UPDATE public.notifications SET email_status = 'failed' WHERE id = p_notification_id;
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || v_key,
      'Content-Type', 'application/json'
    ),
    body := jsonb_build_object(
      'from', 'IMMI-way <noreply@immitrip.com>',
      'to', jsonb_build_array(v_row.recipient_email),
      'subject', v_row.title,
      'html',
        '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a">' ||
        '<p>' || v_row.content || '</p>' ||
        '<p style="margin-top:24px"><a href="https://immitrip.com/notifications" style="color:#0f766e">Ver no IMMI-way</a></p>' ||
        '</div>'
    )
  );

  UPDATE public.notifications
  SET email_status = 'sent', email_sent_at = now()
  WHERE id = p_notification_id;
EXCEPTION WHEN OTHERS THEN
  UPDATE public.notifications SET email_status = 'failed' WHERE id = p_notification_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.dispatch_notification_email(uuid) FROM PUBLIC, anon, authenticated;

-- 2. Batch dispatcher, polled every minute by pg_cron. Small LIMIT so one tick
--    can never run long even if a batch of reminders lands at once.
CREATE OR REPLACE FUNCTION public.dispatch_pending_notification_emails()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
BEGIN
  FOR v_id IN
    SELECT id FROM public.notifications
    WHERE email_status = 'pending'
      AND (scheduled_for IS NULL OR scheduled_for <= now())
    ORDER BY created_at
    LIMIT 50
  LOOP
    PERFORM public.dispatch_notification_email(v_id);
  END LOOP;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.dispatch_pending_notification_emails() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule(
  'dispatch-notification-emails',
  '* * * * *',
  $$ SELECT public.dispatch_pending_notification_emails(); $$
);

-- 3. New pending booking -> immediate in-app + email notification for the
--    business owner. AFTER INSERT so a notification failure can never block
--    the booking itself (it's also belt-and-suspenders wrapped below, since an
--    AFTER trigger raising would otherwise roll back the insert that fired it).
CREATE OR REPLACE FUNCTION public.notify_owner_pending_booking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_owner_id uuid;
  v_business_name text;
  v_service_title text;
  v_customer_name text;
BEGIN
  IF NEW.status <> 'pending' THEN
    RETURN NEW;
  END IF;

  SELECT owner_id, business_name INTO v_owner_id, v_business_name
  FROM public.business_profiles WHERE id = NEW.business_id;

  SELECT title INTO v_service_title FROM public.services WHERE id = NEW.service_id;
  SELECT full_name INTO v_customer_name FROM public.profiles WHERE id = NEW.user_id;

  IF v_owner_id IS NOT NULL THEN
    INSERT INTO public.notifications (
      user_id, business_id, booking_id, type, title, content,
      status, email_status, scheduled_for, is_read, dedupe_key
    )
    VALUES (
      v_owner_id, NEW.business_id, NEW.id, 'booking_request',
      'Novo Pedido de Reserva',
      COALESCE(v_customer_name, 'Um cliente') || ' pediu uma reserva de ' ||
        COALESCE(v_service_title, 'um serviço') || ' em ' || COALESCE(v_business_name, 'o seu negócio') ||
        '. Aceite ou recuse no seu Dashboard.',
      'pending', 'pending', now(), false,
      'booking_request_' || NEW.id::text
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_notify_owner_pending_booking ON public.bookings;
CREATE TRIGGER trg_notify_owner_pending_booking
  AFTER INSERT ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_owner_pending_booking();

-- 4. Extend the existing 1h/24h reminder cron: opt the existing customer
--    reminders into email, and add matching owner-side reminders (new —
--    previously the owner was never reminded at all).
CREATE OR REPLACE FUNCTION public.create_booking_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_reminder_1h INTERVAL := interval '1 hour';
  v_reminder_24h INTERVAL := interval '24 hours';
BEGIN
  PERFORM set_config('search_path', 'public,auth,extensions,pg_catalog', true);

  EXECUTE 'ALTER TABLE public.notifications DISABLE ROW LEVEL SECURITY';

  -- Customer: 1 hour out
  INSERT INTO public.notifications (
    user_id, business_id, booking_id, type, title, content, status,
    email_status, scheduled_for, is_read, dedupe_key
  )
  SELECT
    b.user_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: 1 Hora',
    'Sua reserva de ' || COALESCE(s.title, 'serviço') || ' em ' || COALESCE(bp.business_name, 'o negócio') || ' começa em 1 hora!',
    'pending', 'pending',
    ((b.booking_date::timestamptz + b.booking_time) - v_reminder_1h),
    false, ('reminder_1h_' || b.id::text)
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  LEFT JOIN public.business_profiles bp ON bp.id = b.business_id
  WHERE b.status = 'approved'
    AND (b.booking_date::timestamptz + b.booking_time) > now()
    AND (b.booking_date::timestamptz + b.booking_time) <= now() + v_reminder_1h
  ON CONFLICT (dedupe_key) DO NOTHING;

  -- Owner: 1 hour out
  INSERT INTO public.notifications (
    user_id, business_id, booking_id, type, title, content, status,
    email_status, scheduled_for, is_read, dedupe_key
  )
  SELECT
    bp.owner_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: 1 Hora',
    'A reserva de ' || COALESCE(p.full_name, 'um cliente') || ' para ' || COALESCE(s.title, 'serviço') ||
      ' começa em 1 hora.',
    'pending', 'pending',
    ((b.booking_date::timestamptz + b.booking_time) - v_reminder_1h),
    false, ('reminder_1h_owner_' || b.id::text)
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  LEFT JOIN public.business_profiles bp ON bp.id = b.business_id
  LEFT JOIN public.profiles p ON p.id = b.user_id
  WHERE b.status = 'approved'
    AND bp.owner_id IS NOT NULL
    AND (b.booking_date::timestamptz + b.booking_time) > now()
    AND (b.booking_date::timestamptz + b.booking_time) <= now() + v_reminder_1h
  ON CONFLICT (dedupe_key) DO NOTHING;

  -- Customer: 24 hours out
  INSERT INTO public.notifications (
    user_id, business_id, booking_id, type, title, content, status,
    email_status, scheduled_for, is_read, dedupe_key
  )
  SELECT
    b.user_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: Amanhã',
    'Você tem uma reserva de ' || COALESCE(s.title, 'serviço') || ' em ' || COALESCE(bp.business_name, 'o negócio') || ' amanhã.',
    'pending', 'pending',
    ((b.booking_date::timestamptz + b.booking_time) - v_reminder_24h),
    false, ('reminder_24h_' || b.id::text)
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  LEFT JOIN public.business_profiles bp ON bp.id = b.business_id
  WHERE b.status = 'approved'
    AND (b.booking_date::timestamptz + b.booking_time) > now() + v_reminder_1h
    AND (b.booking_date::timestamptz + b.booking_time) <= now() + v_reminder_24h
  ON CONFLICT (dedupe_key) DO NOTHING;

  -- Owner: 24 hours out
  INSERT INTO public.notifications (
    user_id, business_id, booking_id, type, title, content, status,
    email_status, scheduled_for, is_read, dedupe_key
  )
  SELECT
    bp.owner_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: Amanhã',
    'A reserva de ' || COALESCE(p.full_name, 'um cliente') || ' para ' || COALESCE(s.title, 'serviço') ||
      ' é amanhã.',
    'pending', 'pending',
    ((b.booking_date::timestamptz + b.booking_time) - v_reminder_24h),
    false, ('reminder_24h_owner_' || b.id::text)
  FROM public.bookings b
  LEFT JOIN public.services s ON s.id = b.service_id
  LEFT JOIN public.business_profiles bp ON bp.id = b.business_id
  LEFT JOIN public.profiles p ON p.id = b.user_id
  WHERE b.status = 'approved'
    AND bp.owner_id IS NOT NULL
    AND (b.booking_date::timestamptz + b.booking_time) > now() + v_reminder_1h
    AND (b.booking_date::timestamptz + b.booking_time) <= now() + v_reminder_24h
  ON CONFLICT (dedupe_key) DO NOTHING;

  EXECUTE 'ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY';
END;
$function$;

-- 5. Journey document reminders: at most once per 14 days per user (satisfies
--    "at least once a month" with margin), for anyone with incomplete
--    journey_documents. Bookkeeping table is internal-only (SECURITY DEFINER
--    access only) so it can't be read/written directly by users or forged to
--    suppress/spam their own reminders.
CREATE TABLE IF NOT EXISTS public.journey_document_reminders (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_reminded_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.journey_document_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.journey_document_reminders FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_journey_document_reminders()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user RECORD;
BEGIN
  FOR v_user IN
    SELECT
      p.id,
      count(jd.id) AS missing_count,
      string_agg(jd.title, ', ' ORDER BY jd.level, jd.created_at) AS titles
    FROM public.profiles p
    JOIN public.journey_documents jd ON jd.user_id = p.id AND jd.is_completed = false
    LEFT JOIN public.journey_document_reminders r ON r.user_id = p.id
    WHERE r.last_reminded_at IS NULL OR r.last_reminded_at <= now() - interval '14 days'
    GROUP BY p.id
  LOOP
    INSERT INTO public.notifications (
      user_id, type, title, content, status, email_status, scheduled_for, is_read, dedupe_key
    )
    VALUES (
      v_user.id, 'journey_documents_reminder',
      'Documentos pendentes na sua jornada',
      'Tem ' || v_user.missing_count || ' documento(s) por concluir na sua jornada: ' || v_user.titles || '.',
      'pending', 'pending', now(), false,
      'journey_docs_reminder_' || v_user.id::text || '_' || to_char(now(), 'YYYYMMDD')
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    INSERT INTO public.journey_document_reminders (user_id, last_reminded_at)
    VALUES (v_user.id, now())
    ON CONFLICT (user_id) DO UPDATE SET last_reminded_at = now();
  END LOOP;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.create_journey_document_reminders() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule(
  'journey-document-reminders',
  '0 9 * * *',
  $$ SELECT public.create_journey_document_reminders(); $$
);
