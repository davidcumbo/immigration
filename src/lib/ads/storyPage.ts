/**
 * The story viewer's page. A sponsored slide is a slide in the same tray, so advance and
 * back are this and nothing else — the same step a turismo story uses.
 */

/** The slide a scroller is on. `height` is the viewport, which is also one slide. */
export function storyPageIndex(scrollTop: number, height: number): number | null {
  if (!(height > 0) || !Number.isFinite(scrollTop)) return null;
  const index = Math.round(scrollTop / height);
  if (!Number.isInteger(index) || index < 0) return null;
  return index;
}

/**
 * One step along the tray. `lastSlot` is the last legal index. Null at either end.
 * The end-of-tray wrap is the caller's, the same place it always was.
 */
export function nextStoryPage(from: number, dir: number, lastSlot: number): number | null {
  if (!Number.isInteger(from) || !Number.isInteger(dir) || !Number.isInteger(lastSlot)) return null;
  if (dir === 0 || from < 0 || lastSlot < 0) return null;
  const next = from + dir;
  if (next < 0 || next > lastSlot) return null;
  return next;
}
