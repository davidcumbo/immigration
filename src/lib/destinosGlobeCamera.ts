/**
 * Destinos globe camera — centre the viewed country in the *visible* map
 * (above the country sheet), using padding and a zoom suited to country size.
 * Second pull-down (mini sheet) uses the sphere overview zoom.
 */

import { SHEET_MINI_VH } from './destinosGlobeSheet';

/** Zoom that shows Earth as a sphere (vertical-perspective) — second pull / mini. */
export const GLOBE_OVERVIEW_ZOOM = 1.55;

/** Desktop last pull: cover gone — treat as overview with no bottom sheet pad. */
export const SHEET_FREE_OVERVIEW_VH = -1;

/** Professional ease-out for camera moves (settles soft, never snappy). */
export function destinosCameraEasing(t: number): number {
  return 1 - (1 - t) ** 4;
}

/** Prefer longer camera durations unless the member asks for reduced motion. */
export function destinosCameraDuration(preferredMs: number): number {
  if (typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return Math.min(220, preferredMs);
  }
  return preferredMs;
}

/** Zoom that frames a country by area (km²) when only the capital is known. */
export function zoomForCountryArea(areaKm2: number): number {
  if (areaKm2 >= 3_000_000) return 2.55;
  if (areaKm2 >= 1_000_000) return 3.05;
  if (areaKm2 >= 250_000) return 3.55;
  if (areaKm2 >= 50_000) return 4.15;
  if (areaKm2 >= 10_000) return 4.75;
  return 5.25;
}

/** Mini / free-overview sheet → space globe (sphere centred, no country frame). */
export function isGlobeOverviewSheet(sheetCoverVh: number): boolean {
  if (sheetCoverVh <= SHEET_FREE_OVERVIEW_VH) return true;
  return sheetCoverVh > 0 && sheetCoverVh <= SHEET_MINI_VH + 0.5;
}

/** Bottom padding so the sheet does not cover the framed country. */
export function sheetBottomPadPx(sheetCoverVh: number, mapHeightPx: number): number {
  if (sheetCoverVh <= 0) return 0;
  const vh = Math.max(0, Math.min(100, sheetCoverVh));
  return Math.round((mapHeightPx * vh) / 100);
}

export type DestinosCameraPadding = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

export function visibleMapPadding(
  sheetCoverVh: number,
  mapHeightPx: number,
  edgePadPx = 28,
): DestinosCameraPadding {
  return {
    top: edgePadPx,
    left: edgePadPx,
    right: edgePadPx,
    bottom: sheetBottomPadPx(sheetCoverVh, mapHeightPx) + edgePadPx,
  };
}
