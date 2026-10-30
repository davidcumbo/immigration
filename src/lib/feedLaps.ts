/**
 * The Home feed never ends (the owner, 2026-10-30: "o feed deve ser infinito").
 *
 * While the server has more pages the feed loads them. When it has none — the platform's content
 * ran out, or the feed reached its page ceiling (queryPolicy.ts) — it goes on with another LAP of
 * the same cards instead of a dead end, as many laps as keep the list within MAX_LOOPED_ITEMS. A lap
 * costs nothing but a placeholder per card: ViewportFeedItem unmounts every card that is far from
 * the screen, so the DOM stays as small however long the reader scrolls.
 *
 * Pure: the shell is Feed.tsx.
 */

/** The most cards (placeholders included) the list holds across all its laps. */
export const MAX_LOOPED_ITEMS = 400;

export interface LappedItem<T> {
  item: T;
  /** 0 for the feed itself; 1, 2, … for the laps repeating it. */
  lap: number;
}

/** How many EXTRA laps fit after the feed itself. */
export function maxExtraLaps(itemCount: number): number {
  if (itemCount <= 0) return 0;
  return Math.max(0, Math.floor(MAX_LOOPED_ITEMS / itemCount) - 1);
}

/** The feed followed by `laps` more copies of it, each card tagged with its lap. */
export function withLaps<T>(items: readonly T[], laps: number): Array<LappedItem<T>> {
  const wanted = Math.min(Math.max(0, Math.floor(laps)), maxExtraLaps(items.length));
  const out: Array<LappedItem<T>> = [];
  for (let lap = 0; lap <= wanted; lap += 1) {
    for (const item of items) out.push({ item, lap });
  }
  return out;
}

/** The key of a card in a lap: unchanged in the feed itself, so nothing already drawn remounts. */
export function lapKey(id: string, lap: number): string {
  return lap === 0 ? id : `${id}~lap${lap}`;
}
