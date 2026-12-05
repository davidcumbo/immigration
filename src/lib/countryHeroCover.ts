/**
 * Destinos country-page hero cover for the capital.
 *
 * Order (every step is country-true — never a hashed pick from another city):
 * 1. Wikimedia Commons photograph of that country's capital
 *    (`capitalCovers.generated.ts`, from the capital's Wikipedia page).
 * 2. MapTiler satellite still centred on the capital's coordinates (same
 *    `VITE_MAPTILER_KEY`; pure imagery, no POI pins) when Commons has no still.
 * 3. A local still only when it is curated for that ISO country.
 * 4. null — the page draws the country outline map / neutral wash instead
 *    of a wrong city's photograph.
 */

import { capitalCoverSrc } from './geo/capitalCovers.generated';
import { capitalCoords } from './geo/capitalCoords.generated';
import { placeFeedMapsStaticSrc } from './placeFeedCover';

/**
 * Wikimedia only serves certain thumbnail widths. `1600px` returns HTTP 400
 * (2026-12-05); `1280px` / `1920px` work. Prefer the upload host (same path).
 */
export function normalizeWikimediaCoverUrl(url: string): string {
  return url
    .replace('https://thumb.wikimedia.org/', 'https://upload.wikimedia.org/')
    .replace(/\/1600px-/g, '/1280px-');
}

/**
 * Local stills that truly depict that country / capital. Adding a path here
 * for the wrong ISO is a product bug — prefer Commons / MapTiler when in doubt.
 */
export const COUNTRY_CAPITAL_LOCAL_COVERS: Readonly<Record<string, string>> = Object.freeze({
  AO: '/covers/cities-orla-luanda.webp',
  PT: '/covers/places-praca-comercio-lisboa.webp',
  FR: '/covers/places-torre-eiffel.webp',
  IT: '/covers/places-coliseu-poente.webp',
  CD: '/covers/cities-skyline-kinshasa-ilustrado.webp',
});

export function countryCapitalLocalCoverSrc(code: string): string | null {
  const iso = code.trim().toUpperCase();
  return COUNTRY_CAPITAL_LOCAL_COVERS[iso] ?? null;
}

/**
 * Cover URL for the country's capital, or null when none is country-true.
 * Callers must not invent a substitute from another country's photo.
 */
export function countryCapitalCoverSrc(
  code: string,
  _capitalName?: string | null,
  options?: { maptilerKey?: string | null },
): string | null {
  const iso = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso)) return null;

  const commons = capitalCoverSrc(iso);
  if (commons) return normalizeWikimediaCoverUrl(commons);

  const coords = capitalCoords(iso);
  if (coords) {
    const [lat, lon] = coords;
    const maps = placeFeedMapsStaticSrc({
      lat,
      lon,
      key: options?.maptilerKey,
    });
    if (maps) return maps;
  }

  return countryCapitalLocalCoverSrc(iso);
}
