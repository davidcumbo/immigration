/**
 * Destinos country sheet snap positions over the globe.
 * full → peek (first pull) → mini (second pull down) → close.
 */

export type DestinosSheetSnap = 'full' | 'peek' | 'mini';

export const SHEET_FULL_VH = 100;
export const SHEET_PEEK_VH = 58;
/** Short strip: handle + top of capa + create-trip (second pull down). */
export const SHEET_MINI_VH = 16;
export const SHEET_PEEK_OFFSET_VH = SHEET_FULL_VH - SHEET_PEEK_VH;
export const SHEET_MINI_OFFSET_VH = SHEET_FULL_VH - SHEET_MINI_VH;
export const SHEET_CLOSE_DRAG_PX = 100;

export function sheetOffsetPx(snap: DestinosSheetSnap, viewportHeight: number): number {
  if (snap === 'full') return 0;
  if (snap === 'peek') return (viewportHeight * SHEET_PEEK_OFFSET_VH) / 100;
  return (viewportHeight * SHEET_MINI_OFFSET_VH) / 100;
}

/**
 * Settle the sheet after a drag from absolute card top offset `finalY`.
 * Returns the next snap, or `'close'` when the member pulled past mini.
 */
export function settleDestinosSheet(
  finalY: number,
  viewportHeight: number,
): DestinosSheetSnap | 'close' {
  const peekY = sheetOffsetPx('peek', viewportHeight);
  const miniY = sheetOffsetPx('mini', viewportHeight);
  const closeY = miniY + SHEET_CLOSE_DRAG_PX;
  const peekMiniMid = (peekY + miniY) / 2;
  const fullPeekMid = peekY * 0.45;

  if (finalY >= closeY) return 'close';
  if (finalY >= peekMiniMid) return 'mini';
  if (finalY >= fullPeekMid) return 'peek';
  return 'full';
}
