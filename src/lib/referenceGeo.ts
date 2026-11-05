/**
 * Geography reference data (continents + countries) for the client.
 *
 * Every page that renders a continent/country selector used to run its own Supabase query,
 * and re-ran the country query on each continent change. That is a Postgres round trip per
 * dropdown interaction for data that has not changed since it was seeded.
 *
 * This module collapses all of it into a single Redis-backed request to the Worker
 * (`GET /api/public/reference/geo`), shared across every caller in the tab for the lifetime of
 * the page session.
 *
 * WHY THE *PUBLIC* ROUTE, EVEN WHEN SIGNED IN. Geography is needed before a session exists —
 * the signup form asks for continent and country. Since anonymous access to the database was
 * revoked, a pre-auth Supabase query returns nothing at all, which is what broke the signup
 * selectors. Pointing every caller at the public route means one code path that works
 * identically logged-in and logged-out, with no session lookup on the critical path. The
 * payload is the same either way: it is a fixed projection over two reference tables with no
 * per-user component.
 *
 * FALLBACK, in order: public Worker route → direct Supabase query → empty. The middle tier
 * only succeeds for a signed-in caller, which is precisely when it is still worth trying. No
 * screen can break because the cache or the Worker is unavailable.
 */

import { supabase } from './supabase';
import { platformUrl } from './platform';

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
  // No Authorization header, deliberately: this endpoint serves anonymous callers, and sending
  // a token would be the one thing that could make the response vary by caller.
  const response = await fetch(platformUrl('/api/public/reference/geo'));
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

/** All countries, unfiltered — for pickers that are not continent-scoped
 *  (e.g. the Community Help creation form's country selector). */
export async function fetchAllCountries(): Promise<GeoRow[]> {
  return (await loadGeo()).countries;
}

/**
 * One country, from the same payload — no request of its own; null when there is no such row.
 * These are the only lookups of a country: no screen reads `countries` itself any more.
 */
export async function countryById(id: string): Promise<GeoRow | null> {
  const wanted = String(id);
  return (await fetchAllCountries()).find((country) => String(country.id) === wanted) ?? null;
}

/** By name, ignoring case (names are unique) — profiles and groups store the country's name. */
export async function countryByName(name: string): Promise<GeoRow | null> {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  return (await fetchAllCountries()).find((country) => country.name.toLowerCase() === wanted) ?? null;
}
