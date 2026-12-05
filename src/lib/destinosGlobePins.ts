/**
 * Destinos globe flag-pin visibility: only countries whose capital is in the
 * current view, preferring larger countries at low zoom. Smaller countries
 * appear as the member zooms in — keeps the sphere readable.
 */

export type DestinosPinCandidate = {
  code: string;
  /** [lng, lat] — MapLibre order. */
  lngLat: [number, number];
  /** Country area in km² (0 when unknown). */
  area: number;
  /** Projected screen position in CSS pixels. */
  screen: { x: number; y: number };
};

/** Minimum country area (km²) allowed at a given zoom. */
export function minAreaForGlobeZoom(zoom: number): number {
  // Sphere overview: mid-size countries stay (collision thins stacks).
  if (zoom < 2.0) return 80_000;
  if (zoom < 2.6) return 250_000;
  if (zoom < 3.2) return 500_000;
  if (zoom < 3.8) return 200_000;
  if (zoom < 4.6) return 50_000;
  if (zoom < 5.4) return 10_000;
  return 0;
}

/** Approximate pin footprint — keep neighbouring flags from stacking. */
export const DESTINOS_PIN_MIN_GAP_PX = 56;

export type DestinosPinBounds = {
  contains: (lngLat: [number, number]) => boolean;
};

/**
 * Which pin codes should show for this camera: in-bounds + large enough for
 * the zoom, then greedily spaced on screen. The active country always wins.
 */
export function chooseVisibleDestinosPins(
  candidates: readonly DestinosPinCandidate[],
  opts: {
    bounds: DestinosPinBounds;
    zoom: number;
    activeCode: string;
    minGapPx?: number;
  },
): Set<string> {
  const active = opts.activeCode.toUpperCase();
  const minArea = minAreaForGlobeZoom(opts.zoom);
  const minGap = opts.minGapPx ?? DESTINOS_PIN_MIN_GAP_PX;
  const minGapSq = minGap * minGap;

  const eligible = candidates.filter((pin) => {
    if (pin.code.toUpperCase() === active) return true;
    if (pin.area < minArea) return false;
    return opts.bounds.contains(pin.lngLat);
  });

  eligible.sort((a, b) => {
    const aActive = a.code.toUpperCase() === active ? 1 : 0;
    const bActive = b.code.toUpperCase() === active ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    return b.area - a.area;
  });

  const chosen = new Set<string>();
  const placed: { x: number; y: number }[] = [];

  for (const pin of eligible) {
    const isActive = pin.code.toUpperCase() === active;
    const clear = placed.every((point) => {
      const dx = point.x - pin.screen.x;
      const dy = point.y - pin.screen.y;
      return dx * dx + dy * dy >= minGapSq;
    });
    if (!clear && !isActive) continue;
    chosen.add(pin.code.toUpperCase());
    placed.push(pin.screen);
  }

  return chosen;
}
