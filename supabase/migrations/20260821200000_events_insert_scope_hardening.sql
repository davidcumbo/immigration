-- Scope-hardens event creation.
--
-- Before this, `events_insert` only checked that the caller's platform_role was
-- 'leader' or 'coordinator' — it never compared country_id/city to the
-- caller's OWN leadership_country_id/leadership_city. Any leader or
-- coordinator could therefore insert an event for a country or city they have
-- no assignment in at all. Every other authorization surface added for
-- Community Management (community_can(), community_resolve_scope()) is
-- carefully scope-contained; this table's own INSERT policy was the one gap
-- left over from before that module existed.
--
-- New containment, mirroring community_can()'s rules exactly:
--   admin        any country/city (is_admin() bypass, unchanged)
--   leader       only their own leadership_country_id; any city inside it
--   coordinator  only their own leadership_country_id AND leadership_city
--
-- City comparison goes through community_city_key() so "Cabinda", "cabinda "
-- and "CABINDA" are one city and cannot be used to slip past the check.

drop policy if exists events_insert on public.events;
create policy events_insert on public.events
  for insert to authenticated
  with check (
    organizer_id = (select auth.uid())
    and (
      (select public.is_admin())
      or (
        (select p.platform_role from public.profiles p where p.id = (select auth.uid())) = 'leader'
        and country_id = (select p.leadership_country_id from public.profiles p where p.id = (select auth.uid()))
      )
      or (
        (select p.platform_role from public.profiles p where p.id = (select auth.uid())) = 'coordinator'
        and country_id = (select p.leadership_country_id from public.profiles p where p.id = (select auth.uid()))
        and public.community_city_key(city) = (
          select public.community_city_key(p.leadership_city) from public.profiles p where p.id = (select auth.uid())
        )
      )
    )
  );

-- Read-only helper for CreateEventPage's city picker: the cities inside a
-- country that already have an assigned coordinator. Plain community data
-- (already visible via the Team tab), so this is a thin, permission-free
-- convenience query rather than a privileged RPC.
create or replace function public.community_led_cities(p_country_id uuid)
returns table (city text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select distinct on (public.community_city_key(p.leadership_city)) p.leadership_city
    from public.profiles p
   where p.leadership_country_id = p_country_id
     and p.platform_role = 'coordinator'
     and public.community_city_key(p.leadership_city) is not null
   order by public.community_city_key(p.leadership_city), p.leadership_city;
$$;

revoke all on function public.community_led_cities(uuid) from public, anon;
grant execute on function public.community_led_cities(uuid) to authenticated;
