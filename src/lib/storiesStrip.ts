/**
 * What the Home stories strip may draw, and in which order (components/StoriesCoverflow.tsx).
 *
 * The stories come from a shared list no block filter has touched (get_paginated_turismo_posts,
 * the reels cache) or from the Home aggregator's page (filtered on the server, as of the moment it
 * was assembled). A story by an author who blocked the viewer, or whom the viewer blocked, is never
 * drawn — and a story whose author's block status is not known is not drawn either, unless the
 * ranker vouched for it in a fresh answer (rec_surface_stories and the aggregator's story_order
 * leave blocked and muted accounts out on the server). Pure, so every rule is tested without React.
 *
 * After an unblock (by either side) the author returns within a bounded time, not at once: what
 * this session blocked lapses with unblockUser, in every tab (lib/recommendations/blocking.ts), but
 * a block answer a seed or a check gave keeps naming the author (lib/homeStrips.ts knownStoryBlocks)
 * for LAST_CLEARANCE_MAX_AGE_MS — five minutes. The author's story returns with the next first page
 * after that window. Accepted bound: hiding a little longer is the safe side.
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
  /**
   * Accounts a block answer about ANOTHER author set names, given recently or after `answer`
   * (lib/homeStrips.ts knownStoryBlocks): hidden whatever `answer`, a ranking or `cleared` says.
   */
  knownBlocked: ReadonlySet<string>;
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

/**
 * What may be shown right now, of ANY story — held by the strip or not: never one by an account
 * `blocked` names; otherwise one whose author a standing answer cleared (`authors`), or that a
 * fresh ranking vouched for (`stories`). A story no longer held is covered by neither unless one of
 * them names it, so its status is unknown and it is refused (`mayShow`).
 */
export interface StoryAllowance {
  /** The standing answer's blocked authors, with the other answers' known blocks and this session's. */
  blocked: ReadonlySet<string>;
  /**
   * Authors of held stories a standing answer cleared — or, while it is re-asked, the last one did.
   * None while a ranking applies to a standing answer: then a story is allowed by id (`stories`).
   */
  authors: ReadonlySet<string>;
  /** Stories a fresh ranking vouched for — and, while a ranking applies to a standing answer, those the strip draws. */
  stories: ReadonlySet<string>;
}

export interface StoriesStripDraw<T extends StripStory> {
  /** What the strip draws, in order. */
  shown: T[];
  /** What the story viewer may still show of the list it froze when it opened (StoryLightbox). */
  allowance: StoryAllowance;
}

const NOBODY: ReadonlySet<string> = new Set();

export function mayShow(allowance: StoryAllowance, story: StripStory): boolean {
  return !allowance.blocked.has(story.user_id)
    && (allowance.authors.has(story.user_id) || allowance.stories.has(story.id));
}

const byRank = (rank: ReadonlyMap<string, number>) => (a: StripStory, b: StripStory) =>
  (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER);

export function storiesStripDraw<T extends StripStory>(input: StoriesStripInput<T>): StoriesStripDraw<T> {
  const { stories, answer, sessionBlocks, knownBlocked, ranking, rankingFresh, cleared } = input;
  const rank = new Map(ranking.map((id, index) => [id, index]));
  const vouched: ReadonlySet<string> = rankingFresh ? new Set(ranking) : NOBODY;
  // Known from other answers, or blocked in this session: hidden in both branches below.
  const alwaysBlocked = withSessionBlocks(knownBlocked, sessionBlocks);

  if (answer === undefined) {
    // FAIL CLOSED. Shown are only the stories a fresh ranking vouched for, and — while their
    // re-check is on its way — those whose author the last answer cleared. Ranked first, in the
    // ranker's order. Nothing else from the held list, and never an author a block answer named.
    const allowance: StoryAllowance = { blocked: alwaysBlocked, authors: cleared, stories: vouched };
    return {
      shown: stories.filter((story) => mayShow(allowance, story)).sort(byRank(rankingFresh ? rank : new Map())),
      allowance,
    };
  }

  const blocked = withSessionBlocks(answer, alwaysBlocked);
  const notBlocked = blocked.size > 0 ? stories.filter((story) => !blocked.has(story.user_id)) : [...stories];
  // Without a ranking that applies, the answer covers every author it did not name.
  const byAnswer: StoriesStripDraw<T> = {
    shown: notBlocked,
    allowance: { blocked, authors: new Set(notBlocked.map((story) => story.user_id)), stories: vouched },
  };
  if (rank.size === 0) return byAnswer;

  // Anything the ranker excluded is REMOVED, not just demoted. On this surface the exclusions are
  // blocks and mutes, and a blocked account's story must not appear at the end of the strip — it
  // must not appear.
  const eligible = notBlocked.filter((story) => rank.has(story.id));
  // If the ranker returned nothing recognisable (a shape change, a stale snapshot), fall back
  // rather than emptying the strip — still block-filtered, via `notBlocked`.
  if (eligible.length === 0) return byAnswer;
  // The ranking applies, so the viewer is allowed exactly what the strip draws (and whatever a fresh
  // ranking vouched for): never by author, which would keep a story the ranking left out — a block
  // made since the answer, by the author — open in a viewer that froze it before.
  return {
    shown: eligible.sort(byRank(rank)),
    allowance: { blocked, authors: NOBODY, stories: new Set([...eligible.map((story) => story.id), ...vouched]) },
  };
}

/**
 * What the story viewer (components/StoryLightbox.tsx) may still show of the list it froze when a
 * story was opened — frozen so that nothing landing in the background changes the reader's session
 * under them, except a block: never a story by an account the reader has blocked or muted (from the
 * viewer's own menu or anywhere else: lib/recommendations/blocking.ts sessionBlocks), nor one the
 * caller's `allowance` does not cover now (above) — the same rule the strip draws by, so a story
 * that left the strip because a fresh answer left it out leaves the viewer too. The same array when
 * nothing is left out, so the slides built from it are not rebuilt.
 */
export function lightboxStoriesAllowed<T extends StripStory>(
  frozen: T[],
  sessionBlocks: ReadonlySet<string>,
  allowance: StoryAllowance | undefined,
): T[] {
  const allowed = frozen.filter((story) => !sessionBlocks.has(story.user_id) && (!allowance || mayShow(allowance, story)));
  return allowed.length === frozen.length ? frozen : allowed;
}
