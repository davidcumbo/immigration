/**
 * Visitas suggestions on the Home Feed — Worker only, never a direct PostgREST call.
 * One country card per discovery slot: "Locais para visitar em {país}".
 */

import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';
import { safeHref } from './safeUrl';
import { normalizeUserText } from './textSecurity';

const ISO2 = /^[A-Za-z]{2}$/;

export const PLACES_TO_VISIT_FEED_LIMIT = 6;
/** One country card per discovery slot. */
export const PLACES_PER_SLOT = 1;
export const PLACE_PROOF_AVATARS_MAX = 3;

export interface PlacesToVisitPlace {
  placeName: string;
  placeNameNorm: string;
  visitCount: number;
  proofAvatars: string[];
  proofCount: number;
  /** Average check-in point when the Worker includes it; otherwise the map uses the place name. */
  lat: number | null;
  lon: number | null;
}

export interface PlacesToVisitCountry {
  id: string;
  countryCode: string;
  countryName: string;
  reason: string;
  placeTotal: number;
  places: PlacesToVisitPlace[];
}

function normalizeProofAvatars(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    const href = safeHref(entry, { allowRelative: true });
    if (href && !out.includes(href)) out.push(href);
    if (out.length >= PLACE_PROOF_AVATARS_MAX) break;
  }
  return out;
}

function normalizePlace(raw: unknown): PlacesToVisitPlace | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const placeName = normalizeUserText(
    typeof (row.place_name ?? row.placeName) === 'string'
      ? String(row.place_name ?? row.placeName)
      : '',
    200,
  ).trim();
  const placeNameNorm = normalizeUserText(
    typeof (row.place_name_norm ?? row.placeNameNorm) === 'string'
      ? String(row.place_name_norm ?? row.placeNameNorm)
      : '',
    200,
  ).trim();
  if (!placeName || !placeNameNorm) return null;
  const visitRaw = Number(row.visit_count ?? row.visitCount);
  const visitCount = Number.isFinite(visitRaw) ? Math.max(0, Math.floor(visitRaw)) : 0;
  const proofAvatars = normalizeProofAvatars(row.proof_avatars ?? row.proofAvatars);
  const proofRaw = Number(row.proof_count ?? row.proofCount);
  const proofCount = Number.isFinite(proofRaw)
    ? Math.max(0, Math.floor(proofRaw))
    : proofAvatars.length;
  const latRaw = Number(row.lat);
  const lonRaw = Number(row.lon);
  const lat = Number.isFinite(latRaw) && latRaw >= -90 && latRaw <= 90 ? latRaw : null;
  const lon = Number.isFinite(lonRaw) && lonRaw >= -180 && lonRaw <= 180 ? lonRaw : null;
  return {
    placeName,
    placeNameNorm,
    visitCount,
    proofAvatars,
    proofCount: Math.max(proofCount, proofAvatars.length),
    lat,
    lon,
  };
}

export function normalizePlacesToVisitItems(rows: unknown): PlacesToVisitCountry[] {
  const list = Array.isArray(rows) ? rows : [];
  const out: PlacesToVisitCountry[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const codeRaw = typeof (row.country_code ?? row.countryCode) === 'string'
      ? String(row.country_code ?? row.countryCode).trim()
      : '';
    if (!ISO2.test(codeRaw)) continue;
    const countryCode = codeRaw.toUpperCase();
    const id = typeof row.id === 'string' && row.id.trim()
      ? row.id.trim().toLowerCase()
      : countryCode.toLowerCase();
    if (seen.has(id)) continue;
    const countryName = normalizeUserText(
      typeof (row.country_name ?? row.countryName) === 'string'
        ? String(row.country_name ?? row.countryName)
        : countryCode,
      120,
    ).trim() || countryCode;
    const reason = typeof row.reason === 'string' ? row.reason.trim().slice(0, 40) : 'discovery';
    const placesRaw = Array.isArray(row.places) ? row.places : [];
    const places: PlacesToVisitPlace[] = [];
    for (const place of placesRaw) {
      const normalized = normalizePlace(place);
      if (normalized) places.push(normalized);
      if (places.length >= 5) break;
    }
    if (places.length === 0) continue;
    const totalRaw = Number(row.place_total ?? row.placeTotal);
    const placeTotal = Number.isFinite(totalRaw)
      ? Math.max(places.length, Math.floor(totalRaw))
      : places.length;
    seen.add(id);
    out.push({
      id,
      countryCode,
      countryName,
      reason,
      placeTotal,
      places,
    });
  }
  return out;
}

export async function fetchPlacesToVisitFeed(
  viewerId: string | undefined,
  limit = PLACES_TO_VISIT_FEED_LIMIT,
): Promise<PlacesToVisitCountry[]> {
  if (!viewerId) return [];
  try {
    const token = await freshAccessToken(viewerId);
    if (!token) return [];
    const response = await fetch(
      platformUrl(`/api/feed/places-to-visit?limit=${Math.max(1, Math.min(12, limit))}`),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!response.ok) return [];
    const payload = await response.json() as { items?: unknown };
    return normalizePlacesToVisitItems(payload.items);
  } catch {
    return [];
  }
}

const exposureKey = (viewerId: string) => `places-to-visit-feed-seen:${viewerId}`;

export function readPlacesToVisitFeedSeen(viewerId: string | undefined): number {
  if (!viewerId) return 0;
  try {
    const value = Number(sessionStorage.getItem(exposureKey(viewerId)));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function markPlacesToVisitFeedSeen(viewerId: string): void {
  try {
    sessionStorage.setItem(exposureKey(viewerId), String(Date.now()));
  } catch {
    /* Storage is optional. */
  }
}
