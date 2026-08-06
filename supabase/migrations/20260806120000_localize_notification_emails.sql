-- Localizes the transactional emails added in
-- 20260806110000_booking_and_journey_email_notifications.sql to the
-- recipient's profiles.preferred_language (en/pt/fr/es, same set the app UI
-- already supports via LanguageContext.tsx).
--
-- The in-app notification row (title/content, shown in NotificationsPage) is
-- left as-is (Portuguese) — that matches every other notification type in
-- this app (moderation, booking_confirmed/rejected, etc.), none of which are
-- localized today. Only the EMAIL is localized, since that's what was asked.
--
-- Mechanism: each notification now also carries a small `email_params` jsonb
-- with the raw dynamic values (names, titles, counts) plus a `kind` key
-- identifying which message shape to render. dispatch_notification_email
-- renders the subject/body from that at send time, in the recipient's
-- language, instead of reusing the Portuguese title/content.

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS email_params jsonb;

-- Pure rendering function: kind + language + params -> subject/body. No table
-- access, so nothing to secure — but revoked from PUBLIC anyway to keep this
-- internal plumbing off the API surface, consistent with the rest of this
-- feature.
CREATE OR REPLACE FUNCTION public.render_notification_email(p_kind text, p_lang text, p_params jsonb)
RETURNS TABLE(subject text, body text, cta_text text)
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_lang text := CASE WHEN p_lang IN ('en','pt','fr','es') THEN p_lang ELSE 'en' END;
  v_customer text := NULLIF(p_params->>'customer_name', '');
  v_service text := NULLIF(p_params->>'service_title', '');
  v_business text := NULLIF(p_params->>'business_name', '');
  v_missing_count text := COALESCE(p_params->>'missing_count', '0');
  v_titles text := COALESCE(p_params->>'titles', '');
BEGIN
  v_customer := COALESCE(v_customer, CASE v_lang WHEN 'pt' THEN 'Um cliente' WHEN 'fr' THEN 'Un client' WHEN 'es' THEN 'Un cliente' ELSE 'A customer' END);
  v_service := COALESCE(v_service, CASE v_lang WHEN 'pt' THEN 'um serviço' WHEN 'fr' THEN 'un service' WHEN 'es' THEN 'un servicio' ELSE 'a service' END);
  v_business := COALESCE(v_business, CASE v_lang WHEN 'pt' THEN 'o negócio' WHEN 'fr' THEN 'l''entreprise' WHEN 'es' THEN 'el negocio' ELSE 'the business' END);

  cta_text := CASE v_lang WHEN 'pt' THEN 'Ver no IMMI-way' WHEN 'fr' THEN 'Voir sur IMMI-way' WHEN 'es' THEN 'Ver en IMMI-way' ELSE 'View on IMMI-way' END;

  CASE p_kind
    WHEN 'booking_request' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Novo Pedido de Reserva'; body := v_customer || ' pediu uma reserva de ' || v_service || ' em ' || v_business || '. Aceite ou recuse no seu Dashboard.';
        WHEN 'fr' THEN subject := 'Nouvelle demande de réservation'; body := v_customer || ' a demandé une réservation pour ' || v_service || ' chez ' || v_business || '. Acceptez ou refusez depuis votre tableau de bord.';
        WHEN 'es' THEN subject := 'Nueva solicitud de reserva'; body := v_customer || ' solicitó una reserva de ' || v_service || ' en ' || v_business || '. Acepte o rechace desde su Panel.';
        ELSE subject := 'New Booking Request'; body := v_customer || ' requested a booking for ' || v_service || ' at ' || v_business || '. Accept or decline from your Dashboard.';
      END CASE;
    WHEN 'reminder_1h_customer' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: 1 Hora'; body := 'A sua reserva de ' || v_service || ' em ' || v_business || ' começa em 1 hora!';
        WHEN 'fr' THEN subject := 'Rappel : 1 heure'; body := 'Votre réservation pour ' || v_service || ' chez ' || v_business || ' commence dans 1 heure !';
        WHEN 'es' THEN subject := 'Recordatorio: 1 hora'; body := 'Su reserva de ' || v_service || ' en ' || v_business || ' comienza en 1 hora.';
        ELSE subject := 'Reminder: 1 Hour'; body := 'Your booking for ' || v_service || ' at ' || v_business || ' starts in 1 hour!';
      END CASE;
    WHEN 'reminder_24h_customer' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: Amanhã'; body := 'Tem uma reserva de ' || v_service || ' em ' || v_business || ' amanhã.';
        WHEN 'fr' THEN subject := 'Rappel : Demain'; body := 'Vous avez une réservation pour ' || v_service || ' chez ' || v_business || ' demain.';
        WHEN 'es' THEN subject := 'Recordatorio: Mañana'; body := 'Tiene una reserva de ' || v_service || ' en ' || v_business || ' mañana.';
        ELSE subject := 'Reminder: Tomorrow'; body := 'You have a booking for ' || v_service || ' at ' || v_business || ' tomorrow.';
      END CASE;
    WHEN 'reminder_1h_owner' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: 1 Hora'; body := 'A reserva de ' || v_customer || ' para ' || v_service || ' começa em 1 hora.';
        WHEN 'fr' THEN subject := 'Rappel : 1 heure'; body := 'La réservation de ' || v_customer || ' pour ' || v_service || ' commence dans 1 heure.';
        WHEN 'es' THEN subject := 'Recordatorio: 1 hora'; body := 'La reserva de ' || v_customer || ' para ' || v_service || ' comienza en 1 hora.';
        ELSE subject := 'Reminder: 1 Hour'; body := v_customer || E'’s booking for ' || v_service || ' starts in 1 hour.';
      END CASE;
    WHEN 'reminder_24h_owner' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Lembrete: Amanhã'; body := 'A reserva de ' || v_customer || ' para ' || v_service || ' é amanhã.';
        WHEN 'fr' THEN subject := 'Rappel : Demain'; body := 'La réservation de ' || v_customer || ' pour ' || v_service || ' est demain.';
        WHEN 'es' THEN subject := 'Recordatorio: Mañana'; body := 'La reserva de ' || v_customer || ' para ' || v_service || ' es mañana.';
        ELSE subject := 'Reminder: Tomorrow'; body := v_customer || E'’s booking for ' || v_service || ' is tomorrow.';
      END CASE;
    WHEN 'journey_docs' THEN
      CASE v_lang
        WHEN 'pt' THEN subject := 'Documentos pendentes na sua jornada'; body := 'Tem ' || v_missing_count || ' documento(s) por concluir na sua jornada: ' || v_titles || '.';
        WHEN 'fr' THEN subject := 'Documents en attente dans votre parcours'; body := 'Vous avez ' || v_missing_count || ' document(s) à compléter dans votre parcours : ' || v_titles || '.';
        WHEN 'es' THEN subject := 'Documentos pendientes en su proceso'; body := 'Tiene ' || v_missing_count || ' documento(s) por completar en su proceso: ' || v_titles || '.';
        ELSE subject := 'Pending documents in your journey'; body := 'You have ' || v_missing_count || ' document(s) to complete in your journey: ' || v_titles || '.';
      END CASE;
    ELSE
      subject := NULL; body := NULL;
  END CASE;

  RETURN NEXT;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.render_notification_email(text, text, jsonb) FROM PUBLIC, anon, authenticated;

-- Re-point the sender at the localized renderer instead of the Portuguese
-- title/content columns. Falls back to 'failed' if a notification predates
-- this change or has no email_params (defensive — every current insert path
-- populates it).
CREATE OR REPLACE FUNCTION public.dispatch_notification_email(p_notification_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_key text;
  v_row record;
  v_rendered record;
BEGIN
  SELECT decrypted_secret INTO v_key
  FROM vault.decrypted_secrets WHERE name = 'resend_api_key';

  SELECT n.id, n.email_params, p.email AS recipient_email, p.preferred_language
  INTO v_row
  FROM public.notifications n
  JOIN public.profiles p ON p.id = n.user_id
  WHERE n.id = p_notification_id;

  IF v_key IS NULL OR v_row.recipient_email IS NULL OR v_row.email_params IS NULL THEN
    UPDATE public.notifications SET email_status = 'failed' WHERE id = p_notification_id;
    RETURN;
  END IF;

  SELECT * INTO v_rendered
  FROM public.render_notification_email(v_row.email_params->>'kind', v_row.preferred_language, v_row.email_params);

  IF v_rendered.subject IS NULL THEN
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
      'subject', v_rendered.subject,
      'html',
        '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a">' ||
        '<p>' || v_rendered.body || '</p>' ||
        '<p style="margin-top:24px"><a href="https://immitrip.com/notifications" style="color:#0f766e">' || v_rendered.cta_text || '</a></p>' ||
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

-- Owner pending-booking trigger: now also populates email_params.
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
      status, email_status, email_params, scheduled_for, is_read, dedupe_key
    )
    VALUES (
      v_owner_id, NEW.business_id, NEW.id, 'booking_request',
      'Novo Pedido de Reserva',
      COALESCE(v_customer_name, 'Um cliente') || ' pediu uma reserva de ' ||
        COALESCE(v_service_title, 'um serviço') || ' em ' || COALESCE(v_business_name, 'o seu negócio') ||
        '. Aceite ou recuse no seu Dashboard.',
      'pending', 'pending',
      jsonb_build_object('kind', 'booking_request', 'customer_name', v_customer_name, 'service_title', v_service_title, 'business_name', v_business_name),
      now(), false,
      'booking_request_' || NEW.id::text
    )
    ON CONFLICT (dedupe_key) DO NOTHING;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$function$;

-- Reminder cron: same 4 inserts as before, now each also carries email_params.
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
    email_status, email_params, scheduled_for, is_read, dedupe_key
  )
  SELECT
    b.user_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: 1 Hora',
    'Sua reserva de ' || COALESCE(s.title, 'serviço') || ' em ' || COALESCE(bp.business_name, 'o negócio') || ' começa em 1 hora!',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_1h_customer', 'service_title', s.title, 'business_name', bp.business_name),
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
    email_status, email_params, scheduled_for, is_read, dedupe_key
  )
  SELECT
    bp.owner_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: 1 Hora',
    'A reserva de ' || COALESCE(p.full_name, 'um cliente') || ' para ' || COALESCE(s.title, 'serviço') ||
      ' começa em 1 hora.',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_1h_owner', 'customer_name', p.full_name, 'service_title', s.title),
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
    email_status, email_params, scheduled_for, is_read, dedupe_key
  )
  SELECT
    b.user_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: Amanhã',
    'Você tem uma reserva de ' || COALESCE(s.title, 'serviço') || ' em ' || COALESCE(bp.business_name, 'o negócio') || ' amanhã.',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_24h_customer', 'service_title', s.title, 'business_name', bp.business_name),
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
    email_status, email_params, scheduled_for, is_read, dedupe_key
  )
  SELECT
    bp.owner_id, b.business_id, b.id, 'appointment_reminder',
    'Lembrete: Amanhã',
    'A reserva de ' || COALESCE(p.full_name, 'um cliente') || ' para ' || COALESCE(s.title, 'serviço') ||
      ' é amanhã.',
    'pending', 'pending',
    jsonb_build_object('kind', 'reminder_24h_owner', 'customer_name', p.full_name, 'service_title', s.title),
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

-- Journey document reminders: now also populates email_params.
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
      user_id, type, title, content, status, email_status, email_params, scheduled_for, is_read, dedupe_key
    )
    VALUES (
      v_user.id, 'journey_documents_reminder',
      'Documentos pendentes na sua jornada',
      'Tem ' || v_user.missing_count || ' documento(s) por concluir na sua jornada: ' || v_user.titles || '.',
      'pending', 'pending',
      jsonb_build_object('kind', 'journey_docs', 'missing_count', v_user.missing_count, 'titles', v_user.titles),
      now(), false,
      'journey_docs_reminder_' || v_user.id::text || '_' || to_char(now(), 'YYYYMMDD')
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    INSERT INTO public.journey_document_reminders (user_id, last_reminded_at)
    VALUES (v_user.id, now())
    ON CONFLICT (user_id) DO UPDATE SET last_reminded_at = now();
  END LOOP;
END;
$function$;
