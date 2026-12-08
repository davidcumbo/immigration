-- Any authenticated member may create events; monetization stays with community leaders.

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
      or (
        coalesce(
          (select p.platform_role from public.profiles p where p.id = (select auth.uid())),
          'member'
        ) not in ('leader', 'coordinator')
      )
    )
  );

create or replace function public.event_monetization_allowed()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select (select public.is_admin())
    or coalesce(
      (select p.platform_role from public.profiles p where p.id = (select auth.uid())),
      'member'
    ) in ('leader', 'coordinator');
$$;

revoke all on function public.event_monetization_allowed() from public, anon, authenticated;

create or replace function public.enforce_event_monetization()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.contributions_enabled and not (select public.event_monetization_allowed()) then
    raise exception 'Event monetization is only available to community leaders'
      using errcode = '42501';
  end if;

  if not new.contributions_enabled then
    new.contribution_currency := null;
    new.contribution_minimum := null;
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_event_monetization() from public, anon, authenticated;

drop trigger if exists trg_events_monetization on public.events;
create trigger trg_events_monetization
  before insert or update of contributions_enabled, contribution_currency, contribution_minimum
  on public.events
  for each row execute function public.enforce_event_monetization();