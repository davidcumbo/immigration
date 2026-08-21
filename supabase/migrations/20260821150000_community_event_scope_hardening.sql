-- Security fixes to the existing Events/QR-attendance code that Community
-- Management builds on. Found while auditing the surfaces this module exposes.
--
-- 1. event_participants_select gave every 'coordinator' (City Leader) the full
--    participant list of their whole COUNTRY, not their city — so a City Leader
--    for Cabinda could read every participant of every Angolan event. Community
--    Management surfaces exactly this data, so it is fixed at the data layer
--    rather than filtered in the UI on top of an over-broad policy.
--
-- 2. Nothing recognised the new event-scoped Organizer, so a co-organizer could
--    not see or check in their own event's participants.
--
-- 3. event_participants.qr_code — the attendance credential — was readable by
--    every leader and organizer in scope through a plain `select *`. Only the
--    registrant needs it; it now has no column privilege at all and is reached
--    through a dedicated self-only RPC.

-- ---------------------------------------------------------------------------
-- 1 + 2. Participant visibility: city-scoped leaders, event-scoped organizers
-- ---------------------------------------------------------------------------

drop policy if exists event_participants_select on public.event_participants;
create policy event_participants_select on public.event_participants
  for select to authenticated
  using (
    -- your own registration
    user_id = (select auth.uid())
    -- the platform admin
    or (select public.is_admin())
    -- the event's own organizer (kept explicit: a leader of another country who
    -- happens to organise this event still needs it)
    or exists (
      select 1 from public.events e
       where e.id = event_id and e.organizer_id = (select auth.uid())
    )
    -- a co-organizer assigned to this specific event
    or public.community_is_organizer_of(event_id)
    -- a Country Leader (whole country) or City Leader (their city only); the
    -- scope containment lives in community_can(), not duplicated here
    or exists (
      select 1 from public.events e
       where e.id = event_id
         and public.community_can('community.attendance.read', e.country_id, e.city, e.id)
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Check-in / no-show: recognise co-organizers, keep everything else as-is
-- ---------------------------------------------------------------------------

create or replace function public.checkin_participant(p_registration_id uuid, p_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.event_participants%rowtype;
  v_organizer_id uuid;
  v_country_id uuid;
  v_city text;
  v_caller_platform_role text;
  v_caller_leadership_country uuid;
begin
  select ep.* into v_row from public.event_participants ep where ep.id = p_registration_id for update;
  if not found then
    raise exception 'Inscrição não encontrada' using errcode = 'P0002';
  end if;

  select organizer_id, country_id, city into v_organizer_id, v_country_id, v_city
  from public.events where id = v_row.event_id;

  select platform_role, leadership_country_id
  into v_caller_platform_role, v_caller_leadership_country
  from public.profiles where id = (select auth.uid());

  if not (
    (select public.is_admin())
    or (select auth.uid()) = v_organizer_id
    or public.community_is_organizer_of(v_row.event_id)
    -- Unchanged for Country Leaders; a City Leader is now limited to events in
    -- their own city, which is what community_can() enforces.
    or (v_caller_platform_role = 'leader' and v_caller_leadership_country = v_country_id)
    or (v_caller_platform_role = 'coordinator'
        and public.community_can('community.attendance.read', v_country_id, v_city, v_row.event_id))
  ) then
    raise exception 'Sem permissão para fazer check-in neste evento' using errcode = '42501';
  end if;

  if p_code is not null and p_code <> v_row.qr_code then
    raise exception 'Código QR inválido' using errcode = '22023';
  end if;

  if v_row.status = 'presente' then
    raise exception 'Este código já foi utilizado' using errcode = 'P0001';
  end if;

  if v_row.status = 'cancelou' then
    raise exception 'Esta inscrição foi cancelada' using errcode = 'P0001';
  end if;

  update public.event_participants
  set status = 'presente', checkin_at = now(), checkin_by = (select auth.uid())
  where id = p_registration_id;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.mark_no_show(p_registration_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.event_participants%rowtype;
  v_organizer_id uuid;
  v_country_id uuid;
  v_city text;
  v_caller_platform_role text;
  v_caller_leadership_country uuid;
begin
  select ep.* into v_row from public.event_participants ep where ep.id = p_registration_id for update;
  if not found then
    raise exception 'Inscrição não encontrada' using errcode = 'P0002';
  end if;

  select organizer_id, country_id, city into v_organizer_id, v_country_id, v_city
  from public.events where id = v_row.event_id;

  select platform_role, leadership_country_id
  into v_caller_platform_role, v_caller_leadership_country
  from public.profiles where id = (select auth.uid());

  if not (
    (select public.is_admin())
    or (select auth.uid()) = v_organizer_id
    or public.community_is_organizer_of(v_row.event_id)
    or (v_caller_platform_role = 'leader' and v_caller_leadership_country = v_country_id)
    or (v_caller_platform_role = 'coordinator'
        and public.community_can('community.attendance.read', v_country_id, v_city, v_row.event_id))
  ) then
    raise exception 'Sem permissão para gerir este evento' using errcode = '42501';
  end if;

  if v_row.status <> 'inscrito' then
    raise exception 'Só é possível marcar como não compareceu quem estava inscrito' using errcode = 'P0001';
  end if;

  update public.event_participants set status = 'nao_compareceu' where id = p_registration_id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.checkin_participant(uuid, text) from public, anon;
revoke all on function public.mark_no_show(uuid) from public, anon;
grant execute on function public.checkin_participant(uuid, text) to authenticated;
grant execute on function public.mark_no_show(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The QR secret is now self-service only
-- ---------------------------------------------------------------------------

-- Returns the caller's own registration code and nothing else. There is no
-- parameter that can point it at somebody else's registration.
create or replace function public.my_event_qr(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
           'registration_id', ep.id,
           'code', ep.qr_code,
           'status', ep.status)
    from public.event_participants ep
   where ep.event_id = p_event_id
     and ep.user_id = auth.uid()
     and ep.status = 'inscrito'
   limit 1;
$$;

revoke all on function public.my_event_qr(uuid) from public, anon;
grant execute on function public.my_event_qr(uuid) to authenticated;

-- Column-restrict the table so `select *` can no longer return the attendance
-- credential to anyone. A column-level REVOKE is a no-op while a table-level
-- grant exists, so the table grant is dropped and re-issued per column.
-- Everything that legitimately needed qr_code goes through my_event_qr() (the
-- registrant) or checkin_participant() (the scanner, which compares it inside a
-- SECURITY DEFINER body and never returns it).
--
-- NOTE for future work: this makes `supabase.from('event_participants').select('*')`
-- fail with 42501 for authenticated sessions — the same trap the profiles/anon
-- column restriction created. Always name the columns.
revoke select on public.event_participants from authenticated, anon;
grant select (id, event_id, user_id, status, registered_at, checkin_at, checkin_by)
  on public.event_participants to authenticated;
