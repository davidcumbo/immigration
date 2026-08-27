/**
 * Geography reference data (continents + countries) for the client.
 *
 * Every page that renders a continent/country selector used to run its own Supabase query,
 * and re-ran the country query on each continent change. That is a Postgres round trip per
 * dropdown interaction for data that has not changed since it was seeded.
 *
 * This module collapses all of it into a single Redis-backed request to the Worker
 * (`GET /api/reference/geo`), shared across every caller in the tab for the lifetime of the
 * page session.
 *
 * FALLBACK. If the Worker route is unreachable, returns an unusable payload, or the cache
 * layer is disabled, this transparently falls back to the original direct Supabase queries.
 * No screen can break because the cache is unavailable — the worst case is the behaviour
 * these pages already had before the cache existed.
 */

import { supabase } from './supabase';

export interface GeoRow {
  id: string;
  name: string;
  continent_id?: string | null;
}

interface ReferenceGeoPayload {
  continents: GeoRow[];
  countries: GeoRow[];
}

/**
 * One in-flight request shared by every caller in the tab. Held as the promise rather than
 * the resolved value so eight components mounting at once produce one network request, not
 * eight. Cleared on failure so a transient error does not poison the rest of the session.
 */
let inFlight: Promise<ReferenceGeoPayload> | null = null;

function usable(payload: unknown): payload is ReferenceGeoPayload {
  if (typeof payload !== 'object' || payload === null) return false;
  const value = payload as Record<string, unknown>;
  return Array.isArray(value.continents)
    && Array.isArray(value.countries)
    && value.continents.length > 0
    && value.countries.length > 0;
}

async function fetchFromWorker(): Promise<ReferenceGeoPayload> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  // The route requires a session, exactly as the underlying tables now do. Without one there
  // is nothing to gain by asking — go straight to the direct query and let RLS answer.
  if (!token) throw new Error('reference_geo_unauthenticated');

  const response = await fetch('/api/reference/geo', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`reference_geo_${response.status}`);

  const payload = (await response.json()) as unknown;
  if (!usable(payload)) throw new Error('reference_geo_unusable');
  return payload;
}

async function fetchDirect(): Promise<ReferenceGeoPayload> {
  const [continentsResult, countriesResult] = await Promise.all([
    supabase.from('continents').select('id,name').order('name'),
    supabase.from('countries').select('id,name,continent_id').order('name'),
  ]);
  return {
    continents: (continentsResult.data ?? []) as GeoRow[],
    countries: (countriesResult.data ?? []) as GeoRow[],
  };
}

function loadGeo(): Promise<ReferenceGeoPayload> {
  if (!inFlight) {
    inFlight = fetchFromWorker()
      .catch(() => fetchDirect())
      .catch(() => ({ continents: [], countries: [] }));
    // An empty result means both paths failed; do not memoize that for the whole session.
    inFlight = inFlight.then((payload) => {
      if (!usable(payload)) inFlight = null;
      return payload;
    });
  }
  return inFlight;
}

export async function fetchContinents(): Promise<GeoRow[]> {
  return (await loadGeo()).continents;
}

/**
 * Countries for one continent, filtered client-side from the shared payload — no second
 * network request when the user switches continent.
 *
 * Ids are compared as strings because `continents.id`/`countries.continent_id` are SERIAL
 * columns: PostgREST returns them as JSON numbers while the generated types and the calling
 * components treat them as strings. Comparing loosely here avoids a silent empty dropdown.
 */
export async function fetchCountriesByContinent(continentId: string): Promise<GeoRow[]> {
  const { countries } = await loadGeo();
  const wanted = String(continentId);
  return countries.filter((country) => String(country.continent_id ?? '') === wanted);
}
