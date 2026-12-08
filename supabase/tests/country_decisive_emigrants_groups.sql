-- Emigrantes Décisivos groups — idempotent ensure + uniqueness (migration 20261208130000).
-- Runs inside one transaction that is rolled back; ends with PASSED notice.
begin;

do $$
declare
  v_first boolean;
  v_second boolean;
  v_id uuid;
  v_count integer;
  v_name text;
begin
  v_first := coalesce((public.country_decisive_emigrants_ensure_group('PT')->>'created')::boolean, false);
  v_second := coalesce((public.country_decisive_emigrants_ensure_group('PT')->>'created')::boolean, false);

  if not v_first and not exists (
    select 1 from public.community_groups g
    where g.category = 'emigrantes_decisivos' and g.host_country_code = 'PT'
  ) then
    raise exception 'first ensure must create or adopt PT group';
  end if;

  if v_second then
    raise exception 'second ensure must be idempotent (created=false)';
  end if;

  select g.id into v_id
  from public.community_groups g
  where g.category = 'emigrantes_decisivos' and g.host_country_code = 'PT' and g.system_key is null
  limit 1;

  select count(*) into v_count
  from public.community_groups g
  where g.category = 'emigrantes_decisivos' and g.host_country_code = 'PT' and g.system_key is null;

  if v_count <> 1 then
    raise exception 'duplicate PT emigrantes_decisivos groups: %', v_count;
  end if;

  select c.name into v_name
  from public.countries c
  join public.path_country_codes pc on pc.country_id = c.id
  where pc.iso2 = 'PT';

  if (select name from public.community_groups where id = v_id) is distinct from 'Emigrantes Décisivos ' || v_name then
    raise exception 'PT group name mismatch';
  end if;

  if (select host_country_code from public.community_groups where id = v_id) is distinct from 'PT' then
    raise exception 'PT group host_country_code must be ISO2 PT';
  end if;

  raise notice 'country_decisive_emigrants_groups: PASSED';
end $$;

rollback;