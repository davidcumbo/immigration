-- =====================================================================================
-- geo_city_backfill — the cities profiles already typed, matched where the match is certain
--
-- Runs AFTER scripts/load-geo-city-index.mjs has filled public.geo_city_index (the guard below
-- refuses to run on an empty index, which would match nothing and look like success).
--
-- A typed city becomes an id only when, in that profile's own country, exactly ONE city has that
-- name (ignoring accents and case). "Porto" in Portugal is matched; "Vinduke" (Windhoek, misspelt)
-- and "Luanda" under Portugal are not — they keep their text, no id, and the profile editor asks
-- their owner to pick from the list. Nothing is guessed.
--
-- Two statements, not one: two data-modifying CTEs that update the same profile row in a single
-- statement apply only ONE of the changes, which would silently drop a profile's second match.
-- =====================================================================================

DO $guard$
BEGIN
  IF (SELECT count(*) FROM public.geo_city_index) < 200 THEN
    RAISE EXCEPTION 'load the city index first: node scripts/load-geo-city-index.mjs';
  END IF;
END
$guard$;

-- The one city of that name in that country, or nothing.
CREATE OR REPLACE FUNCTION pg_temp.geo_certain_city(p_code text, p_city text)
RETURNS integer
LANGUAGE sql
STABLE
AS $function$
  SELECT CASE WHEN count(*) = 1 THEN min(g.city_ids[c.n]) END
    FROM public.geo_city_index g
   CROSS JOIN LATERAL unnest(g.names_pt) WITH ORDINALITY AS c(name, n)
   WHERE g.country_code = p_code
     AND nullif(btrim(p_city), '') IS NOT NULL
     AND public.paths_normalize_text(c.name) = public.paths_normalize_text(btrim(p_city));
$function$;

UPDATE public.profiles
   SET current_city_id = pg_temp.geo_certain_city(country_code, current_city)
 WHERE country_code IS NOT NULL AND current_city_id IS NULL
   AND pg_temp.geo_certain_city(country_code, current_city) IS NOT NULL;

UPDATE public.profiles
   SET origin_city_id = pg_temp.geo_certain_city(origin_country_code, origin_city)
 WHERE origin_country_code IS NOT NULL AND origin_city_id IS NULL
   AND pg_temp.geo_certain_city(origin_country_code, origin_city) IS NOT NULL;
