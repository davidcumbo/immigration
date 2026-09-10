-- An event that has already happened is closed to editing.
--
-- Rescheduling a finished event forward is the operation that breaks
-- everything downstream of it: mark_event_no_shows() (20260807170000) stamps
-- 'nao_compareceu' on every still-'inscrito' registration the morning after an
-- event ends, and moving the date afterwards leaves those stamps describing an
-- absence from an occurrence that no longer exists. The participants are then
-- carrying a verdict for a date that never happened, and the event detail page
-- has no state to render for them. Blocking the edit removes the cause rather
-- than papering over the consequence.
--
-- This extends the existing scope guard instead of adding a second trigger:
-- both answer "is this particular UPDATE allowed", both need OLD as well as
-- NEW, and keeping them in one place means an organizer can only ever get one
-- refusal message per save.
create or replace function public.enforce_event_scope_on_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_country uuid;
  v_city_key text;
begin
  -- Admins may move an event anywhere; that is what the override is for. It is
  -- also the only way back from a mistyped year, which lands an event in the
  -- past the moment it is created and would otherwise lock its own organizer
  -- out of fixing it.
  if (select public.is_admin()) then
    return new;
  end if;

  -- OLD, not NEW: the question is whether the event was already over before
  -- this edit, not what date the edit is trying to move it to. Same expression
  -- as mark_event_no_shows(), so the job that stamps the no-shows and the guard
  -- that prevents them going stale can never disagree about when an event ends.
  if (old.event_date::timestamptz
      + coalesce(old.end_time, old.start_time, time '23:59:59')) < now() then
    -- participant_count is machine-maintained: sync_event_participant_count()
    -- decrements it whenever a registration is cancelled or a contribution
    -- request is rejected, and both can legitimately still happen after the
    -- event is over. Comparing the two rows minus that one column refuses every
    -- human edit — including columns added to this table in future — while
    -- leaving the counter free to move.
    if to_jsonb(new) - 'participant_count' is distinct from to_jsonb(old) - 'participant_count' then
      raise exception 'Não é possível editar um evento que já terminou'
        using errcode = '42501';
    end if;
    return new;
  end if;

  select p.platform_role, p.leadership_country_id, public.community_city_key(p.leadership_city)
    into v_role, v_country, v_city_key
    from public.profiles p where p.id = (select auth.uid());

  -- Moving an event to another country is never an organizer's call: it would
  -- hand the event, its participants and its contributions to a different
  -- country's leadership.
  if new.country_id is distinct from old.country_id then
    raise exception 'Não é possível mudar o país do evento'
      using errcode = '42501';
  end if;

  -- A City Leader is scoped to one city, so they may not move an event out of
  -- it. A Country Leader may move it between cities inside their own country,
  -- which the country check above already bounds.
  if v_role = 'coordinator'
     and public.community_city_key(new.city) is distinct from public.community_city_key(old.city)
     and public.community_city_key(new.city) is distinct from v_city_key then
    raise exception 'Não é possível mover o evento para fora da sua cidade'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_event_scope_on_update() from public, anon, authenticated;

drop trigger if exists trg_events_scope_on_update on public.events;
create trigger trg_events_scope_on_update
  before update on public.events
  for each row execute function public.enforce_event_scope_on_update();
