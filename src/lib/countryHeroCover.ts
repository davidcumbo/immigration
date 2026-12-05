/**
 * Atmospheric covers for the Destinos country page hero. Prefer a city-pool
 * still seeded by the capital name so each country gets a stable “capital”
 * look without a per-country photo library. When MapTiler is entitled and
 * coordinates are known later, callers can prefer {@link placeFeedMapsStaticSrc}.
 */

export const COUNTRY_CAPITAL_COVERS = [
  '/covers/cities-orla-luanda.webp',
  '/covers/cities-orla-noturna.webp',
  '/covers/cities-avenida-africana.webp',
  '/covers/cities-avenida-entardecer.webp',
  '/covers/cities-chegada-cidade.webp',
  '/covers/cities-skyline-kinshasa-ilustrado.webp',
  '/covers/cities-skyline-noturno-mono.webp',
  '/covers/cities-skyline-nova-iorque-mono.webp',
  '/covers/places-praca-comercio-lisboa.webp',
  '/covers/places-porto-douro.webp',
  '/covers/places-torre-eiffel.webp',
  '/covers/places-coliseu-poente.webp',
  '/covers/places-santorini-poente.webp',
  '/covers/places-monumento-kinshasa.webp',
  '/covers/places-mercado-nocturno-africa.webp',
  '/covers/places-rua-festa-brasil.webp',
] as const;

function hashKey(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) - hash) + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/** Stable capital cover for a country — same seed → same still across visits. */
export function countryCapitalCoverSrc(code: string, capitalName: string | null | undefined): string {
  const iso = code.trim().toUpperCase() || 'XX';
  const capital = (capitalName ?? '').trim().toLowerCase() || 'capital';
  const seed = `${iso}:${capital}`;
  return COUNTRY_CAPITAL_COVERS[hashKey(seed) % COUNTRY_CAPITAL_COVERS.length];
}
