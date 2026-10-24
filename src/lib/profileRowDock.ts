/**
 * The profile's row of circles docks on the toolbar's line as the page scrolls (the owner,
 * 2026-10-24: "os botões de círculos devem ficar, diminuindo e adaptando-se de tamanho
 * suavemente, entre os botões Back e de 3 pontinhos"). Over the last stretch before it arrives
 * the row shrinks with the scroll itself — tied to the finger, not played on a timer — until its
 * circles are the toolbar's own control size, and it stays there while the page goes on scrolling.
 *
 * Pure numbers; ContactProfileTabs measures the page and writes the result.
 */

/** How far below its docked place, in px, the row starts to shrink: it finishes as it docks. */
export const ROW_DOCK_SPAN = 56;

/** The space kept between the docked row and each of the toolbar's two controls, in px. */
export const ROW_DOCK_GAP = 10;

/**
 * How far along the approach the row is: 0 while it is at least `span` below its docked place,
 * 1 once docked (a negative distance: the page has scrolled on past it), eased in and out
 * (smoothstep) so the shrinking starts and ends without a jolt.
 */
export function rowDockProgress(distance: number, span = ROW_DOCK_SPAN): number {
  const linear = span > 0 ? Math.min(1, Math.max(0, 1 - distance / span)) : (distance <= 0 ? 1 : 0);
  return linear * linear * (3 - 2 * linear);
}

export interface RowDockMeasure {
  /** One circle of the row at rest, in px. */
  circle: number;
  /** The toolbar's control (Back, "…"), in px. */
  control: number;
  /** The row at rest, from its first circle's left edge to its last one's right edge, in px. */
  rowWidth: number;
  /** The toolbar's width inside its padding, in px. */
  toolbarWidth: number;
}

/**
 * The row's scale once docked: its circles the size of the toolbar's controls — or smaller, when
 * the row would not fit between Back and "…" with `ROW_DOCK_GAP` on each side. Never larger than
 * at rest.
 */
export function rowDockedScale({ circle, control, rowWidth, toolbarWidth }: RowDockMeasure): number {
  if (circle <= 0 || rowWidth <= 0) return 1;
  const room = Math.max(0, toolbarWidth - 2 * (control + ROW_DOCK_GAP));
  return Math.min(1, control / circle, room / rowWidth);
}

/** The row's scale at a point of the approach: at rest (1) at 0, docked at 1. */
export function rowScaleAt(progress: number, docked: number): number {
  return 1 - progress * (1 - docked);
}
