import type { FeedInteractionState } from './feedInteractionMutations';
import type { JourneyStateSets } from './journeyViewerState';

/**
 * The viewer's personal layer over the Home Feed.
 *
 * A feed page is identical for every viewer and comes from the Worker's edge cache (and from
 * this device's persisted snapshot). What makes it THIS viewer's feed is small: which of its
 * posts they liked / reposted / saved, which authors they blocked, and how the recommendation
 * engine ranks the posts and the story authors. `feed_viewer_overlay()` answers all of it in
 * one read per page (lib/feedOverlayClient.ts); this module holds the answers.
 *
 * The overlay lives in a viewer-scoped query-cache entry under `feed-interactions`, which is on
 * PRIVATE_QUERY_ROOTS: it is never persisted. A ranking is a statement about one person and
 * must not be written to this device's disk — which is also why the feed pages themselves
 * carry no personal state and are filtered and ranked only when they are drawn.
 *
 * Pure, so every rule here is tested without React or a network.
 */

/** One generation's ranking, captured when its first page was fetched. */
export interface FeedRanking {
  /** Ranked post ids for the home feed, or null when unranked (engine off, opted out, failed). */
  order: string[] | null;
  /** Ranked story ids, or null. */
  storyOrder: string[] | null;
}

export interface FeedOverlay extends FeedInteractionState {
  /** Accounts blocked either way among the authors on the loaded pages. */
  blocked: Set<string>;
  /** Everything already asked about, so a later page asks only for what is new. */
  coveredPostIds: Set<string>;
  coveredAuthorIds: Set<string>;
  /** Rankings by feed generation (the first page's fetch stamp). The last few only. */
  rankings: Record<string, FeedRanking>;
  /**
   * The viewer's state on the journey cards loaded so far (lib/journeyViewerState.ts): carried by
   * the aggregator's overlay, or one journey_viewer_state request per page. Absent until a page
   * with journeys has been answered for.
   */
  journeys?: JourneyStateSets;
}

/** What one `feed_viewer_overlay()` call (or its fallback) answers. */
export interface FeedOverlayAnswer {
  stamped: string[];
  reposted: string[];
  saved: string[];
  blocked: string[];
  order: string[] | null;
  storyOrder: string[] | null;
}

export const EMPTY_FEED_OVERLAY_ANSWER: FeedOverlayAnswer = Object.freeze({
  stamped: [],
  reposted: [],
  saved: [],
  blocked: [],
  order: null,
  storyOrder: null,
}) as FeedOverlayAnswer;

/** How many generations' rankings are kept. A generation is one feed open or refresh. */
const RANKINGS_KEPT = 3;

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : [];
}

/** Reads the RPC's JSON. A malformed payload is an error: it must not silently clear the viewer's likes. */
export function parseFeedOverlay(data: unknown): FeedOverlayAnswer {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('feed_viewer_overlay returned an unexpected payload');
  }
  const row = data as Record<string, unknown>;
  return {
    stamped: stringList(row.stamped),
    reposted: stringList(row.reposted),
    saved: stringList(row.saved),
    blocked: stringList(row.blocked),
    order: Array.isArray(row.order) ? stringList(row.order) : null,
    storyOrder: Array.isArray(row.story_order) ? stringList(row.story_order) : null,
  };
}

/** The ids on a page that no earlier answer has covered. */
export function uncoveredFeedIds(
  previous: FeedOverlay | undefined,
  postIds: readonly string[],
  authorIds: readonly string[],
): { postIds: string[]; authorIds: string[] } {
  return {
    postIds: previous ? postIds.filter((id) => !previous.coveredPostIds.has(id)) : [...postIds],
    authorIds: previous ? authorIds.filter((id) => !previous.coveredAuthorIds.has(id)) : [...authorIds],
  };
}

export interface OverlayAsk {
  postIds: readonly string[];
  authorIds: readonly string[];
  /** The generation (first-page fetch stamp) the asking page belongs to. */
  generation: number;
  /**
   * True when the answer is the whole truth about the ids asked — a first page asks again
   * about everything on it, so a like undone on another device goes out here too. False when
   * only new ids were asked, in which case what is already known is kept as it is.
   */
  authoritative: boolean;
}

/**
 * One state set (liked, reposted, saved, blocked) after an answer about `askedIds`. An
 * authoritative answer is the whole truth about the ids asked, so an id it leaves out is
 * cleared (a like undone on another device); otherwise what is already known is kept.
 */
export function mergeAnsweredIds(
  base: ReadonlySet<string> | undefined,
  askedIds: readonly string[],
  answered: readonly string[],
  authoritative: boolean,
): Set<string> {
  const next = new Set(base);
  if (authoritative) askedIds.forEach((id) => next.delete(id));
  answered.forEach((id) => next.add(id));
  return next;
}

/** Folds one answer into the overlay so far. */
export function mergeFeedOverlay(previous: FeedOverlay | undefined, answer: FeedOverlayAnswer, ask: OverlayAsk): FeedOverlay {
  const rankings = { ...(previous?.rankings ?? {}) };
  if (answer.order !== null || answer.storyOrder !== null) {
    rankings[String(ask.generation)] = { order: answer.order, storyOrder: answer.storyOrder };
    const generations = Object.keys(rankings).sort((a, b) => Number(b) - Number(a));
    generations.slice(RANKINGS_KEPT).forEach((generation) => { delete rankings[generation]; });
  }
  const covered = (base: ReadonlySet<string> | undefined, ids: readonly string[]) => {
    const next = new Set(base);
    ids.forEach((id) => next.add(id));
    return next;
  };
  return {
    stamped: mergeAnsweredIds(previous?.stamped, ask.postIds, answer.stamped, ask.authoritative),
    reposted: mergeAnsweredIds(previous?.reposted, ask.postIds, answer.reposted, ask.authoritative),
    saved: mergeAnsweredIds(previous?.saved, ask.postIds, answer.saved, ask.authoritative),
    blocked: mergeAnsweredIds(previous?.blocked, ask.authorIds, answer.blocked, ask.authoritative),
    coveredPostIds: covered(previous?.coveredPostIds, ask.postIds),
    coveredAuthorIds: covered(previous?.coveredAuthorIds, ask.authorIds),
    rankings,
    // Journey answers are folded in by withJourneyAnswer; a post answer keeps them as they are.
    ...(previous?.journeys ? { journeys: previous.journeys } : {}),
  };
}

/** The ranking captured with a generation's first page, if this device has it. */
export function rankingForGeneration(overlay: FeedOverlay | undefined, generation: number | null): FeedRanking | null {
  if (!overlay || generation === null) return null;
  return overlay.rankings[String(generation)] ?? null;
}
