/**
 * What the Home stories strip may draw, and in which order (components/StoriesCoverflow.tsx).
 *
 * The stories come from a shared list no block filter has touched (get_paginated_turismo_posts,
 * the reels cache) or from the Home aggregator's page (filtered on the server, as of the moment it
 * was assembled). A story by an author who blocked the viewer, or whom the viewer blocked, is never
 * drawn — and a story whose author's block status is not known is not drawn either, unless the
 * ranker vouched for it in a fresh answer (rec_surface_stories and the aggregator's story_order
 * leave blocked and muted accounts out on the server), or the last standing answer cleared exactly
 * that story while its re-check is on its way. Pure, so every rule is tested without React.
 *
 * After an unblock (by either side) the author returns within a bounded time, not at once: what
 * this session blocked lapses with unblockUser, in every tab, but whoever a block answer named keeps
 * counting for LAST_CLEARANCE_MAX_AGE_MS — five minutes — and against every answer given before it
 * (lib/recommendations/blocking.ts knownBlocks, `knownBlocked` below). The author's story returns
 * with the next first page after that window. Accepted bound: hiding a little longer is the safe side.
 */

import { withSessionBlocks } from './recommendations/blocking';

export interface StripStory {
  id: string;
  user_id: string;
}

/**
 * What the last standing answer let the strip draw, kept for while the next author set is checked:
 * by author when no ranking applied to that answer, by story when one did — so a story that ranking
 * left out is never brought back by its author's clearance.
 */
export interface StoryClearance {
  authors: ReadonlySet<string>;
  stories: ReadonlySet<string>;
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
   * Whoever the record of known blocks still counts against `answer` (lib/recommendations/blocking.ts
   * knownBlockedAt): hidden whatever `answer`, a ranking or `cleared` says.
   */
  knownBlocked: ReadonlySet<string>;
  /** The ranker's order, story ids. */
  ranking: readonly string[];
  /** The ranking is a fresh answer (not stale, not invalidated): only then does it vouch for a story. */
  rankingFresh: boolean;
  /**
   * The last standing answer's clearance (`StoriesStripDraw.clearance`) — passed only while a re-check
   * is in flight, and only for an answer recent enough to rely on (the component decides both).
   */
  cleared: StoryClearance | undefined;
  /**
   * The signed-in member. Their own stories always stay on the strip (with the ads), even after
   * they have opened them and even when a ranking or a late seed left them out.
   */
  viewerId?: string | null;
}

/**
 * What may be shown right now, of ANY story — held by the strip or not: never one by an account
 * `blocked` names; otherwise one whose author is allowed (`authors`), or that is allowed by id
 * (`stories`). A story no longer held is covered by neither unless one of them names it, so its
 * status is unknown and it is refused (`mayShow`).
 */
export interface StoryAllowance {
  /** The standing answer's blocked authors, with the known blocks and this session's. */
  blocked: ReadonlySet<string>;
  /** Authors allowed whole: cleared by a standing answer no ranking applied to, or by that clearance while it is re-asked. */
  authors: ReadonlySet<string>;
  /** Stories allowed by id: what a ranking that applied let the strip draw, and what a fresh ranking vouched for. */
  stories: ReadonlySet<string>;
}

export interface StoriesStripDraw<T extends StripStory> {
  /** What the strip draws, in order. */
  shown: T[];
  /** What the story viewer may still show of the list it froze when it opened (StoryLightbox). */
  allowance: StoryAllowance;
  /** With a standing answer: what it let the strip draw, for while the next author set is checked. */
  clearance: StoryClearance | undefined;
}

const NOBODY: ReadonlySet<string> = new Set();

export function mayShow(allowance: StoryAllowance, story: StripStory): boolean {
  return !allowance.blocked.has(story.user_id)
    && (allowance.authors.has(story.user_id) || allowance.stories.has(story.id));
}

const byRank = (rank: ReadonlyMap<string, number>) => (a: StripStory, b: StripStory) =>
  (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER);

const union = (a: ReadonlySet<string>, b: ReadonlySet<string>): ReadonlySet<string> =>
  (b.size === 0 ? a : a.size === 0 ? b : new Set([...a, ...b]));

/** The member's own stories first (held order), then the rest without duplicating. */
function withOwnStoriesFirst<T extends StripStory>(
  shown: readonly T[],
  held: readonly T[],
  viewerId: string | null | undefined,
): T[] {
  if (!viewerId) return [...shown];
  const own = held.filter((story) => story.user_id === viewerId);
  if (own.length === 0) return [...shown];
  const ownIds = new Set(own.map((story) => story.id));
  return [...own, ...shown.filter((story) => !ownIds.has(story.id))];
}

export function storiesStripDraw<T extends StripStory>(input: StoriesStripInput<T>): StoriesStripDraw<T> {
  const { stories, answer, sessionBlocks, knownBlocked, ranking, rankingFresh, cleared, viewerId } = input;
  const rank = new Map(ranking.map((id, index) => [id, index]));
  const vouched: ReadonlySet<string> = rankingFresh ? new Set(ranking) : NOBODY;
  const blocked = withSessionBlocks(answer === undefined ? knownBlocked : union(answer, knownBlocked), sessionBlocks);
  const ownIds: ReadonlySet<string> = viewerId
    ? new Set(stories.filter((story) => story.user_id === viewerId).map((story) => story.id))
    : NOBODY;

  if (answer === undefined) {
    // FAIL CLOSED. Shown are only the stories a fresh ranking vouched for, and — while their
    // re-check is on its way — what the last standing answer let the strip draw: by author, or by
    // story when a ranking applied to it. Never an account `blocked` names. The viewer's own
    // stories stay regardless (they sit with the ads after viewing, as before).
    const byClearance: StoryAllowance = {
      blocked,
      authors: cleared?.authors ?? NOBODY,
      stories: union(union(cleared?.stories ?? NOBODY, vouched), ownIds),
    };
    if (rank.size === 0) {
      const shown = withOwnStoriesFirst(
        stories.filter((story) => mayShow(byClearance, story) || ownIds.has(story.id)),
        stories,
        viewerId,
      );
      return { shown, allowance: byClearance, clearance: undefined };
    }
    // A ranking applies here as it does to a standing answer: what it leaves out is not drawn, nor
    // allowed — even a story whose author the clearance named (that clearance came from an answer no
    // ranking applied to; a ranking that has arrived since and leaves the story out knows better).
    // Own stories are the exception: they stay on the strip after the member has opened them.
    const shown = withOwnStoriesFirst(
      stories.filter((story) => (rank.has(story.id) || ownIds.has(story.id)) && (mayShow(byClearance, story) || ownIds.has(story.id))).sort(byRank(rank)),
      stories,
      viewerId,
    );
    return {
      shown,
      allowance: { blocked, authors: NOBODY, stories: union(union(new Set(shown.map((story) => story.id)), vouched), ownIds) },
      clearance: undefined,
    };
  }

  const notBlocked = blocked.size > 0 ? stories.filter((story) => !blocked.has(story.user_id)) : [...stories];
  const ranked = notBlocked.filter((story) => rank.has(story.id) || ownIds.has(story.id));
  // A ranking applies whenever it ranks anything, fresh or not: one that matches none of the held
  // stories left every one of them out (on this surface its exclusions are blocks and mutes), so
  // none is drawn, nor allowed by author — exactly as one that matches some leaves the rest out.
  //
  // The limit, accepted: with no ranking at all (engine off, viewer opted out, a failed request, an
  // answer with no ids) the answer covers every author it did not name, so a block or a mute only
  // the ranker knows of since that answer is not honoured until an answer names it.
  if (rank.size === 0) {
    const authors = new Set(notBlocked.map((story) => story.user_id));
    const shown = withOwnStoriesFirst(notBlocked, stories, viewerId);
    return {
      shown,
      allowance: { blocked, authors, stories: union(vouched, ownIds) },
      clearance: { authors, stories: NOBODY },
    };
  }

  // Anything the ranker excluded is REMOVED, not just demoted: a blocked account's story must not
  // appear at the end of the strip — it must not appear. The viewer's own stories stay. The viewer
  // is allowed exactly what the strip draws (and whatever a fresh ranking vouched for), never by
  // author for others — which would keep a story the ranking left out open after a block.
  const shown = withOwnStoriesFirst(ranked.sort(byRank(rank)), stories, viewerId);
  const drawnIds: ReadonlySet<string> = new Set(shown.map((story) => story.id));
  return {
    shown,
    allowance: { blocked, authors: NOBODY, stories: union(union(drawnIds, vouched), ownIds) },
    clearance: { authors: NOBODY, stories: drawnIds },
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
