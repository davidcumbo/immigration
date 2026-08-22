-- Minimum contribution per event.
--
-- The organizer sets a floor; a request below it is refused. Enforced in
-- register_for_event() rather than only in the form, because the amount is
-- what later becomes a confirmed ledger entry — a client-side check alone
-- would be a suggestion, not a rule.

alter table public.events
  add column if not exists contribution_minimum numeric(14, 2);

comment on column public.events.contribution_minimum is
  'Smallest contribution a member may pledge for this event. NULL means no '
  'floor. Only meaningful when contributions_enabled is true.';

-- A floor only makes sense on an event that collects, and must be a positive
-- amount within the same bounds the pledge itself is held to.
alter table public.events drop constraint if exists events_contribution_minimum_valid;
alter table public.events add constraint events_contribution_minimum_valid check (
  contribution_minimum is null
  or (contributions_enabled
      and contribution_minimum > 0
      and contribution_minimum <= 999999999.99)
);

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

  select id, max_participants, participant_count, contributions_enabled,
         contribution_currency, contribution_minimum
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
$fn$;

revoke all on function public.register_for_event(uuid, numeric) from public, anon;
grant execute on function public.register_for_event(uuid, numeric) to authenticated;
