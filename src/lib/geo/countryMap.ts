/**
 * A country's map on its Destinos page (the owner, 2026-10-30: "mostrar o mapa, somente onde está
 * delimitado o dito país, sem pesar a plataforma").
 *
 * One small static file per country (scripts/generate-country-maps.mjs → public/geo/v1/maps/<CC>.json,
 * from Natural Earth, public domain): the country's outline and the land around it, already
 * projected, cropped and simplified — 4.5 KB on average. It is fetched only when someone opens that
 * country's page, cached for good by the browser (/geo/* is immutable), and drawn as an inline SVG.
 * No map library, no tiles, no database read.
 */

import { platformUrl } from '../platform';

export const COUNTRY_MAPS_BASE = '/geo/v1/maps';

export interface CountryMapShape {
  width: number;
  height: number;
  /** The land around the country, as an SVG path. */
  land: string;
  /** The country itself, as an SVG path. */
  country: string;
  /** The centre of a country too small to see at this scale, to draw a ring around it. */
  ring: [number, number] | null;
}

/** Path data only: move, line and close commands with numbers — nothing else reaches the page. */
const PATH = /^[MmLlZz0-9 .-]*$/;

export function parseCountryMap(data: unknown): CountryMapShape | null {
  if (!data || typeof data !== 'object') return null;
  const { v, w, h, land, country, ring } = data as Record<string, unknown>;
  if (v !== 1 || typeof w !== 'number' || typeof h !== 'number' || w <= 0 || h <= 0 || w > 2000 || h > 2000) return null;
  if (typeof land !== 'string' || typeof country !== 'string' || !PATH.test(land) || !PATH.test(country)) return null;
  const ringOk = Array.isArray(ring) && ring.length === 2 && ring.every((n) => typeof n === 'number' && Number.isFinite(n));
  return { width: w, height: h, land, country, ring: ringOk ? [ring[0] as number, ring[1] as number] : null };
}

export async function loadCountryMap(code: string, fetcher: typeof fetch = fetch): Promise<CountryMapShape> {
  const iso = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso)) throw new Error('invalid country code');
  const response = await fetcher(platformUrl(`${COUNTRY_MAPS_BASE}/${iso}.json`));
  if (!response.ok) throw new Error(`map for ${iso} unavailable`);
  const shape = parseCountryMap(await response.json());
  if (!shape) throw new Error(`map for ${iso} is malformed`);
  return shape;
}
