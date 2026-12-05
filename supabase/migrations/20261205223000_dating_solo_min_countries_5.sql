-- Solo traveler: visit-country floor drops from 10 to 5 (owner, 2026-12-05).
-- Replaces dating_profiles_solo_guard from 20261205214500; leave that file untouched.

create or replace function public.dating_profiles_solo_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_codes text[];
begin
  if new.looking_for is distinct from 'solo_travel' then
    return new;
  end if;

  if new.interested_in is null then
    raise exception 'dating_solo_need_interested'
      using errcode = 'check_violation',
            hint = 'dating_solo_need_interested';
  end if;

  select coalesce(array_agg(distinct upper(c)), '{}'::text[])
    into v_codes
    from unnest(coalesce(new.countries_to_visit, '{}'::text[])) as c
   where c ~ '^[A-Za-z]{2}$';

  new.countries_to_visit := v_codes;

  if coalesce(cardinality(v_codes), 0) < 5 then
    raise exception 'dating_solo_need_countries'
      using errcode = 'check_violation',
            hint = 'dating_solo_need_countries';
  end if;

  return new;
end;
$$;

revoke all on function public.dating_profiles_solo_guard() from public, anon, authenticated;
grant execute on function public.dating_profiles_solo_guard() to authenticated;

comment on column public.dating_profiles.countries_to_visit is
  'ISO 3166-1 alpha-2 countries the solo traveler wants to visit. Required (≥5) when looking_for = solo_travel.';

do $check$
begin
  if not exists (
       select 1 from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'dating_profiles_solo_guard') then
    raise exception 'dating solo min 5: dating_profiles_solo_guard missing';
  end if;
end
$check$;
