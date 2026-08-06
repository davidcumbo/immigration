-- Makes every notification (in-app AND email) clickable to the relevant page,
-- Facebook/Instagram-style, instead of always landing on the generic
-- /notifications list.

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS link_path text;

-- Moderation notifications: link straight to the moderated item.
CREATE OR REPLACE FUNCTION public.moderate_post(p_post_id uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_author uuid;
  v_business uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if p_status not in ('pending', 'approved', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select author_id, business_id into v_author, v_business
  from public.posts where id = p_post_id;

  if not found then
    raise exception 'Post not found' using errcode = 'P0002';
  end if;

  update public.posts
     set status = p_status,
         moderated_at = now(),
         moderated_by = v_uid,
         moderation_note = v_note
   where id = p_post_id;

  if p_status = 'approved' then
    v_title := 'Publicação aprovada';
    v_body := coalesce(v_note, 'A sua publicação foi aprovada e já está visível no feed.');
  elsif p_status = 'rejected' then
    v_title := 'Publicação rejeitada';
    v_body := coalesce(v_note, 'A sua publicação não foi aprovada pela equipa.');
  else
    v_title := 'Publicação em revisão';
    v_body := coalesce(v_note, 'A sua publicação voltou para revisão da equipa.');
  end if;

  if v_author is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_author,
      v_business,
      'post_moderation',
      v_title,
      v_body,
      'sent',
      '/post/' || p_post_id::text,
      'post_moderation:' || p_post_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('post_id', p_post_id, 'status', p_status, 'notified', v_author is not null);
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_business(p_business_id uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select owner_id into v_owner from public.business_profiles where id = p_business_id;
  if not found then
    raise exception 'Business not found' using errcode = 'P0002';
  end if;

  update public.business_profiles
     set status = p_status,
         is_verified = (p_status = 'active'),
         admin_message = v_note,
         updated_at = now()
   where id = p_business_id;

  if p_status = 'active' then
    v_title := 'Página de negócio aprovada';
    v_body := coalesce(v_note, 'A sua página de negócio foi aprovada e já está visível na plataforma.');
  elsif p_status = 'rejected' then
    v_title := 'Página de negócio rejeitada';
    v_body := coalesce(v_note, 'A sua página de negócio não foi aprovada pela equipa.');
  else
    v_title := 'Página de negócio em revisão';
    v_body := coalesce(v_note, 'A sua página de negócio voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner,
      p_business_id,
      'business_moderation',
      v_title,
      v_body,
      'sent',
      '/specialists/' || p_business_id::text,
      'business_moderation:' || p_business_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('business_id', p_business_id, 'status', p_status, 'notified', v_owner is not null);
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_service(p_service_id uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_biz uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select business_id into v_biz from public.services where id = p_service_id;
  if not found then
    raise exception 'Service not found' using errcode = 'P0002';
  end if;
  select owner_id into v_owner from public.business_profiles where id = v_biz;

  update public.services
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_service_id;

  if p_status = 'active' then
    v_title := 'Serviço aprovado';
    v_body := coalesce(v_note, 'O seu serviço foi aprovado e já está visível.');
  elsif p_status = 'rejected' then
    v_title := 'Serviço rejeitado';
    v_body := coalesce(v_note, 'O seu serviço não foi aprovado pela equipa.');
  else
    v_title := 'Serviço em revisão';
    v_body := coalesce(v_note, 'O seu serviço voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner, v_biz, 'service_moderation', v_title, v_body, 'sent',
      '/specialists/' || v_biz::text,
      'service_moderation:' || p_service_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('service_id', p_service_id, 'status', p_status, 'notified', v_owner is not null);
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_menu(p_menu_id uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_biz uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select business_id into v_biz from public.interactive_menus where id = p_menu_id;
  if not found then
    raise exception 'Menu not found' using errcode = 'P0002';
  end if;
  select owner_id into v_owner from public.business_profiles where id = v_biz;

  update public.interactive_menus
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_menu_id;

  if p_status = 'active' then
    v_title := 'Menu de serviços aprovado';
    v_body := coalesce(v_note, 'O seu menu de serviços foi aprovado e já está visível.');
  elsif p_status = 'rejected' then
    v_title := 'Menu de serviços rejeitado';
    v_body := coalesce(v_note, 'O seu menu de serviços não foi aprovado pela equipa.');
  else
    v_title := 'Menu de serviços em revisão';
    v_body := coalesce(v_note, 'O seu menu de serviços voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, business_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner, v_biz, 'menu_moderation', v_title, v_body, 'sent',
      '/specialists/' || v_biz::text,
      'menu_moderation:' || p_menu_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('menu_id', p_menu_id, 'status', p_status, 'notified', v_owner is not null);
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_accommodation(p_accommodation_id uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_title text;
  v_body text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin only' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'active', 'rejected') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  select owner_id into v_owner from public.accommodations where id = p_accommodation_id;
  if not found then
    raise exception 'Accommodation not found' using errcode = 'P0002';
  end if;

  update public.accommodations
     set status = p_status, admin_message = v_note, moderated_at = now(), moderated_by = (select auth.uid())
   where id = p_accommodation_id;

  if p_status = 'active' then
    v_title := 'Alojamento aprovado';
    v_body := coalesce(v_note, 'O seu anúncio de alojamento foi aprovado e já está visível.');
  elsif p_status = 'rejected' then
    v_title := 'Alojamento rejeitado';
    v_body := coalesce(v_note, 'O seu anúncio de alojamento não foi aprovado pela equipa.');
  else
    v_title := 'Alojamento em revisão';
    v_body := coalesce(v_note, 'O seu anúncio de alojamento voltou para revisão da equipa.');
  end if;

  if v_owner is not null then
    insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
    values (
      v_owner, 'accommodation_moderation', v_title, v_body, 'sent',
      '/accommodations/' || p_accommodation_id::text,
      'accommodation_moderation:' || p_accommodation_id::text || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint::text
    );
  end if;

  return jsonb_build_object('accommodation_id', p_accommodation_id, 'status', p_status, 'notified', v_owner is not null);
end;
$function$;

-- Booking notifications: owner -> Dashboard bookings tab, customer -> Reservations.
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
      status, email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
    )
    VALUES (
      v_owner_id, NEW.business_id, NEW.id, 'booking_request',
      'Novo Pedido de Reserva',
      COALESCE(v_customer_name, 'Um cliente') || ' pediu uma reserva de ' ||
        COALESCE(v_service_title, 'um serviço') || ' em ' || COALESCE(v_business_name, 'o seu negócio') ||
        '. Aceite ou recuse no seu Dashboard.',
      'pending', 'pending',
      jsonb_build_object('kind', 'booking_request', 'customer_name', v_customer_name, 'service_title', v_service_title, 'business_name', v_business_name),
      '/dashboard?tab=professional&sub=bookings',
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

  EXECUTE 'ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY';
END;
$function$;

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
      user_id, type, title, content, status, email_status, email_params, link_path, scheduled_for, is_read, dedupe_key
    )
    VALUES (
      v_user.id, 'journey_documents_reminder',
      'Documentos pendentes na sua jornada',
      'Tem ' || v_user.missing_count || ' documento(s) por concluir na sua jornada: ' || v_user.titles || '.',
      'pending', 'pending',
      jsonb_build_object('kind', 'journey_docs', 'missing_count', v_user.missing_count, 'titles', v_user.titles),
      '/my-journey',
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

-- Email CTA now deep-links via link_path instead of always /notifications.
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
      'from', 'IMMI-way <noreply@immitrip.com>',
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
