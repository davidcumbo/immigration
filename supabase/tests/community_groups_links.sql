-- Community groups ↔ the ISO country system (migration 20261009245000).
-- Owner, 2026-10-09: "Angolanos em Portugal" linked to Angola as origin and Portugal as destination,
-- "de forma perfeita", and "sempre que eu mandar criar novos grupos, não se pode esquecer dessas
-- ligações" — so every case below is a NEW insert or a rename: the trigger is what remembers.
-- Runs inside one transaction that is rolled back; ends with the PASSED notice the runner greps.
begin;

-- ── 1. A new group is linked from its name, in the four languages the seeds use ────────────
insert into public.community_groups (name, country_code, flag) values
  ('Angolanos em Portugal', 'ao', ''),
  ('Portugueses nos EUA', 'pt', ''),
  ('Portugueses na Suíça', 'pt', ''),
  ('Congolais au Canada', 'cd', ''),
  ('Marocains aux Pays-Bas', 'ma', ''),
  ('Congolais en Côte d''Ivoire', 'cg', ''),
  ('Mexicanos en Estados Unidos', 'mx', ''),
  ('Indians in UAE', 'in', ''),
  ('Chinese in UK', 'cn', ''),
  ('Angolanos em Dubai', 'ao', ''),
  ('Moçambicanos em Portugal (Lisboa)', 'mz', ''),
  ('Ucranianos em República Checa', 'ua', '');
do $$
declare
  expected constant jsonb := '{
    "Angolanos em Portugal": "PT", "Portugueses nos EUA": "US", "Portugueses na Suíça": "CH",
    "Congolais au Canada": "CA", "Marocains aux Pays-Bas": "NL", "Congolais en Côte d''Ivoire": "CI",
    "Mexicanos en Estados Unidos": "US", "Indians in UAE": "AE", "Chinese in UK": "GB",
    "Angolanos em Dubai": "AE", "Moçambicanos em Portugal (Lisboa)": "PT", "Ucranianos em República Checa": "CZ"}';
  r record;
begin
  for r in select name, origin_country_code, host_country_code, country_code from public.community_groups loop
    if r.host_country_code is distinct from expected->>r.name then
      raise exception 'host of "%": expected %, got %', r.name, expected->>r.name, r.host_country_code;
    end if;
    if r.origin_country_code is distinct from upper(r.country_code) then
      raise exception 'origin of "%": % for country_code %', r.name, r.origin_country_code, r.country_code;
    end if;
  end loop;
end $$;

-- ── 2. No single country: stored as unknown, never guessed ────────────────────────────────
insert into public.community_groups (name, country_code, flag) values
  ('Estudantes Angolanos no Exterior', 'ao', ''),
  ('Comunidade Global CPLP', 'br', ''),
  ('Cultura e Gastronomia Angolanos', 'ao', ''),
  ('Vistos e Documentação Europa', 'ao', ''),
  -- A famous city elsewhere, and a word two countries share: no link rather than a wrong one.
  ('Angolanos em Salvador', 'ao', ''),
  ('Congolais au Congo', 'cd', ''),
  ('Angolanos em Portugal e Espanha', 'ao', '');
do $$
begin
  if exists (select 1 from public.community_groups
              where name in ('Estudantes Angolanos no Exterior', 'Comunidade Global CPLP', 'Cultura e Gastronomia Angolanos',
                             'Vistos e Documentação Europa', 'Angolanos em Salvador', 'Congolais au Congo',
                             'Angolanos em Portugal e Espanha')
                and host_country_code is not null) then
    raise exception 'a group with no single country got a host: %', (
      select string_agg(name || '=' || host_country_code, ', ') from public.community_groups
       where host_country_code is not null and name in ('Estudantes Angolanos no Exterior', 'Comunidade Global CPLP',
             'Cultura e Gastronomia Angolanos', 'Vistos e Documentação Europa', 'Angolanos em Salvador',
             'Congolais au Congo', 'Angolanos em Portugal e Espanha'));
  end if;
end $$;

-- ── 3. Explicit codes win; country_code follows an explicit origin ─────────────────────────
insert into public.community_groups (name, origin_country_code, host_country_code, flag)
  values ('Guineenses no Porto', 'gw', 'pt', '');
do $$
declare v record;
begin
  select origin_country_code, host_country_code, country_code into v from public.community_groups where name = 'Guineenses no Porto';
  if v.origin_country_code is distinct from 'GW' or v.host_country_code is distinct from 'PT' or v.country_code is distinct from 'gw' then
    raise exception 'explicit codes: % % %', v.origin_country_code, v.host_country_code, v.country_code;
  end if;
end $$;

-- ── 4. Renames: the host follows a name that names a country, and only then ──────────────────
update public.community_groups set name = 'Angolanos em Espanha' where name = 'Angolanos em Portugal';
update public.community_groups set name = 'Guineenses na Grande Lisboa' where name = 'Guineenses no Porto';
update public.community_groups set host_country_code = null where name = 'Portugueses na Suíça';
update public.community_groups set name = 'Portugueses em Genebra' where name = 'Portugueses na Suíça';
update public.community_groups set country_code = 'br' where name = 'Indians in UAE';
do $$
begin
  if (select host_country_code from public.community_groups where name = 'Angolanos em Espanha') is distinct from 'ES' then
    raise exception 'a rename to another country was not followed';
  end if;
  if (select host_country_code from public.community_groups where name = 'Guineenses na Grande Lisboa') is distinct from 'PT' then
    raise exception 'a rename that names no country moved the group';
  end if;
  if (select host_country_code from public.community_groups where name = 'Portugueses em Genebra') is not null then
    raise exception 'an explicitly cleared host came back';
  end if;
  if (select origin_country_code from public.community_groups where name = 'Indians in UAE') is distinct from 'BR' then
    raise exception 'the origin did not follow country_code';
  end if;
end $$;

-- ── 5. A link is to a country that exists, or it is refused ────────────────────────────────
do $$
begin
  begin
    insert into public.community_groups (name, origin_country_code, flag) values ('Ensaio', 'ZZ', '');
    raise exception 'an origin that is no country was accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.community_groups set host_country_code = 'XX' where name = 'Chinese in UK';
    raise exception 'a host that is no country was accepted';
  exception when foreign_key_violation then null;
  end;
end $$;

-- ── 6. Nothing new is readable or callable by a client ─────────────────────────────────────
do $$
begin
  if has_table_privilege('anon', 'public.geo_country_names', 'select')
     or has_table_privilege('authenticated', 'public.geo_country_names', 'select') then
    raise exception 'geo_country_names is readable by a client role';
  end if;
  if has_function_privilege('authenticated', 'public.geo_country_code_in_name(text)', 'execute')
     or has_function_privilege('anon', 'public.geo_country_code_in_name(text)', 'execute') then
    raise exception 'geo_country_code_in_name is callable by a client';
  end if;
  -- Every country can be named (769 names in four languages fold into ~670 distinct ones).
  if (select count(distinct iso2) from public.geo_country_names) is distinct from (select count(*) from public.path_country_codes) then
    raise exception 'a country has no name: % of %', (select count(distinct iso2) from public.geo_country_names),
      (select count(*) from public.path_country_codes);
  end if;
  if exists (select 1 from public.geo_country_names where name_norm in ('congo', 'salvador', 'granada', 'georgia', 'guadalupe')) then
    raise exception 'an ambiguous name is in the table';
  end if;
end $$;

-- ── 7. Groups from before the link: the migration links them by the same rules ─────────────
alter table public.community_groups disable trigger community_groups_geo_sync;
insert into public.community_groups (name, country_code, flag) values
  ('Cabo-verdianos em Holanda', 'cv', ''), ('Santomenses no Exterior', 'st', '');
alter table public.community_groups enable trigger community_groups_geo_sync;
\ir ../migrations/20261009245000_community_groups_iso_links.sql
do $$
declare v record;
begin
  select origin_country_code, host_country_code into v from public.community_groups where name = 'Cabo-verdianos em Holanda';
  if v.origin_country_code is distinct from 'CV' or v.host_country_code is distinct from 'NL' then
    raise exception 'backfill: % %', v.origin_country_code, v.host_country_code;
  end if;
  select origin_country_code, host_country_code into v from public.community_groups where name = 'Santomenses no Exterior';
  if v.origin_country_code is distinct from 'ST' or v.host_country_code is not null then
    raise exception 'backfill guessed: % %', v.origin_country_code, v.host_country_code;
  end if;
end $$;

do $$ begin raise notice 'ALL COMMUNITY GROUP LINK TESTS PASSED'; end $$;

rollback;
