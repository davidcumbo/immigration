/**
 * What the Home stories strip may draw, and in which order (components/StoriesCoverflow.tsx).
 *
 * The stories come from a shared list no block filter has touched (get_paginated_turismo_posts,
 * the reels cache) or from the Home aggregator's page (filtered on the server, as of the moment it
 * was assembled). A story by an author who blocked the viewer, or whom the viewer blocked, is never
 * drawn — and a story whose author's block status is not known is not drawn either, unless the
 * ranker vouched for it in a fresh answer (rec_surface_stories and the aggregator's story_order
 * leave blocked and muted accounts out on the server). Pure, so every rule is tested without React.
 */

import { withSessionBlocks } from './recommendations/blocking';

export interface StripStory {
  id: string;
  user_id: string;
}

export interface StoriesStripInput<T extends StripStory> {
  /** The stories held that have not expired, newest first. */
  stories: readonly T[];
  /**
   * The block answer that stands for the authors held — or undefined when there is none: never
   * answered, or the last check FAILED (the data kept after a failed refetch says nothing about now).
   */
  answer: ReadonlySet<string> | undefined;
  /** Accounts the viewer blocked or muted in this session (lib/recommendations/blocking.ts). */
  sessionBlocks: ReadonlySet<string>;
  /** The ranker's order, story ids. */
  ranking: readonly string[];
  /** The ranking is a fresh answer (not stale, not invalidated): only then does it vouch for a story. */
  rankingFresh: boolean;
  /**
   * Authors the last answer that stood cleared — passed only while a re-check is in flight, and
   * only for an answer recent enough to rely on (the component decides both).
   */
  cleared: ReadonlySet<string>;
}

export interface StoriesStripDraw<T extends StripStory> {
  /** What the strip draws, in order. */
  shown: T[];
  /**
   * Held stories the block rule refuses right now — their author is blocked, or nothing vouches
   * for them. The lightbox leaves these out of the list it froze when it opened (StoryLightbox).
   */
  refused: ReadonlySet<string>;
}

const byRank = (rank: ReadonlyMap<string, number>) => (a: StripStory, b: StripStory) =>
  (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER);

export function storiesStripDraw<T extends StripStory>(input: StoriesStripInput<T>): StoriesStripDraw<T> {
  const { stories, answer, sessionBlocks, ranking, rankingFresh, cleared } = input;
  const rank = new Map(ranking.map((id, index) => [id, index]));

  if (answer === undefined) {
    // FAIL CLOSED. Shown are only the stories a fresh ranking vouched for, and — while their
    // re-check is on its way — those whose author the last answer cleared. Ranked first, in the
    // ranker's order. Nothing else from the held list.
    const vouched = rankingFresh ? rank : new Map<string, number>();
    const safe = (story: T) =>
      !sessionBlocks.has(story.user_id) && (vouched.has(story.id) || cleared.has(story.user_id));
    return {
      shown: stories.filter(safe).sort(byRank(vouched)),
      refused: new Set(stories.filter((story) => !safe(story)).map((story) => story.id)),
    };
  }

  const blocked = withSessionBlocks(answer, sessionBlocks);
  const notBlocked = blocked.size > 0 ? stories.filter((story) => !blocked.has(story.user_id)) : [...stories];
  const refused = new Set(stories.filter((story) => blocked.has(story.user_id)).map((story) => story.id));
  if (rank.size === 0) return { shown: notBlocked, refused };

  // Anything the ranker excluded is REMOVED, not just demoted. On this surface the exclusions are
  // blocks and mutes, and a blocked account's story must not appear at the end of the strip — it
  // must not appear.
  const eligible = notBlocked.filter((story) => rank.has(story.id));
  // If the ranker returned nothing recognisable (a shape change, a stale snapshot), fall back
  // rather than emptying the strip — still block-filtered, via `notBlocked`.
  if (eligible.length === 0) return { shown: notBlocked, refused };
  return { shown: eligible.sort(byRank(rank)), refused };
}

/**
 * What the story viewer (components/StoryLightbox.tsx) may still show of the list it froze when a
 * story was opened — frozen so that nothing landing in the background changes the reader's session
 * under them, except a block: never a story by an account the reader has blocked or muted (from the
 * viewer's own menu or anywhere else: lib/recommendations/blocking.ts sessionBlocks), nor one the
 * caller's block rule refuses since (`refused` above). The same array when nothing is left out, so
 * the slides built from it are not rebuilt.
 */
export function lightboxStoriesAllowed<T extends StripStory>(
  frozen: T[],
  sessionBlocks: ReadonlySet<string>,
  refusedIds: ReadonlySet<string> | undefined,
): T[] {
  const allowed = frozen.filter((story) => !sessionBlocks.has(story.user_id) && !refusedIds?.has(story.id));
  return allowed.length === frozen.length ? frozen : allowed;
}
