-- Two related changes to the event participation flow.
--
-- 1. events.timezone — the column the calendar export and the reminder
--    scheduler have both been working around. Until now event_date/start_time
--    were a wall-clock value with no recorded offset, so exports used RFC 5545
--    floating time and the day-before reminder fired at 09:00 UTC regardless of
--    where the event actually was. With a zone recorded, both become correct.
--
-- 2. A decision notification when a participation request is REFUSED. Accepting
--    already notified (the 'event_registered' confirmation); refusing only wrote
--    an audit row, so the member was never told. Verified on the live database
--    before this change: 2 refused registrations, 2 audit entries, 0
--    notifications.
--
-- Also: the in-app notification title/content are now rendered in the
-- recipient's own language through the same template function the emails use,
-- instead of the hardcoded Portuguese strings the first version wrote.

-- ---------------------------------------------------------------------------
-- 1. events.timezone
-- ---------------------------------------------------------------------------

-- Nullable on purpose. Existing rows genuinely have no recorded zone, and
-- guessing one for them would invent information — they keep the current,
-- honest floating-time behaviour until an organizer edits them.
alter table public.events
  add column if not exists timezone text;

comment on column public.events.timezone is
  'IANA timezone name for the event''s wall-clock date/time (e.g. Europe/Lisbon). '
  'NULL means no zone was recorded: calendar exports then use RFC 5545 floating '
  'time and reminders fall back to UTC, which asserts no instant rather than a '
  'wrong one.';

-- Validated by trigger rather than CHECK: the only authoritative list is
-- pg_timezone_names, and a CHECK constraint cannot contain a subquery (nor
-- would it be immutable, since the tz database is updated over time).
create or replace function public.validate_event_timezone()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.timezone is not null then
    new.timezone := btrim(new.timezone);
    if new.timezone = '' then
      new.timezone := null;
    elsif not exists (select 1 from pg_timezone_names z where z.name = new.timezone) then
      raise exception 'Fuso horário inválido: %', new.timezone using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_event_timezone() from public, anon, authenticated;

drop trigger if exists trg_events_validate_timezone on public.events;
create trigger trg_events_validate_timezone
  before insert or update of timezone on public.events
  for each row execute function public.validate_event_timezone();

-- ---------------------------------------------------------------------------
-- 2. Email/notification templates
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
  v_tz text := NULLIF(p_params->>'event_timezone', '');
  v_when text;
  v_where text;
BEGIN
  v_customer := COALESCE(v_customer, CASE v_lang WHEN 'pt' THEN 'Um cliente' WHEN 'fr' THEN 'Un client' WHEN 'es' THEN 'Un cliente' ELSE 'A customer' END);
  v_service := COALESCE(v_service, CASE v_lang WHEN 'pt' THEN 'um serviço' WHEN 'fr' THEN 'un service' WHEN 'es' THEN 'un servicio' ELSE 'a service' END);
  v_business := COALESCE(v_business, CASE v_lang WHEN 'pt' THEN 'o negócio' WHEN 'fr' THEN 'l''entreprise' WHEN 'es' THEN 'el negocio' ELSE 'the business' END);
  v_event := COALESCE(v_event, CASE v_lang WHEN 'pt' THEN 'o evento' WHEN 'fr' THEN 'l''événement' WHEN 'es' THEN 'el evento' ELSE 'the event' END);

  -- "<date> at <time> (<zone>)", each part omitted when unknown so a sparsely
  -- filled event never renders a dangling separator. The zone is shown only
  -- when the event records one — otherwise the time is a local wall clock and
  -- naming a zone would be a claim the data does not support.
  v_when := COALESCE(v_date, '');
  IF v_time IS NOT NULL AND v_when <> '' THEN
    v_when := v_when || CASE v_lang WHEN 'pt' THEN ' às ' WHEN 'fr' THEN ' à ' WHEN 'es' THEN ' a las ' ELSE ' at ' END || v_time;
  ELSIF v_time IS NOT NULL THEN
    v_when := v_time;
  END IF;
  IF v_tz IS NOT NULL AND v_when <> '' THEN
    v_when := v_when || ' (' || v_tz || ')';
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

    -- Refusal. Deliberately carries no reason: the reviewer's note is labelled
    -- in the UI as going to the audit log, so forwarding it to the member would
    -- contradict what the leader was told when they wrote it.
    WHEN 'event_rejected' THEN
      CASE v_lang
        WHEN 'pt' THEN
          subject := 'Pedido não aceite: ' || v_event;
          body := 'O seu pedido de participação em ' || v_event || ' não foi aceite desta vez.'
               || CASE WHEN v_when <> '' THEN ' Data do evento: ' || v_when || '.' ELSE '' END
               || ' Nenhum valor foi registado. Pode falar com a liderança da comunidade ou procurar outros eventos.';
        WHEN 'fr' THEN
          subject := 'Demande non acceptée : ' || v_event;
          body := 'Votre demande de participation à ' || v_event || ' n''a pas été acceptée cette fois.'
               || CASE WHEN v_when <> '' THEN ' Date de l''événement : ' || v_when || '.' ELSE '' END
               || ' Aucun montant n''a été enregistré. Vous pouvez contacter les responsables ou découvrir d''autres événements.';
        WHEN 'es' THEN
          subject := 'Solicitud no aceptada: ' || v_event;
          body := 'Su solicitud de participación en ' || v_event || ' no fue aceptada esta vez.'
               || CASE WHEN v_when <> '' THEN ' Fecha del evento: ' || v_when || '.' ELSE '' END
               || ' No se registró ningún importe. Puede hablar con el liderazgo de la comunidad o buscar otros eventos.';
        ELSE
          subject := 'Request not accepted: ' || v_event;
          body := 'Your request to take part in ' || v_event || ' was not accepted this time.'
               || CASE WHEN v_when <> '' THEN ' Event date: ' || v_when || '.' ELSE '' END
               || ' No amount was recorded. You can talk to the community leadership or look for other events.';
      END CASE;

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
-- 3. Shared parameter builder
-- ---------------------------------------------------------------------------

-- One place that decides which event fields reach a notification, so the
-- confirmation, the reminder and the refusal can never describe an event
-- differently from each other.
create or replace function public.event_notification_params(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'event_title', e.title,
    'event_city', e.city,
    'event_venue', e.venue_name,
    'event_date', to_char(e.event_date, 'DD/MM/YYYY'),
    'event_time', to_char(e.start_time, 'HH24:MI'),
    'event_timezone', e.timezone
  )
  from public.events e where e.id = p_event_id;
$$;

revoke all on function public.event_notification_params(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Queue one decision notification, rendered in the member's own language
-- ---------------------------------------------------------------------------

create or replace function public.queue_event_notification(
  p_registration_id uuid,
  p_kind text,
  p_scheduled_for timestamptz,
  p_dedupe_key text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_reg record;
  v_params jsonb;
  v_lang text;
  v_rendered record;
begin
  select ep.id, ep.user_id, ep.event_id into v_reg
    from public.event_participants ep where ep.id = p_registration_id;
  if v_reg.id is null then
    return;
  end if;

  v_params := public.event_notification_params(v_reg.event_id);
  if v_params is null then
    return;
  end if;
  v_params := v_params || jsonb_build_object('kind', p_kind);

  -- The in-app title/content are rendered here, in the recipient's language,
  -- rather than hardcoded — the email is rendered again at send time from the
  -- same template, so the two always say the same thing.
  select p.preferred_language into v_lang from public.profiles p where p.id = v_reg.user_id;
  select * into v_rendered from public.render_notification_email(p_kind, v_lang, v_params);

  insert into public.notifications (
    user_id, type, title, content, status, email_status, email_params,
    link_path, scheduled_for, is_read, dedupe_key
  ) values (
    v_reg.user_id, p_kind,
    coalesce(v_rendered.subject, v_params->>'event_title'),
    coalesce(v_rendered.body, ''),
    'pending', 'pending', v_params,
    '/eventos/' || v_reg.event_id::text,
    p_scheduled_for, false,
    p_dedupe_key
  )
  on conflict (dedupe_key) do nothing;
end;
$$;

revoke all on function public.queue_event_notification(uuid, text, timestamptz, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Acceptance: confirmation + day-before reminder, now zone-aware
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
  v_remind_at timestamptz;
  v_day text;
begin
  select ep.id, ep.user_id, ep.event_id, ep.status into v_reg
    from public.event_participants ep where ep.id = p_registration_id;

  -- Only a registration that is actually confirmed earns these.
  if v_reg.id is null or v_reg.status <> 'inscrito' then
    return;
  end if;

  select e.id, e.event_date, e.timezone into v_event
    from public.events e where e.id = v_reg.event_id;
  if v_event.id is null then
    return;
  end if;

  perform public.queue_event_notification(
    p_registration_id, 'event_registered', now(),
    'event_registered_' || p_registration_id::text);

  -- 09:00 on the eve, interpreted in the EVENT's zone when it has one — so a
  -- reminder for an event in Luanda arrives at 09:00 Luanda time, not 09:00
  -- UTC. Without a recorded zone it falls back to UTC, which is what the
  -- column's absence has always meant here.
  v_day := to_char(v_event.event_date, 'YYYYMMDD');
  v_remind_at := ((v_event.event_date - 1) + time '09:00')
                   at time zone coalesce(v_event.timezone, 'UTC');

  -- Never queue a reminder that is already past: for an event joined within a
  -- day of starting, the confirmation is the only message.
  if v_remind_at > now() then
    perform public.queue_event_notification(
      p_registration_id, 'event_reminder', v_remind_at,
      -- Keyed on the event day too, so a rescheduled event can queue a fresh one.
      'event_reminder_' || p_registration_id::text || '_' || v_day);
  end if;
end;
$fn$;

revoke all on function public.queue_event_participation_emails(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Refusal notification
-- ---------------------------------------------------------------------------

create or replace function public.queue_event_rejection_notification(p_registration_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_status text;
begin
  select ep.status into v_status
    from public.event_participants ep where ep.id = p_registration_id;
  if v_status is distinct from 'rejeitado' then
    return;
  end if;

  perform public.queue_event_notification(
    p_registration_id, 'event_rejected', now(),
    'event_rejected_' || p_registration_id::text);
end;
$$;

revoke all on function public.queue_event_rejection_notification(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Tell the member either way
-- ---------------------------------------------------------------------------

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

    -- The member is told they were refused. Previously this branch only wrote
    -- an audit row, so the decision was invisible to the person it was about.
    perform public.queue_event_rejection_notification(p_registration_id);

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
