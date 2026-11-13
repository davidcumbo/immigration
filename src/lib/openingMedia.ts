import { preload } from 'react-dom';
import { dataSaverOn } from './dataUsage';
import { mediaSrc } from './platform';
import { safeHref } from './safeUrl';

/** Only call with media from the viewer's already-filtered, renderable content. */
export function preloadOpeningImages(sources: readonly unknown[]): void {
  // Data saver waits for a tap. A preload would spend the data before that tap.
  if (dataSaverOn()) return;
  // Critical media has a fixed budget. Scrolling must never preload a whole feed.
  for (const source of new Set(sources.slice(0, 5))) {
    const href = safeHref(source, { allowRelative: true });
    if (href) preload(mediaSrc(href), { as: 'image', fetchPriority: 'high', referrerPolicy: 'no-referrer' });
  }
}

export function openingItems<T extends { type: string }>(items: readonly T[]): T[] {
  const opening: T[] = [];
  let posts = 0;
  // Include intervening cards in screen order, with a fixed startup budget.
  for (const item of items.slice(0, 5)) {
    opening.push(item);
    if (item.type === 'post') posts += 1;
    if (posts === 2) break;
  }
  return opening;
}

/** Centre first, then its immediate neighbours, including both ends of a looping strip. */
export function openingStoryIndexes(active: number, count: number): number[] {
  if (count < 1) return [];
  const centre = Math.max(0, Math.min(count - 1, active));
  return [...new Set([centre, (centre - 1 + count) % count, (centre + 1) % count])];
}
