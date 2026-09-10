-- A 'nao_compareceu' stamp is a verdict about a date that is allowed to move.
-- mark_event_no_shows() runs daily and flips every still-'inscrito' row the
-- morning after an event ends (20260807170000). If the organizer then
-- reschedules the event to a later date, those rows are left describing an
-- absence from an occurrence that no longer exists — the member never failed
-- to show up at the new date.
--
-- Two things then went wrong for that member: register_for_event() refused
-- them a place back (its guard forgave only 'cancelou' and 'rejeitado'), and
-- EventDetailPage had no branch for the status at all, so the participation
-- panel rendered completely empty — no button, no explanation. Seen live on
-- event 53a6d7c2-e4e0-4d48-9cfb-c9245836f574, moved to 2026-10-28 with three
-- stale no-shows on it.
--
-- Fix here: a no-show row stops blocking re-registration once the event's end
-- is back in the future. A no-show on an event that really is over still
-- blocks, which is the case the guard exists for.
create or replace function public.register_for_event(p_event_id uuid, p_contribution numeric default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'extensions'
as $function$
declare
  v_event record;
  v_registration_id uuid;
  v_code text;
  v_status text;
  v_amount numeric(14, 2);
  v_existing_status text;
  v_holds_place boolean;
  v_upcoming boolean;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select id, max_participants, participant_count, contributions_enabled,
         contribution_currency, contribution_minimum,
         event_date, start_time, end_time
    into v_event
    from public.events where id = p_event_id for update;

  if not found then
    raise exception 'Evento não encontrado' using errcode = 'P0002';
  end if;

  -- Deliberately the same end-of-event expression mark_event_no_shows() uses,
  -- so the job that writes the stamp and the check that forgives it can never
  -- disagree about whether an event is over.
  v_upcoming := (v_event.event_date::timestamptz
                 + coalesce(v_event.end_time, v_event.start_time, time '23:59:59')) >= now();

  -- (event_id, user_id) is unique, so this is the caller's one row or nothing.
  select status into v_existing_status
    from public.event_participants
   where event_id = p_event_id and user_id = (select auth.uid());

  -- sync_event_participant_count() releases the seat for exactly these two
  -- statuses; every other status is still occupying one of max_participants.
  v_holds_place := v_existing_status is not null
                   and v_existing_status not in ('cancelou', 'rejeitado');

  if v_holds_place and not (v_existing_status = 'nao_compareceu' and v_upcoming) then
    raise exception 'Já está inscrito neste evento' using errcode = '23505';
  end if;

  -- Only someone who does NOT already hold a seat can be turned away for
  -- capacity. A stale no-show is still counted in participant_count, so
  -- checking them against it would lock them out of the very seat they hold.
  if not v_holds_place
     and v_event.max_participants is not null
     and v_event.participant_count >= v_event.max_participants then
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

    -- The floor. The message carries the amount and currency so the client can
    -- show something useful even if it never read the minimum itself.
    if v_event.contribution_minimum is not null and v_amount < v_event.contribution_minimum then
      raise exception 'A contribuição mínima para este evento é % %',
        trim(to_char(v_event.contribution_minimum, 'FM999999999.00')),
        coalesce(v_event.contribution_currency, '')
        using errcode = '22023';
    end if;

    v_status := 'pendente';
  else
    -- A pledge sent to an event that does not collect is ignored, never stored.
    v_amount := null;
    v_status := 'inscrito';
  end if;

  -- qr_code is NOT NULL, so a row always carries one. On a pending request that
  -- value is not a usable credential: my_event_qr() only returns it for
  -- 'inscrito', the column is not readable, check-in refuses a pending row, and
  -- approval rotates the secret before the member can ever see it.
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
  -- secured. A collecting event queues these on approval instead.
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
$function$;

revoke all on function public.register_for_event(uuid, numeric) from public, anon;
grant execute on function public.register_for_event(uuid, numeric) to authenticated;
