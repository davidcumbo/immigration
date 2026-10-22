/**
 * The call screen's arithmetic, apart from React and the SDK: where a draggable window settles,
 * what the call clock reads, how far the session has run. Each is a pure function of its inputs.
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

/** The corner a window dropped at left/top settles in: the nearest one, by its centre (WhatsApp's floating call). */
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

/** "4:07", "12:30", "1:02:03" — the time in the call, as a phone call shows it. Never negative. */
export function formatCallClock(elapsedMs: number): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

/** "23:00–23:30": the booked hours in the viewer's own zone and language; '' when the times cannot be read. */
export function formatHours(startsAtIso: string, endsAtIso: string, locale: string): string {
  const starts = Date.parse(startsAtIso);
  const ends = Date.parse(endsAtIso);
  if (!Number.isFinite(starts) || !Number.isFinite(ends)) return '';
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  } catch {
    // An unknown locale: the clock still reads.
    format = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  return `${format.format(starts)}–${format.format(ends)}`;
}

/**
 * How much of the booked session has run, 0 to 1 — the story's progress bar, read as the
 * session's own clock. Null when the times cannot be read (the bar is then not drawn).
 */
export function sessionProgress(startsAtIso: string, endsAtIso: string, now: number): number | null {
  const starts = Date.parse(startsAtIso);
  const ends = Date.parse(endsAtIso);
  if (!Number.isFinite(starts) || !Number.isFinite(ends) || ends <= starts) return null;
  return Math.min(1, Math.max(0, (now - starts) / (ends - starts)));
}
