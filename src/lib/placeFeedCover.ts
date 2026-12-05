/**
 * Atmospheric covers for the Visitas places carousel. Local assets stay inside
 * CSP (`img-src 'self'`). When a Maps Static key is entitled later, the same
 * helper can prefer a satellite still from coordinates without changing callers.
 */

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

/**
 * Optional Google Maps Static still when a key is present (Worker or Vite).
 * Returns null today until Maps Static is entitled and CSP lists the host —
 * callers fall back to {@link placeFeedCoverSrc}.
 */
export function placeFeedMapsStaticSrc(_input: {
  lat: number | null;
  lon: number | null;
  key?: string | null;
}): string | null {
  return null;
}
