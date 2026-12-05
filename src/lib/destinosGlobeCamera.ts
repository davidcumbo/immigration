/**
 * Destinos globe camera — centre the viewed country in the *visible* map
 * (above the country sheet), using padding and a zoom suited to country size.
 */

/** Zoom that frames a country by area (km²) when only the capital is known. */
export function zoomForCountryArea(areaKm2: number): number {
  if (areaKm2 >= 3_000_000) return 2.55;
  if (areaKm2 >= 1_000_000) return 3.05;
  if (areaKm2 >= 250_000) return 3.55;
  if (areaKm2 >= 50_000) return 4.15;
  if (areaKm2 >= 10_000) return 4.75;
  return 5.25;
}

/** Bottom padding so the sheet does not cover the framed country. */
export function sheetBottomPadPx(sheetCoverVh: number, mapHeightPx: number): number {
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
