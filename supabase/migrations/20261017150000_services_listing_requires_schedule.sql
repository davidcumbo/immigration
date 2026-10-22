-- The Services page lists only what can be booked.
--
-- WHY. The owner, 2026-10-17, choosing between showing, flagging or hiding the services of a
-- specialist who has not set a schedule yet: "Escondidos até configurar". A specialist whose page has
-- no time zone, no weekly hours, or a legacy booking still read as UTC takes no booking
-- (booking_business_state answers 'no_schedule'), and a customer who pressed "Marcar" on one of their
-- services met "this specialist has not opened any times yet".
--
-- WHAT. A PostgREST computed field on services, `takes_bookings`, that is exactly the booking's own
-- rule for the service's business — booking_business_state(...) is null — so the directory and the
-- booking can never disagree. lib/servicesDirectory.ts filters on it (browsing and the hydration of a
-- search). It answers a boolean only: never why (a ban, a missing zone and a missing rule read the
-- same), and nothing per viewer. Definer, because the schedule tables are closed to members.
--
-- ROLLBACK. Drop the filter in the client; the function is harmless on its own.

create function public.takes_bookings(p_service public.services)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.booking_business_state((p_service).business_id) is null
$$;
revoke all on function public.takes_bookings(public.services) from public, anon, authenticated;
grant execute on function public.takes_bookings(public.services) to authenticated, service_role;

notify pgrst, 'reload schema';
