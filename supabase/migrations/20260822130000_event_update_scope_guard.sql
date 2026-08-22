-- Keep an edited event inside the scope it was created in.
--
-- events_update allows `organizer_id = auth.uid() OR is_admin()` and stops
-- there — unlike events_insert (hardened in 20260821200000) it never compares
-- country_id/city to the caller's own leadership scope. That was unreachable
-- while there was no edit UI; adding one makes it reachable, so it is closed
-- here first.
--
-- Guarded with a trigger rather than by tightening the RLS policy, for one
-- reason: an RLS WITH CHECK cannot see the OLD row, so it can only ask "is the
-- new scope allowed", which would refuse a leader who was later demoted the
-- right to edit their own past event at all. Comparing OLD to NEW asks the
-- narrower and more accurate question — "are you MOVING this event?" — and
-- leaves every other edit untouched.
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
  -- Admins may move an event anywhere; that is what the override is for.
  if (select public.is_admin()) then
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
