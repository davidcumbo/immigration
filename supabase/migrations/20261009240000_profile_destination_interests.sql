-- =====================================================================================
-- profile_destination_interests — the destination country on the profile, and interests that
-- are about travelling and migrating only (step 4 of the geography work, with 20261009242000
-- (the profile page's read paths), 20261009245000 (groups ↔ ISO) and 20261009250000 (the engine))
--
-- OWNER (2026-10-09): "Ponha também país de Destino"; interests should be "apenas interesses
-- relacionados às viagens e emigração turismo e coisas relacionadas"; and, for all of it, "NADA
-- PODE PESAR NA PLATAFORMA".
--
-- 1. profiles.destination_country_code (ISO, written by the member) and destination_country (the
--    reference name of that code, ALWAYS set by profiles_geo_sync — a name written directly is
--    replaced). A destination is a country: no city, and no stored continent. It is a profile field
--    like the other two places — members read it and the profile page shows it.
--    It is NOT journey_profiles.destination_country. That row is a private dossier (legal status,
--    visa refusals, deportations; owner and admins only), and nothing here reads or copies it.
-- 2. Interests: Investment and Entrepreneurship merge into Business; Technology and Other go.
--    The list itself is PROFILE_INTEREST_KEYS in src/lib/profileInterests.ts; the engine's
--    translation of the keys is 20261009250000_rec_profile_signals.sql.
--
-- Additive for every reader: nothing is renamed or narrowed, so it is safe to apply before the
-- matching frontend deploys — and it must be applied BEFORE it, because the new pages select
-- destination_country.
--
-- WEIGHT. Two nullable columns. The trigger still fires only on the geography columns. The
-- interests rewrite touches, once, the few rows that hold a retired key.
-- =====================================================================================

-- ── 1. The destination ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS destination_country_code text CHECK (destination_country_code ~ '^[A-Z]{2}$'),
  ADD COLUMN IF NOT EXISTS destination_country text;

-- Read like the other two places (profiles' SELECT is granted column by column). INSERT and
-- UPDATE are table-wide for `authenticated` today (RLS keeps them to the member's own row), so
-- these two grants only matter if that is ever narrowed to columns — the code must stay writable.
-- The name is never trusted from a writer: the trigger below always rewrites it from the code.
GRANT SELECT (destination_country_code, destination_country) ON public.profiles TO authenticated;
GRANT INSERT (destination_country_code) ON public.profiles TO authenticated;
GRANT UPDATE (destination_country_code) ON public.profiles TO authenticated;

CREATE OR REPLACE FUNCTION public.profiles_geo_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_insert boolean := TG_OP = 'INSERT';
  r record;
BEGIN
  SELECT * INTO r FROM public.geo_resolve_place(
    NEW.country_code, CASE WHEN v_insert THEN NEW.country_code IS NOT NULL ELSE NEW.country_code IS DISTINCT FROM OLD.country_code END,
    NEW.country, CASE WHEN v_insert THEN NEW.country IS NOT NULL ELSE NEW.country IS DISTINCT FROM OLD.country END,
    NEW.continent,
    NEW.current_city_id, CASE WHEN v_insert THEN NEW.current_city_id IS NOT NULL ELSE NEW.current_city_id IS DISTINCT FROM OLD.current_city_id END,
    NEW.current_city, CASE WHEN v_insert THEN NEW.current_city IS NOT NULL ELSE NEW.current_city IS DISTINCT FROM OLD.current_city END);
  NEW.country_code := r.code;
  NEW.country := r.name;
  NEW.continent := r.continent;
  NEW.current_city_id := r.city_id;
  NEW.current_city := r.city;

  SELECT * INTO r FROM public.geo_resolve_place(
    NEW.origin_country_code, CASE WHEN v_insert THEN NEW.origin_country_code IS NOT NULL ELSE NEW.origin_country_code IS DISTINCT FROM OLD.origin_country_code END,
    NEW.origin_country, CASE WHEN v_insert THEN NEW.origin_country IS NOT NULL ELSE NEW.origin_country IS DISTINCT FROM OLD.origin_country END,
    NEW.origin_continent,
    NEW.origin_city_id, CASE WHEN v_insert THEN NEW.origin_city_id IS NOT NULL ELSE NEW.origin_city_id IS DISTINCT FROM OLD.origin_city_id END,
    NEW.origin_city, CASE WHEN v_insert THEN NEW.origin_city IS NOT NULL ELSE NEW.origin_city IS DISTINCT FROM OLD.origin_city END);
  NEW.origin_country_code := r.code;
  NEW.origin_country := r.name;
  NEW.origin_continent := r.continent;
  NEW.origin_city_id := r.city_id;
  NEW.origin_city := r.city;

  -- The destination: a country only, chosen by its code. Its name is ALWAYS the reference name of
  -- that code — a member can write any column of their own row, so a name written directly is
  -- simply replaced, never stored. An unknown code is refused, like the other two places.
  IF NEW.destination_country_code IS NULL THEN
    NEW.destination_country := NULL;
  ELSE
    NEW.destination_country_code := upper(btrim(NEW.destination_country_code));
    SELECT c.name INTO NEW.destination_country
      FROM public.path_country_codes pc
      JOIN public.countries c ON c.id = pc.country_id
     WHERE pc.iso2 = NEW.destination_country_code;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'country_code_unknown' USING ERRCODE = '23514', DETAIL = NEW.destination_country_code;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.profiles_geo_sync() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_geo_sync ON public.profiles;
CREATE TRIGGER profiles_geo_sync
  BEFORE INSERT OR UPDATE OF
    country, country_code, continent,
    origin_country, origin_country_code, origin_continent,
    current_city, current_city_id,
    origin_city, origin_city_id,
    destination_country, destination_country_code
  ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_geo_sync();

-- ── 2. Interests: travelling and migrating only ───────────────────────────────────────────
-- Investment and Entrepreneurship become Business; Technology and Other go. Order is kept (the
-- profile page lists them as stored), and a key the member already had is not repeated.
UPDATE public.profiles p
   SET interests = (
     SELECT COALESCE(array_agg(m.k ORDER BY m.first_pos), '{}'::text[])
       FROM (
         SELECT CASE WHEN u.i IN ('interestInvestment', 'interestEntrepreneurship')
                     THEN 'interestBusiness' ELSE u.i END AS k,
                min(u.pos) AS first_pos
           FROM unnest(p.interests) WITH ORDINALITY AS u(i, pos)
          WHERE u.i NOT IN ('interestTechnology', 'interestOther')
          GROUP BY 1
       ) m)
 WHERE p.interests && ARRAY['interestInvestment', 'interestEntrepreneurship',
                            'interestTechnology', 'interestOther']::text[];

NOTIFY pgrst, 'reload schema';
