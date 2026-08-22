-- The participants list must contain participants, not requests.
--
-- community_event_participants() returned every event_participants row, which
-- was correct before the contributions feature: back then a registration was
-- created already accepted, so every row WAS a participant. Since
-- 20260821190000 a collecting event creates 'pendente' rows that a leader has
-- not accepted yet, and 'rejeitado' rows for the ones refused — and both were
-- showing up in the organizer's participant list and its counts.
--
-- Neither is a participant:
--   'pendente'  — asked to take part; the decision has not been made.
--   'rejeitado' — the decision was made, and it was no.
--
-- Pending requests are not hidden, they just belong to the review queue that
-- already exists for them (community_pending_participations, surfaced in the
-- Contributions tab). Excluded here rather than in the UI so the count, the
-- status filters and any future consumer all agree without each re-deriving
-- the rule.
create or replace function public.community_event_participants(
  p_event_id uuid,
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  registration_id uuid,
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  status text,
  registered_at timestamptz,
  checkin_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_event record;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  select e.id, e.country_id, e.city into v_event from public.events e where e.id = p_event_id;
  if v_event.id is null then
    raise exception 'Not authorized' using errcode = '42501';  -- do not confirm existence
  end if;

  if not public.community_can('community.attendance.read', v_event.country_id, v_event.city, v_event.id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', null, 'event_participants', p_event_id,
      v_event.country_id, v_event.city, p_event_id);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return query
  with base as (
    select ep.* from public.event_participants ep
     where ep.event_id = p_event_id
       -- A request is not a participation; see the note above.
       and ep.status not in ('pendente', 'rejeitado')
       and (p_status is null or ep.status = p_status)
  ), counted as (select count(*) as n from base)
  select b.id, b.user_id, p.full_name, p.username, p.avatar_url, b.status,
         b.registered_at, b.checkin_at, c.n
    from base b cross join counted c
    join public.profiles p on p.id = b.user_id
   order by b.registered_at
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_event_participants(uuid, text, integer, integer) from public, anon;
grant execute on function public.community_event_participants(uuid, text, integer, integer) to authenticated;
