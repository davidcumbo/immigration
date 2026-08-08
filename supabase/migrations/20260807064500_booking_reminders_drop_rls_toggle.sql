-- create_booking_reminders() wrapped its inserts in
--   ALTER TABLE public.notifications DISABLE ROW LEVEL SECURITY
--   ... ENABLE ROW LEVEL SECURITY
-- Three things were wrong with that:
--
--  1. It never did anything useful. The function is SECURITY DEFINER owned by
--     `postgres`, which also owns `notifications`, and the table does not have
--     FORCE ROW LEVEL SECURITY — so the owner already bypasses RLS. The toggle
--     bought nothing the function didn't have.
--
--  2. ALTER TABLE takes an ACCESS EXCLUSIVE lock, so every 5 minutes this cron
--     job briefly blocked *all* reads and writes on `notifications`. Under the
--     resource exhaustion of 2026-08-07 those runs stretched to 9s+, adding lock
--     contention on top of an already saturated instance.
--
--  3. It disabled RLS **globally**, for every session, for the duration — any
--     authenticated user querying `notifications` in that window could read
--     everyone else's. And with no exception handler between DISABLE and ENABLE,
--     a statement timeout (which did happen that morning) would have left RLS
--     switched off permanently.
--
-- Body below is the live definition with only those two EXECUTE lines removed.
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

  -- Customer: 1 hour out
  INSERT INTO public.notifications (
    user_id, business_id, booking_id, type, title, content, status,
    email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
  )
  SELECT
    b.user_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: 1 Hora',
    'Sua reserva de ' || COALESCE(s.title, 'serviço') || ' em ' || COALESCE(bp.business_name, 'o negócio') || ' começa em 1 hora!',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_1h_customer', 'service_title', s.title, 'business_name', bp.business_name),
    '/reservations',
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
    email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
  )
  SELECT
    bp.owner_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: 1 Hora',
    'A reserva de ' || COALESCE(p.full_name, 'um cliente') || ' para ' || COALESCE(s.title, 'serviço') ||
      ' começa em 1 hora.',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_1h_owner', 'customer_name', p.full_name, 'service_title', s.title),
    '/dashboard?tab=professional&sub=bookings',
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
    email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
  )
  SELECT
    b.user_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: Amanhã',
    'Você tem uma reserva de ' || COALESCE(s.title, 'serviço') || ' em ' || COALESCE(bp.business_name, 'o negócio') || ' amanhã.',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_24h_customer', 'service_title', s.title, 'business_name', bp.business_name),
    '/reservations',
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
    email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
  )
  SELECT
    bp.owner_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: Amanhã',
    'A reserva de ' || COALESCE(p.full_name, 'um cliente') || ' para ' || COALESCE(s.title, 'serviço') ||
      ' é amanhã.',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_24h_owner', 'customer_name', p.full_name, 'service_title', s.title),
    '/dashboard?tab=professional&sub=bookings',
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
END;
$function$;

-- Belt and braces: if an earlier run died between DISABLE and ENABLE, RLS is
-- still off on this table right now. Putting it back is a no-op when it is
-- already enabled.
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
