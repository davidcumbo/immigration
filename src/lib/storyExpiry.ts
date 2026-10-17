/**
 * Expiry rules for Turismo stories.
 *
 * Stories are ephemeral — `turismo_posts.expires_at` is what makes them so —
 * but nothing in the read path enforced it. Two independent gaps, both fixed
 * by filtering here:
 *
 *   1. `get_paginated_turismo_posts` (the SECURITY DEFINER RPC behind every
 *      story surface: the coverflow strip, the /turismo grid, and the feed's
 *      experiences card) has NO expiry predicate. Verified against the live
 *      function definition, not assumed. It returns expired rows to everyone,
 *      on a fresh request — this was never only a caching problem.
 *   2. Those same story queries are held across visits (`turismo-posts` on the
 *      persistence allowlist, `turismo-stories-strip` in memory), so a restored
 *      snapshot could keep painting a story that expired while the tab was
 *      closed, indefinitely, until something else invalidated it.
 *
 * Filtering client-side at render/select is the smallest correct fix: it
 * closes both gaps in one place, needs no migration, and matches how the rest
 * of this codebase already handles expiry (geoPinsClient, shortsAds,
 * ChatGroupPage and ProfilePage all apply an `expires_at` predicate).
 *
 * Adding the predicate to the RPC as well would additionally stop expired rows
 * being transferred at all — worth doing, but it is a production database
 * change and is recorded as a follow-up rather than bundled into a
 * client-caching phase.
 *
 * NULL `expires_at` means "never expires" and is kept. That matches the column
 * being nullable, and the convention used by geoPinsClient's own filter
 * (`expires_at.is.null,expires_at.gt.<now>`).
 */

/** The one field this module needs; callers pass their own richer row types. */
export interface StoryExpiryFields {
  expires_at?: string | null;
}

/**
 * Whether a story should still be shown.
 *
 * An unparseable timestamp is treated as NOT expired. A story is user content;
 * hiding it because its own metadata is malformed would be a worse failure
 * than showing it slightly too long, and this mirrors the null case.
 */
export function isStoryActive(story: StoryExpiryFields, now: number = Date.now()): boolean {
  const { expires_at: expiresAt } = story;
  if (expiresAt === null || expiresAt === undefined) return true;

  const expiresAtMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiresAtMs)) return true;

  return expiresAtMs > now;
}

/**
 * Drops expired stories from a list.
 *
 * Returns the SAME array reference when nothing is expired — the overwhelmingly
 * common case — so this can sit inside a `useMemo` without producing a new
 * identity on every evaluation and re-rendering every story surface.
 *
 * Takes and returns `T[]` rather than `readonly T[]`: several callers hand the
 * result straight to props typed as mutable arrays, and widening those to
 * readonly purely to satisfy this helper would be the tail wagging the dog.
 */
export function filterActiveStories<T extends StoryExpiryFields>(
  stories: T[],
  now: number = Date.now(),
): T[] {
  const active = stories.filter((story) => isStoryActive(story, now));
  return active.length === stories.length ? stories : active;
}
