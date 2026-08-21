-- Event participation emails: a confirmation when a member's place is secured,
-- and a reminder the day before the event.
--
-- Deliberately built on the notification pipeline that already exists rather
-- than a second one: notifications.email_status='pending' is picked up by
-- dispatch_pending_notification_emails() (cron 'dispatch-notification-emails',
-- every 5 min) which renders through render_notification_email() using the
-- recipient's profiles.preferred_language and posts to Resend.
--
-- NO NEW CRON JOB. The day-before reminder is just a notification row written
-- ahead of time with scheduled_for = <event day - 1>, and the existing
-- dispatcher already refuses to send anything whose scheduled_for is still in
-- the future. This matters on this project: the instance is free-tier with
-- cron.use_background_workers=off, and an over-frequent job has taken the whole
-- site down before (2026-08-07). Reusing the dispatcher adds zero cron load.

-- ---------------------------------------------------------------------------
-- 1. Email templates for the two new kinds, in all four supported languages
-- ---------------------------------------------------------------------------

create or replace function public.render_notification_email(p_kind text, p_lang text, p_params jsonb)
returns table (subject text, body text, cta_text text)
language plpgsql
stable
set search_path = pg_catalog, public
as $fn$
DECLARE
  v_lang text := CASE WHEN p_lang IN ('en','pt','fr','es') THEN p_lang ELSE 'en' END;
  v_customer text := NULLIF(p_params->>'customer_name', '');
  v_service text := NULLIF(p_params->>'service_title', '');
  v_business text := NULLIF(p_params->>'business_name', '');
  v_missing_count text := COALESCE(p_params->>'missing_count', '0');
  v_titles text := COALESCE(p_params->>'titles', '');
  v_event text := NULLIF(p_params->>'event_title', '');
  v_city text := NULLIF(p_params->>'event_city', '');
  v_date text := NULLIF(p_params->>'event_date', '');
  v_time text := NULLIF(p_params->>'event_time', '');
  v_venue text := NULLIF(p_params->>'event_venue', '');
  v_when text;
  v_where text;
BEGIN
  v_customer := COALESCE(v_customer, CASE v_lang WHEN 'pt' THEN 'Um cliente' WHEN 'fr' THEN 'Un client' WHEN 'es' THEN 'Un cliente' ELSE 'A customer' END);
  v_service := COALESCE(v_service, CASE v_lang WHEN 'pt' THEN 'um serviço' WHEN 'fr' THEN 'un service' WHEN 'es' THEN 'un servicio' ELSE 'a service' END);
  v_business := COALESCE(v_business, CASE v_lang WHEN 'pt' THEN 'o negócio' WHEN 'fr' THEN 'l''entreprise' WHEN 'es' THEN 'el negocio' ELSE 'the business' END);
  v_event := COALESCE(v_event, CASE v_lang WHEN 'pt' THEN 'o evento' WHEN 'fr' THEN 'l''événement' WHEN 'es' THEN 'el evento' ELSE 'the event' END);

  -- "<date> at <time>" and "<venue>, <city>", each part omitted when unknown so
  -- a sparsely-filled event never renders a dangling separator.
  v_when := COALESCE(v_date, '');
  IF v_time IS NOT NULL AND v_when <> '' THEN
    v_when := v_when || CASE v_lang WHEN 'pt' THEN ' às ' WHEN 'fr' THEN ' à ' WHEN 'es' THEN ' a las ' ELSE ' at ' END || v_time;
  ELSIF v_time IS NOT NULL THEN
    v_when := v_time;
  END IF;

  v_where := concat_ws(', ', v_venue, v_city);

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

    -- Place confirmed: sent as soon as the registration is final (immediately
    -- for an open event, or on the leader's approval for a collecting one).
    WHEN 'event_registered' THEN
      CASE v_lang
        WHEN 'pt' THEN
          subject := 'Inscrição confirmada: ' || v_event;
          body := 'A sua participação em ' || v_event || ' está confirmada.'
               || CASE WHEN v_when <> '' THEN ' Data: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Local: ' || v_where || '.' ELSE '' END
               || ' Enviaremos um lembrete na véspera.';
        WHEN 'fr' THEN
          subject := 'Inscription confirmée : ' || v_event;
          body := 'Votre participation à ' || v_event || ' est confirmée.'
               || CASE WHEN v_when <> '' THEN ' Date : ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Lieu : ' || v_where || '.' ELSE '' END
               || ' Nous vous enverrons un rappel la veille.';
        WHEN 'es' THEN
          subject := 'Inscripción confirmada: ' || v_event;
          body := 'Su participación en ' || v_event || ' está confirmada.'
               || CASE WHEN v_when <> '' THEN ' Fecha: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Lugar: ' || v_where || '.' ELSE '' END
               || ' Le enviaremos un recordatorio el día anterior.';
        ELSE
          subject := 'Registration confirmed: ' || v_event;
          body := 'Your place at ' || v_event || ' is confirmed.'
               || CASE WHEN v_when <> '' THEN ' Date: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Venue: ' || v_where || '.' ELSE '' END
               || ' We will send you a reminder the day before.';
      END CASE;

    -- Day-before reminder: written at registration time with scheduled_for set
    -- to the eve of the event, so no extra cron job is needed to emit it.
    WHEN 'event_reminder' THEN
      CASE v_lang
        WHEN 'pt' THEN
          subject := 'Amanhã: ' || v_event;
          body := 'Lembrete: ' || v_event || ' é amanhã.'
               || CASE WHEN v_when <> '' THEN ' Data: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Local: ' || v_where || '.' ELSE '' END
               || ' Leve o seu bilhete QR para o check-in.';
        WHEN 'fr' THEN
          subject := 'Demain : ' || v_event;
          body := 'Rappel : ' || v_event || ' a lieu demain.'
               || CASE WHEN v_when <> '' THEN ' Date : ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Lieu : ' || v_where || '.' ELSE '' END
               || ' Munissez-vous de votre billet QR pour le check-in.';
        WHEN 'es' THEN
          subject := 'Mañana: ' || v_event;
          body := 'Recordatorio: ' || v_event || ' es mañana.'
               || CASE WHEN v_when <> '' THEN ' Fecha: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Lugar: ' || v_where || '.' ELSE '' END
               || ' Lleve su entrada QR para el registro.';
        ELSE
          subject := 'Tomorrow: ' || v_event;
          body := 'Reminder: ' || v_event || ' is tomorrow.'
               || CASE WHEN v_when <> '' THEN ' Date: ' || v_when || '.' ELSE '' END
               || CASE WHEN v_where <> '' THEN ' Venue: ' || v_where || '.' ELSE '' END
               || ' Bring your QR ticket for check-in.';
      END CASE;

    ELSE
      subject := NULL; body := NULL;
  END CASE;

  RETURN NEXT;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Queue both emails for one confirmed registration
-- ---------------------------------------------------------------------------

create or replace function public.queue_event_participation_emails(p_registration_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_reg record;
  v_event record;
  v_params jsonb;
  v_remind_at timestamptz;
  v_day text;
begin
  select ep.id, ep.user_id, ep.event_id, ep.status
    into v_reg
    from public.event_participants ep
   where ep.id = p_registration_id;

  -- Only a registration that is actually confirmed earns an email. A pending
  -- request has not been accepted yet, and a refused one never will be.
  if v_reg.id is null or v_reg.status <> 'inscrito' then
    return;
  end if;

  select e.id, e.title, e.city, e.venue_name, e.event_date, e.start_time
    into v_event
    from public.events e
   where e.id = v_reg.event_id;

  if v_event.id is null then
    return;
  end if;

  v_params := jsonb_build_object(
    'event_title', v_event.title,
    'event_city', v_event.city,
    'event_venue', v_event.venue_name,
    'event_date', to_char(v_event.event_date, 'DD/MM/YYYY'),
    'event_time', to_char(v_event.start_time, 'HH24:MI')
  );
  v_day := to_char(v_event.event_date, 'YYYYMMDD');

  -- (a) Confirmation, sent on the dispatcher's next pass.
  insert into public.notifications (
    user_id, type, title, content, status, email_status, email_params,
    link_path, scheduled_for, is_read, dedupe_key
  ) values (
    v_reg.user_id, 'event_registered',
    v_event.title,
    'Inscrição confirmada.',
    'pending', 'pending', v_params || jsonb_build_object('kind', 'event_registered'),
    '/eventos/' || v_event.id::text,
    now(), false,
    'event_registered_' || p_registration_id::text
  )
  on conflict (dedupe_key) do nothing;

  -- (b) Day-before reminder at 09:00 on the eve, which reads as a reminder
  -- rather than a midnight alert. The dispatcher holds it until then.
  v_remind_at := (v_event.event_date - interval '1 day') + time '09:00';

  -- Never queue a reminder that is already in the past: for an event joined
  -- within a day of starting, the confirmation above is the only mail.
  if v_remind_at > now() then
    insert into public.notifications (
      user_id, type, title, content, status, email_status, email_params,
      link_path, scheduled_for, is_read, dedupe_key
    ) values (
      v_reg.user_id, 'event_reminder',
      v_event.title,
      'O evento é amanhã.',
      'pending', 'pending', v_params || jsonb_build_object('kind', 'event_reminder'),
      '/eventos/' || v_event.id::text,
      v_remind_at, false,
      -- Keyed on the event day as well, so if the event is moved to another
      -- date a fresh reminder can still be queued for the new one.
      'event_reminder_' || p_registration_id::text || '_' || v_day
    )
    on conflict (dedupe_key) do nothing;
  end if;
end;
$fn$;

-- Internal: only the registration/approval RPCs below may queue these.
revoke all on function public.queue_event_participation_emails(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Hook it into the two places a registration becomes final
-- ---------------------------------------------------------------------------

-- (a) Open events: register_for_event() confirms immediately.
create or replace function public.register_for_event(
  p_event_id uuid,
  p_contribution numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $fn$
declare
  v_event record;
  v_registration_id uuid;
  v_code text;
  v_status text;
  v_amount numeric(14, 2);
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select id, max_participants, participant_count, contributions_enabled, contribution_currency
    into v_event
    from public.events where id = p_event_id for update;

  if not found then
    raise exception 'Evento não encontrado' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.event_participants
     where event_id = p_event_id
       and user_id = (select auth.uid())
       and status not in ('cancelou', 'rejeitado')
  ) then
    raise exception 'Já está inscrito neste evento' using errcode = '23505';
  end if;

  if v_event.max_participants is not null and v_event.participant_count >= v_event.max_participants then
    raise exception 'Este evento já atingiu o número máximo de participantes' using errcode = 'P0001';
  end if;

  if v_event.contributions_enabled then
    -- Rate limited separately from ordinary registration: a pledge creates work
    -- for a human reviewer, so request spam is the abuse worth bounding.
    perform public.community_rate_limit('contribution_request', 10, 3600);

    v_amount := round(p_contribution, 2);
    if v_amount is null or v_amount <= 0 or v_amount > 999999999.99 then
      raise exception 'Indique um valor de contribuição válido' using errcode = '22023';
    end if;
    v_status := 'pendente';
  else
    -- A pledge sent to an event that does not collect is ignored, never stored.
    v_amount := null;
    v_status := 'inscrito';
  end if;

  -- qr_code is NOT NULL, so a row always carries one. On a pending request that
  -- value is not a usable credential: my_event_qr() only returns it for
  -- 'inscrito', the column is not directly readable, check-in refuses a pending
  -- row, and approval rotates the secret before the member can ever see it.
  insert into public.event_participants (event_id, user_id, status, contribution_declared, qr_code)
  values (
    p_event_id,
    (select auth.uid()),
    v_status,
    v_amount,
    encode(extensions.gen_random_bytes(16), 'hex')
  )
  on conflict (event_id, user_id) do update set
    status = excluded.status,
    contribution_declared = excluded.contribution_declared,
    qr_code = excluded.qr_code,
    registered_at = now(),
    checkin_at = null,
    checkin_by = null
  returning id, qr_code into v_registration_id, v_code;

  -- Confirmation + day-before reminder, but only once the place is actually
  -- secured. A collecting event queues these on approval instead (see below).
  if v_status = 'inscrito' then
    perform public.queue_event_participation_emails(v_registration_id);
  end if;

  return jsonb_build_object(
    'registration_id', v_registration_id,
    -- Withheld until the request is approved.
    'code', case when v_status = 'inscrito' then v_code end,
    'status', v_status
  );
end;
$fn$;

revoke all on function public.register_for_event(uuid, numeric) from public, anon;
grant execute on function public.register_for_event(uuid, numeric) to authenticated;

-- (b) Collecting events: the leader's approval is what confirms the place.
create or replace function public.community_review_participation(
  p_registration_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $fn$
declare
  v_reg record;
  v_event record;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_contribution_id uuid;
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_decision not in ('approve', 'reject') then
    raise exception 'Decisão inválida' using errcode = '22023';
  end if;

  if v_note is not null and length(v_note) > 500 then
    raise exception 'Nota demasiado longa' using errcode = '22023';
  end if;

  select ep.* into v_reg
    from public.event_participants ep
   where ep.id = p_registration_id
   for update;

  if not found then
    raise exception 'Not authorized' using errcode = '42501';  -- never confirm existence
  end if;

  select e.id, e.country_id, e.city, e.contributions_enabled, e.contribution_currency
    into v_event
    from public.events e where e.id = v_reg.event_id;

  if not public.community_can('community.contributions.manage',
                              v_event.country_id, v_event.city, v_event.id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_reg.user_id, 'participation_review',
      p_registration_id, v_event.country_id, v_event.city, v_event.id);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('participation_review', 200, 3600);

  if v_reg.status <> 'pendente' then
    raise exception 'Este pedido já foi decidido' using errcode = 'P0001';
  end if;

  if v_decision = 'reject' then
    update public.event_participants
       set status = 'rejeitado'
     where id = p_registration_id;

    perform public.community_audit_write(
      'participation_rejected', 'success', v_reg.user_id, 'participation_review',
      p_registration_id, v_event.country_id, v_event.city, v_event.id,
      jsonb_build_object('status', 'pendente', 'declared', v_reg.contribution_declared),
      jsonb_build_object('status', 'rejeitado', 'note', v_note));

    return jsonb_build_object('ok', true, 'status', 'rejeitado');
  end if;

  -- Approve: the member becomes a participant and only now gets a QR credential.
  v_code := encode(extensions.gen_random_bytes(16), 'hex');
  update public.event_participants
     set status = 'inscrito',
         qr_code = v_code
   where id = p_registration_id;

  -- ...and the pledge becomes a confirmed contribution. Amount comes from the
  -- stored request and currency from the event — neither is ever taken from the
  -- caller, so a reviewer cannot alter what the member pledged.
  if v_event.contributions_enabled and v_reg.contribution_declared is not null then
    insert into public.community_contributions (
      event_id, user_id, registration_id, amount, currency,
      country_id, city, declared_at, confirmed_by, note
    ) values (
      v_event.id, v_reg.user_id, p_registration_id,
      v_reg.contribution_declared, v_event.contribution_currency,
      v_event.country_id, v_event.city, v_reg.registered_at, auth.uid(), v_note
    )
    returning id into v_contribution_id;
  end if;

  -- The place is confirmed only here, so this is where the member's emails are
  -- queued for a collecting event.
  perform public.queue_event_participation_emails(p_registration_id);

  perform public.community_audit_write(
    'participation_approved', 'success', v_reg.user_id, 'participation_review',
    p_registration_id, v_event.country_id, v_event.city, v_event.id,
    jsonb_build_object('status', 'pendente'),
    jsonb_build_object('status', 'inscrito',
                       'contribution_id', v_contribution_id,
                       'amount', v_reg.contribution_declared,
                       'currency', v_event.contribution_currency));

  return jsonb_build_object('ok', true, 'status', 'inscrito', 'contribution_id', v_contribution_id);
end;
$fn$;

revoke all on function public.community_review_participation(uuid, text, text) from public, anon;
grant execute on function public.community_review_participation(uuid, text, text) to authenticated;
