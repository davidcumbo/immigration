/**
 * The call screen's arithmetic, apart from React and the SDK: where a draggable window settles,
 * the booked hours on the viewer's clock. Each is a pure function of its inputs; the session's own
 * clock (phases, progress) is lib/nextSession.ts.
 */

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/** The area a floating window may occupy, in the coordinates it is positioned in. */
export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Size {
  width: number;
  height: number;
}

/**
 * Where a window of `size` sits at `corner` of `bounds`, as left/top. A bounds narrower or
 * shorter than the window pins it to the left/top edge rather than pushing it out of view.
 */
export function cornerPosition(corner: Corner, size: Size, bounds: Bounds): { left: number; top: number } {
  const maxLeft = Math.max(bounds.left, bounds.right - size.width);
  const maxTop = Math.max(bounds.top, bounds.bottom - size.height);
  return {
    left: corner.endsWith('left') ? bounds.left : maxLeft,
    top: corner.startsWith('top') ? bounds.top : maxTop,
  };
}

/** The corner a window dropped at left/top settles in: the nearest one, by its centre (the floating call window). */
export function nearestCorner(position: { left: number; top: number }, size: Size, bounds: Bounds): Corner {
  const centreX = position.left + size.width / 2;
  const centreY = position.top + size.height / 2;
  const vertical = centreY < (bounds.top + bounds.bottom) / 2 ? 'top' : 'bottom';
  const horizontal = centreX < (bounds.left + bounds.right) / 2 ? 'left' : 'right';
  return `${vertical}-${horizontal}`;
}

/** A pointer that moved less than this between press and release was a tap, not a drag. */
export const TAP_SLOP_PX = 6;

export function isTap(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) < TAP_SLOP_PX;
}

/** "23:00": an instant on the viewer's own clock, in their language; '' when it cannot be read. */
export function formatClock(atIso: string, locale: string): string {
  const at = Date.parse(atIso);
  if (!Number.isFinite(at)) return '';
  try {
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(at);
  } catch {
    // An unknown locale: the clock still reads.
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(at);
  }
}

/** "23:00–23:30": the booked hours in the viewer's own zone and language; '' when the times cannot be read. */
export function formatHours(startsAtIso: string, endsAtIso: string, locale: string): string {
  const starts = formatClock(startsAtIso, locale);
  const ends = formatClock(endsAtIso, locale);
  return starts && ends ? `${starts}–${ends}` : '';
}
