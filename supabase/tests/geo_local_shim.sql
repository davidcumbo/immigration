-- Local stand-in for what migration 20261009210000_geo_reference.sql builds on, as production has
-- it: the continents and countries reference tables, the ISO bridge, paths_normalize_text and the
-- profile's text geography columns. Used ONLY by run_platform_db_tests.sh / the PGlite runner, on
-- top of ads_local_shim.sql (roles, auth.uid(), profiles).

CREATE TABLE IF NOT EXISTS public.continents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar NOT NULL
);
CREATE TABLE IF NOT EXISTS public.countries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar NOT NULL,
  continent_id uuid REFERENCES public.continents(id) ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS public.path_country_codes (
  country_id uuid PRIMARY KEY REFERENCES public.countries(id) ON DELETE CASCADE,
  iso2 text NOT NULL UNIQUE CHECK (iso2 ~ '^[A-Z]{2}$')
);

INSERT INTO public.continents (name) VALUES ('África'), ('América'), ('Ásia'), ('Europa'), ('Oceania');

-- Three of the 105 countries production already has, under production's own names and with fixed
-- ids, so the suite can prove the migration leaves them exactly as they were.
INSERT INTO public.countries (id, name, continent_id) VALUES
  ('00000000-0000-0000-0000-00000000c0a0', 'Angola', (SELECT id FROM public.continents WHERE name = 'África')),
  ('00000000-0000-0000-0000-00000000c0a1', 'Portugal', (SELECT id FROM public.continents WHERE name = 'Europa')),
  ('00000000-0000-0000-0000-00000000c0a2', 'República Democrática do Congo', (SELECT id FROM public.continents WHERE name = 'África'));
INSERT INTO public.path_country_codes (country_id, iso2) VALUES
  ('00000000-0000-0000-0000-00000000c0a0', 'AO'),
  ('00000000-0000-0000-0000-00000000c0a1', 'PT'),
  ('00000000-0000-0000-0000-00000000c0a2', 'CD');

-- Verbatim from 20260902120100_paths_rpcs.sql.
CREATE OR REPLACE FUNCTION public.paths_normalize_text(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $function$
  SELECT lower(translate(
    COALESCE(p_text, ''),
    'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÇçÑñÝÿý',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnYyy'
  ));
$function$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS continent text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS current_city text,
  ADD COLUMN IF NOT EXISTS origin_continent text,
  ADD COLUMN IF NOT EXISTS origin_country text,
  ADD COLUMN IF NOT EXISTS origin_city text;

-- Step 4 (20261009240000): the interests the travel-only rewrite reads.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS interests text[];

-- Step 4 (20261009245000): community_groups as production has it, for the ISO links.
CREATE TABLE IF NOT EXISTS public.community_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  members_count integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  country_code text,
  flag text,
  member_count integer DEFAULT 0,
  color text,
  banner_url text,
  category text,
  created_by uuid,
  community_id uuid
);
