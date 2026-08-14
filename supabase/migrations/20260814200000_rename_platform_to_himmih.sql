-- Platform rebrand: IMMIH -> HIMMIH. Frontend copy was already renamed in
-- source; this migration catches the two places the old name lives in live
-- DB function bodies (email text sent by dispatch_notification_email/
-- render_notification_email). journey_ai_instructions.content and
-- immigration_news.source_name (handled by the previous rebrand migration,
-- 20260801120000) were checked live and contain no 'IMMIH' text today —
-- immigration_news doesn't even exist anymore (dropped), and none of the
-- 10 journey_ai_instructions rows mention the brand name — so nothing to
-- update there this round.
--
-- Bonus fix: render_notification_email's cta_text had drifted to an even
-- older brand string ("IMMI-way") that was never in the repo's migration
-- history for this function — the live DB and the repo's migration files
-- had diverged. This migration re-syncs both functions to the current
-- brand in one place.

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

  cta_text := CASE v_lang WHEN 'pt' THEN 'Ver em HIMMIH' WHEN 'fr' THEN 'Voir sur HIMMIH' WHEN 'es' THEN 'Ver en HIMMIH' ELSE 'View on HIMMIH' END;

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
  v_claimed uuid;
BEGIN
  UPDATE public.notifications
  SET email_status = 'sending'
  WHERE id = p_notification_id AND email_status = 'pending'
  RETURNING id INTO v_claimed;

  IF v_claimed IS NULL THEN
    RETURN;
  END IF;

  SELECT decrypted_secret INTO v_key
  FROM vault.decrypted_secrets WHERE name = 'resend_api_key';

  SELECT n.id, n.email_params, n.link_path, p.email AS recipient_email, p.preferred_language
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
      'from', 'HIMMIH <noreply@immitrip.com>',
      'to', jsonb_build_array(v_row.recipient_email),
      'subject', v_rendered.subject,
      'html',
        '<div style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a">' ||
        '<p>' || v_rendered.body || '</p>' ||
        '<p style="margin-top:24px"><a href="https://immitrip.com' || COALESCE(v_row.link_path, '/notifications') || '" style="color:#0f766e">' || v_rendered.cta_text || '</a></p>' ||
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
