/**
 * Atmospheric covers for the Visitas places carousel. Prefer a MapTiler
 * satellite still at the place's coordinates (pure imagery — no white POI
 * pins). Key: `VITE_MAPTILER_KEY`. Fall back to a stable local
 * `/covers/places-*.webp` when the key or coordinates are missing — those
 * stay inside CSP `img-src 'self'`.
 */

import { MAPTILER_STATIC_STYLE, maptilerStaticStillUrl } from './maptilerPlatform';

export const PLACE_FEED_COVERS = [
  '/covers/places-praia-tropical.webp',
  '/covers/places-santorini-poente.webp',
  '/covers/places-porto-douro.webp',
  '/covers/places-baia-calcaria.webp',
  '/covers/places-bangalos-sobre-agua.webp',
  '/covers/places-coliseu-poente.webp',
  '/covers/places-praca-comercio-lisboa.webp',
  '/covers/places-mercado-nocturno-africa.webp',
  '/covers/places-familia-poente-savana.webp',
  '/covers/places-rua-festa-brasil.webp',
  '/covers/places-praia-coqueiros.webp',
  '/covers/places-ceremonia-fogueira-aldeia.webp',
  '/covers/places-monumento-kinshasa.webp',
  '/covers/places-arco-triunfo.webp',
  '/covers/places-torre-eiffel.webp',
  '/covers/places-cafe-torre-eiffel.webp',
] as const;

/** Landscape still sized for the Para si rail (~4:3). */
const STATIC_WIDTH = 960;
const STATIC_HEIGHT = 720;
const STATIC_ZOOM = 12;

function hashKey(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) - hash) + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/** Stable cover for a country / place so the rail does not reshuffle on re-render. */
export function placeFeedCoverSrc(seed: string): string {
  const key = seed.trim().toLowerCase() || 'place';
  return PLACE_FEED_COVERS[hashKey(key) % PLACE_FEED_COVERS.length];
}

function finiteCoord(value: unknown, min: number, max: number): number | null {
  // Reject null/undefined before Number() — Number(null) is 0.
  if (value == null || typeof value === 'boolean' || typeof value === 'string' && value.trim() === '') {
    return null;
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function maptilerKeyFromEnv(): string | null {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const raw = env?.VITE_MAPTILER_KEY;
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  return key.length >= 8 ? key : null;
}

/**
 * MapTiler satellite still for a place (high-quality imagery, no POI icons).
 * Returns null when coordinates or the key are missing so the caller can fall
 * back to {@link placeFeedCoverSrc}.
 */
export function placeFeedMapsStaticSrc(input: {
  lat: number | null;
  lon: number | null;
  key?: string | null;
}): string | null {
  const lat = finiteCoord(input.lat, -90, 90);
  const lon = finiteCoord(input.lon, -180, 180);
  if (lat == null || lon == null) return null;

  const provided = typeof input.key === 'string' ? input.key.trim() : '';
  const key = provided.length >= 8 ? provided : maptilerKeyFromEnv();
  if (!key) return null;

  // Centered static map: lon,lat,zoom / WxH @2x webp. Host is named in CSP img-src.
  return maptilerStaticStillUrl({
    style: MAPTILER_STATIC_STYLE,
    lon,
    lat,
    zoom: STATIC_ZOOM,
    width: STATIC_WIDTH,
    height: STATIC_HEIGHT,
    key,
  });
}
