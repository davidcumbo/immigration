-- Geography reference (migrations 20261009210000 + 20261009220000), and the destination and the
-- travel-only interests (20261009240000).
-- Runs inside one transaction that is rolled back; ends with the PASSED notice the runner greps.
begin;

-- A small city index: production's is loaded by scripts/load-geo-city-index.mjs.
insert into public.geo_city_index (country_code, city_ids, names_pt) values
  ('PT', array[2267057, 2735943], array['Lisboa', 'Porto']),
  ('AO', array[2240449], array['Luanda']),
  ('FR', array[2988507, 9000001, 9000002], array['Paris', 'Saint-Denis', 'Saint-Denis']);
-- Every other country present but empty, so the backfill guard (>= 200 rows) sees a loaded index.
insert into public.geo_city_index (country_code, city_ids, names_pt)
select p.iso2, '{}', '{}' from public.path_country_codes p
 where p.iso2 not in ('PT', 'AO', 'FR');

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000a4');

-- ── 1. The countries ──────────────────────────────────────────────────────────────────────
do $$
begin
  if (select count(*) from public.path_country_codes) is distinct from 244 then
    raise exception 'expected 244 countries with a code, found %', (select count(*) from public.path_country_codes);
  end if;
  -- The ones that were already there kept their id and their name.
  if (select name from public.countries where id = '00000000-0000-0000-0000-00000000c0a2') is distinct from 'República Democrática do Congo' then
    raise exception 'an existing country was renamed';
  end if;
  if (select iso2 from public.path_country_codes where country_id = '00000000-0000-0000-0000-00000000c0a1') is distinct from 'PT' then
    raise exception 'an existing country lost its code';
  end if;
  -- Every country has a continent.
  if exists (select 1 from public.countries where continent_id is null) then
    raise exception 'a country has no continent';
  end if;
  if (select c.name from public.countries c join public.path_country_codes p on p.country_id = c.id where p.iso2 = 'BS') is distinct from 'Bahamas' then
    raise exception 'new countries use the platform spelling';
  end if;
end $$;

-- ── 2. A code is authoritative: the name and the continent follow it ──────────────────────
do $$
declare v record;
begin
  insert into public.profiles (id, full_name, country_code) values ('00000000-0000-0000-0000-0000000000a1', 'Ana', 'PT');
  select country, continent into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a1';
  if v.country is distinct from 'Portugal' or v.continent is distinct from 'Europa' then raise exception 'code → name/continent: % / %', v.country, v.continent; end if;

  update public.profiles set country_code = 'AO' where id = '00000000-0000-0000-0000-0000000000a1';
  select country, continent into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a1';
  if v.country is distinct from 'Angola' or v.continent is distinct from 'África' then raise exception 'changed code: % / %', v.country, v.continent; end if;

  update public.profiles set country_code = null where id = '00000000-0000-0000-0000-0000000000a1';
  select country, continent into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a1';
  if v.country is not null or v.continent is not null then raise exception 'cleared code left a name behind'; end if;

  begin
    update public.profiles set country_code = 'ZZ' where id = '00000000-0000-0000-0000-0000000000a1';
    raise exception 'an unknown code was accepted';
  exception when check_violation then null; end;
end $$;

-- ── 3. A writer that sets a NAME (the signup, an older client) gets the code ──────────────
do $$
declare v record;
begin
  -- What handle_new_user does: insert the names the signup gateway validated.
  insert into public.profiles (id, full_name, continent, country) values ('00000000-0000-0000-0000-0000000000a2', 'Bruno', 'África', 'angola');
  select country_code, country, continent into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a2';
  if v.country_code is distinct from 'AO' or v.country is distinct from 'Angola' or v.continent is distinct from 'África' then
    raise exception 'name → code: % % %', v.country_code, v.country, v.continent;
  end if;

  -- A name nobody can resolve stays text, with no code — unknown, never a guess.
  update public.profiles set country = 'Atlântida' where id = '00000000-0000-0000-0000-0000000000a2';
  select country_code, country into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a2';
  if v.country_code is not null or v.country is distinct from 'Atlântida' then raise exception 'unknown name: % %', v.country_code, v.country; end if;
end $$;

-- ── 4. Cities: an id must belong to the country ───────────────────────────────────────────
do $$
declare v record;
begin
  insert into public.profiles (id, full_name, country_code, current_city_id, origin_country_code, origin_city_id)
  values ('00000000-0000-0000-0000-0000000000a3', 'Carla', 'PT', 2735943, 'AO', 2240449);
  select current_city, origin_city into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a3';
  if v.current_city is distinct from 'Porto' or v.origin_city is distinct from 'Luanda' then raise exception 'city names: % %', v.current_city, v.origin_city; end if;

  -- The owner's own example: Portugal with Luanda. Refused.
  begin
    update public.profiles set current_city_id = 2240449 where id = '00000000-0000-0000-0000-0000000000a3';
    raise exception 'a city from another country was accepted';
  exception when check_violation then null; end;

  begin
    insert into public.profiles (id, full_name, current_city_id) values ('00000000-0000-0000-0000-0000000000a4', 'Duarte', 2267057);
    raise exception 'a city without a country was accepted';
  exception when check_violation then null; end;

  -- "My town is not in the list": free text, no id.
  update public.profiles set current_city_id = null, current_city = 'Aldeia do Meio' where id = '00000000-0000-0000-0000-0000000000a3';
  select current_city, current_city_id into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a3';
  if v.current_city is distinct from 'Aldeia do Meio' or v.current_city_id is not null then raise exception 'free text: % %', v.current_city, v.current_city_id; end if;

  -- Back to a listed city, then a client from before ids rewrites the text: the id no longer
  -- describes it and goes.
  update public.profiles set current_city_id = 2267057 where id = '00000000-0000-0000-0000-0000000000a3';
  update public.profiles set current_city = 'Lisbon' where id = '00000000-0000-0000-0000-0000000000a3';
  select current_city, current_city_id into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a3';
  if v.current_city is distinct from 'Lisbon' or v.current_city_id is not null then raise exception 'legacy text: % %', v.current_city, v.current_city_id; end if;

  -- The country moves under a city nobody touched: the city goes with it, it no longer belongs.
  update public.profiles set current_city_id = 2735943 where id = '00000000-0000-0000-0000-0000000000a3';
  update public.profiles set country_code = 'FR' where id = '00000000-0000-0000-0000-0000000000a3';
  select country, current_city, current_city_id into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a3';
  if v.country is distinct from 'França' or v.current_city is not null or v.current_city_id is not null then
    raise exception 'country moved: % % %', v.country, v.current_city, v.current_city_id;
  end if;

  -- Clearing the city from the list clears its text too.
  update public.profiles set current_city_id = 2988507 where id = '00000000-0000-0000-0000-0000000000a3';
  update public.profiles set current_city_id = null where id = '00000000-0000-0000-0000-0000000000a3';
  select current_city into v from public.profiles where id = '00000000-0000-0000-0000-0000000000a3';
  if v.current_city is not null then raise exception 'cleared city left its text: %', v.current_city; end if;
end $$;

-- ── 5. The trigger only runs on geography writes ──────────────────────────────────────────
do $$
begin
  -- Ten since 20261009210000, twelve with the destination (20261009240000).
  if (select cardinality(string_to_array(tgattr::text, ' ')) from pg_trigger
       where tgname = 'profiles_geo_sync' and tgrelid = 'public.profiles'::regclass) is distinct from 12 then
    raise exception 'profiles_geo_sync must be UPDATE OF the twelve geography columns, not every update';
  end if;
end $$;

-- ── 6. Nobody reads the index but the trigger; signed-in readers get the new columns ──────
-- profiles is granted COLUMN BY COLUMN in production (nothing at table level for anon or
-- authenticated), so the new columns are reachable only through the migration's own column grants.
-- Those live in each column's ACL (pg_attribute.attacl), which is what is read here: the shared
-- shim hands both roles table-level privileges, and has_column_privilege would see those instead.
-- (Revoking them here is no way round it: a table-level REVOKE also removes column grants.)
do $$
declare
  v_column text;
  v_acl text;
begin
  if has_table_privilege('anon', 'public.geo_city_index', 'select')
     or has_table_privilege('authenticated', 'public.geo_city_index', 'select') then
    raise exception 'geo_city_index is readable by a client role';
  end if;
  foreach v_column in array array['country_code', 'origin_country_code', 'current_city_id', 'origin_city_id', 'destination_country_code'] loop
    select coalesce(attacl::text, '') into v_acl from pg_attribute
     where attrelid = 'public.profiles'::regclass and attname = v_column;
    -- r = SELECT, a = INSERT, w = UPDATE.
    if v_acl !~ 'authenticated=[a-zA-Z*]*r' or v_acl !~ 'authenticated=[a-zA-Z*]*a' or v_acl !~ 'authenticated=[a-zA-Z*]*w' then
      raise exception 'authenticated lacks a column grant on %: %', v_column, v_acl;
    end if;
    if v_acl ~ 'anon=' then
      raise exception 'anon has a column grant on %: %', v_column, v_acl;
    end if;
  end loop;
  if has_function_privilege('authenticated', 'public.geo_resolve_place(text, boolean, text, boolean, text, integer, boolean, text, boolean)', 'execute') then
    raise exception 'geo_resolve_place is callable by a client';
  end if;
  -- The destination's name is read like the other places, and granted nothing else: the trigger
  -- writes it (production's INSERT/UPDATE on profiles are table-wide anyway — see section 8).
  select coalesce(attacl::text, '') into v_acl from pg_attribute
   where attrelid = 'public.profiles'::regclass and attname = 'destination_country';
  if v_acl !~ 'authenticated=r/' or v_acl ~ 'anon=' then
    raise exception 'destination_country must be granted SELECT only, to authenticated only: %', v_acl;
  end if;
end $$;

-- ── 7. The backfill matches only what is certain ──────────────────────────────────────────
-- Typed before codes existed. The trigger is bypassed the way production rows were written then.
alter table public.profiles disable trigger profiles_geo_sync;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000b1'), ('00000000-0000-0000-0000-0000000000b2'), ('00000000-0000-0000-0000-0000000000b3');
insert into public.profiles (id, full_name, country_code, country, current_city, origin_country_code, origin_country, origin_city) values
  ('00000000-0000-0000-0000-0000000000b1', 'Eva', 'PT', 'Portugal', 'porto', 'AO', 'Angola', 'LUANDA'),
  ('00000000-0000-0000-0000-0000000000b2', 'Filipe', 'PT', 'Portugal', 'Luanda', 'FR', 'França', 'Saint-Denis'),
  ('00000000-0000-0000-0000-0000000000b3', 'Gil', 'PT', 'Portugal', 'Vinduke', null, null, null);
alter table public.profiles enable trigger profiles_geo_sync;
\ir ../migrations/20261009220000_geo_city_backfill.sql
do $$
declare v record;
begin
  -- Both sides of one profile matched (one statement per side: a single statement would apply one).
  select current_city_id, current_city, origin_city_id, origin_city into v from public.profiles where id = '00000000-0000-0000-0000-0000000000b1';
  if v.current_city_id is distinct from 2735943 or v.current_city is distinct from 'Porto' or v.origin_city_id is distinct from 2240449 or v.origin_city is distinct from 'Luanda' then
    raise exception 'certain matches: % % % %', v.current_city_id, v.current_city, v.origin_city_id, v.origin_city;
  end if;
  -- Luanda under Portugal: not in that country. Saint-Denis in France: two of them. Neither guessed.
  select current_city_id, current_city, origin_city_id into v from public.profiles where id = '00000000-0000-0000-0000-0000000000b2';
  if v.current_city_id is not null or v.current_city is distinct from 'Luanda' or v.origin_city_id is not null then
    raise exception 'uncertain matches were guessed: % % %', v.current_city_id, v.current_city, v.origin_city_id;
  end if;
  if (select current_city_id from public.profiles where id = '00000000-0000-0000-0000-0000000000b3') is not null then
    raise exception 'a misspelt city was matched';
  end if;
end $$;

-- ── 8. The destination: a country by its code, its name always the reference name ──────────
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000d1');
insert into public.profiles (id, full_name) values ('00000000-0000-0000-0000-0000000000d1', 'Dina');
do $$
declare v record;
begin
  update public.profiles set destination_country_code = 'PT' where id = '00000000-0000-0000-0000-0000000000d1';
  select destination_country_code, destination_country into v from public.profiles where id = '00000000-0000-0000-0000-0000000000d1';
  if v.destination_country_code is distinct from 'PT' or v.destination_country is distinct from 'Portugal' then
    raise exception 'destination code → name: % %', v.destination_country_code, v.destination_country;
  end if;
  -- A name written directly (members can write any column of their own row) changes nothing.
  update public.profiles set destination_country = 'Atlântida' where id = '00000000-0000-0000-0000-0000000000d1';
  if (select destination_country from public.profiles where id = '00000000-0000-0000-0000-0000000000d1') is distinct from 'Portugal' then
    raise exception 'a written destination name was stored';
  end if;
  -- Lower case is the same code.
  update public.profiles set destination_country_code = 'ao' where id = '00000000-0000-0000-0000-0000000000d1';
  select destination_country_code, destination_country into v from public.profiles where id = '00000000-0000-0000-0000-0000000000d1';
  if v.destination_country_code is distinct from 'AO' or v.destination_country is distinct from 'Angola' then
    raise exception 'lower-case destination: % %', v.destination_country_code, v.destination_country;
  end if;
  begin
    update public.profiles set destination_country_code = 'ZZ' where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'an unknown destination code was accepted';
  exception when check_violation then null;
  end;
  update public.profiles set destination_country_code = null where id = '00000000-0000-0000-0000-0000000000d1';
  if (select destination_country from public.profiles where id = '00000000-0000-0000-0000-0000000000d1') is not null then
    raise exception 'a cleared destination left its name';
  end if;
  -- The other two places are untouched by a destination write.
  update public.profiles set country_code = 'PT', destination_country_code = 'CD' where id = '00000000-0000-0000-0000-0000000000d1';
  select country, destination_country into v from public.profiles where id = '00000000-0000-0000-0000-0000000000d1';
  if v.country is distinct from 'Portugal' or v.destination_country is distinct from 'República Democrática do Congo' then
    raise exception 'places mixed up: % / %', v.country, v.destination_country;
  end if;
end $$;

-- ── 9. Interests: travelling and migrating only ──────────────────────────────────────────
-- Rows holding the retired keys, then the migration again (it is idempotent): Investment and
-- Entrepreneurship become ONE Business where the first of them stood; Technology and Other go.
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000e1'), ('00000000-0000-0000-0000-0000000000e2'), ('00000000-0000-0000-0000-0000000000e3');
insert into public.profiles (id, full_name, interests) values
  ('00000000-0000-0000-0000-0000000000e1', 'Eli', array['interestOther', 'interestInvestment', 'interestStudy', 'interestEntrepreneurship', 'interestBusiness']),
  ('00000000-0000-0000-0000-0000000000e2', 'Fé', array['interestTechnology', 'interestOther']),
  ('00000000-0000-0000-0000-0000000000e3', 'Gui', array['interestTourism', 'interestFamily']);
\ir ../migrations/20261009240000_profile_destination_interests.sql
do $$
begin
  if (select interests from public.profiles where id = '00000000-0000-0000-0000-0000000000e1') is distinct from array['interestBusiness', 'interestStudy'] then
    raise exception 'retired keys merged wrongly: %', (select interests from public.profiles where id = '00000000-0000-0000-0000-0000000000e1');
  end if;
  if (select interests from public.profiles where id = '00000000-0000-0000-0000-0000000000e2') is distinct from '{}'::text[] then
    raise exception 'only-retired keys: %', (select interests from public.profiles where id = '00000000-0000-0000-0000-0000000000e2');
  end if;
  if (select interests from public.profiles where id = '00000000-0000-0000-0000-0000000000e3') is distinct from array['interestTourism', 'interestFamily'] then
    raise exception 'a row with no retired key was rewritten';
  end if;
end $$;

do $$ begin raise notice 'ALL GEO REFERENCE TESTS PASSED'; end $$;

rollback;
