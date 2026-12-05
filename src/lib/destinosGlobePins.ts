/**
 * Destinos globe/map flag-pin visibility: only countries whose capital is in
 * the current view, preferring larger countries at low zoom. Smaller countries
 * appear as the member zooms in — keeps the sphere and the peek map readable.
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

/**
 * Minimum country area (km²) allowed at a given zoom.
 * Ladder is monotonic: farther out → only the largest countries.
 */
export function minAreaForGlobeZoom(zoom: number): number {
  // Space / whole-hemisphere overview — continent-scale only.
  if (zoom < 1.9) return 2_000_000;
  if (zoom < 2.5) return 1_000_000;
  if (zoom < 3.1) return 450_000;
  if (zoom < 3.7) return 180_000;
  if (zoom < 4.4) return 50_000;
  if (zoom < 5.2) return 12_000;
  return 0;
}

/** Base pin footprint; low zoom uses a wider gap via `pinMinGapForZoom`. */
export const DESTINOS_PIN_MIN_GAP_PX = 72;

/** Wider collision at low zoom so flags never stack on the sphere or peek map. */
export function pinMinGapForZoom(zoom: number): number {
  if (zoom < 1.9) return 112;
  if (zoom < 2.5) return 96;
  if (zoom < 3.3) return 84;
  if (zoom < 4.2) return 76;
  return DESTINOS_PIN_MIN_GAP_PX;
}

/** Hard cap — even when area + gap would allow more, the map stays calm. */
export function maxPinsForZoom(zoom: number): number {
  if (zoom < 1.9) return 8;
  if (zoom < 2.5) return 12;
  if (zoom < 3.3) return 16;
  if (zoom < 4.2) return 22;
  if (zoom < 5.2) return 32;
  return 48;
}

export type DestinosPinBounds = {
  contains: (lngLat: [number, number]) => boolean;
};

/** Visible canvas rect in CSS pixels (sheet-covered bottom is excluded). */
export type DestinosPinViewport = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

/**
 * True when the capital faces the camera (front hemisphere). Stops markers on
 * the far side of the globe from projecting as ghosts onto the front.
 */
export function isFacingGlobeCamera(
  center: { lng: number; lat: number },
  lngLat: [number, number],
  /** Cosine of max angular distance from centre; ~0.12 ≈ just inside the limb. */
  minCosAngle = 0.12,
): boolean {
  const toRad = Math.PI / 180;
  const lat1 = center.lat * toRad;
  const lat2 = lngLat[1] * toRad;
  const dLng = (lngLat[0] - center.lng) * toRad;
  const cosAng = Math.sin(lat1) * Math.sin(lat2)
    + Math.cos(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return cosAng >= minCosAngle;
}

function inViewport(screen: { x: number; y: number }, vp: DestinosPinViewport, pad = 8): boolean {
  return (
    screen.x >= vp.left - pad
    && screen.x <= vp.right + pad
    && screen.y >= vp.top - pad
    && screen.y <= vp.bottom + pad
  );
}

/**
 * Which pin codes should show for this camera: in-bounds + on-screen + facing
 * the camera + large enough for the zoom, then greedily spaced. Active always wins.
 */
export function chooseVisibleDestinosPins(
  candidates: readonly DestinosPinCandidate[],
  opts: {
    bounds: DestinosPinBounds;
    zoom: number;
    activeCode: string;
    minGapPx?: number;
    maxPins?: number;
    /** Map centre — used to drop far-side globe ghosts. */
    center?: { lng: number; lat: number };
    /** CSS pixel rect of the visible map (above the sheet). */
    viewport?: DestinosPinViewport;
  },
): Set<string> {
  const active = opts.activeCode.toUpperCase();
  const minArea = minAreaForGlobeZoom(opts.zoom);
  const minGap = opts.minGapPx ?? pinMinGapForZoom(opts.zoom);
  const minGapSq = minGap * minGap;
  const maxPins = opts.maxPins ?? maxPinsForZoom(opts.zoom);

  const eligible = candidates.filter((pin) => {
    if (pin.code.toUpperCase() === active) return true;
    if (pin.area < minArea) return false;
    if (!opts.bounds.contains(pin.lngLat)) return false;
    if (opts.center && !isFacingGlobeCamera(opts.center, pin.lngLat)) return false;
    if (opts.viewport && !inViewport(pin.screen, opts.viewport)) return false;
    return true;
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
    if (chosen.size >= maxPins && pin.code.toUpperCase() !== active) break;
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
