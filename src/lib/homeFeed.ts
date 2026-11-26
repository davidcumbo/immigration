import { groupStoriesByAuthor, interleaveStoryGroups, type FeedStory } from './storyFeedGroups';
import { INFINITE_QUERY_MAX_PAGES } from './queryPolicy';
import type { FeedRanking } from './feedOverlay';

/**
 * The Home Feed's view rules: what is on screen, and when it is allowed to change.
 *
 * THE PROBLEM
 * ------------
 * The feed used to draw whatever its query held at every instant. Opening it meant: a
 * skeleton, then a snapshot restored from this device's last visit, then — half a second
 * later — the fresh page replacing it, then the like-states lighting up, then the posts
 * changing places as the ranking arrived, then the story rows moving. Each is correct on its
 * own; together they are a screen that cannot hold still. Further down the list, a refetch
 * could prepend posts above the reader, and the query's page cap dropped whole pages from the
 * top — content vanishing above the reader's thumb.
 *
 * THE RULES
 * ----------
 * 1. One first paint. Nothing is drawn until the first page AND its personal layer (likes,
 *    blocks, ranking — see feedOverlay.ts) are known; until then the skeleton holds the exact
 *    shape of the cards. A snapshot from a previous visit is a fallback for a slow network,
 *    not something to flash first (useHomeFeed decides when it may be shown).
 * 2. Nothing already on screen moves. Pages are appended below; a page already shown is only
 *    ever replaced by a newer copy of ITSELF (a counter changed), never re-sorted. Rankings are
 *    applied within each page's own slots, so a page arriving below can never pull a post up.
 * 3. A newer feed waits. If the top of the feed changed while the reader is down the list, the
 *    new version is held and offered ("Novas publicações"); the reader applies it.
 * 4. The view owns what it shows. Its pages are its own copies: whatever the query does with
 *    its pages (a refetch, a held newer feed, its page ceiling), nothing disappears above the
 *    reader. It draws at most MAX_SHOWN_PAGES and then says the reader has caught up.
 *
 * Pure: React state in useHomeFeed is a thin shell around these functions.
 */

export interface HomeFeedItem {
  id: string;
  type: string;
  [field: string]: any;
}

export interface HomeFeedPage {
  items: HomeFeedItem[];
  nextPage: number | undefined;
  nextTurismoCursor: string | null;
  /** Unique per fetch (monotonic within one page lifetime). Identifies this page in the view. */
  fetchedAt: number;
  /** The `fetchedAt` of the first page of the feed this page continues. */
  generation: number;
  /** Posts on this page came pre-ranked from a frozen server session: never re-ranked here. */
  ranked: boolean;
  /**
   * The page is the same for every viewer: its posts are the shared chronological selection, all
   * approved. Not when they are a selection made for this viewer (the Home aggregator ranks per
   * viewer and leaves out their blocked and muted authors; a feed session ranks per viewer), nor
   * when one is a post only this viewer may read (their own, under review). Only a feed whose
   * every page is shared is written to the device (lib/feedQuery.ts).
   */
  shared: boolean;
  /** Set when the Home aggregator served this page: the cursor its next page is asked with. */
  nextAggregatorCursor?: string | null;
}

/**
 * How many pages the view draws before it says the reader has caught up. The query's own page
 * ceiling (queryPolicy.ts), so the cache never lets go of a page the reader can still scroll
 * back to: a remount — back from a post, back from a profile — redraws all of it.
 */
export const MAX_SHOWN_PAGES = INFINITE_QUERY_MAX_PAGES.feed;

export interface FeedViewState {
  generation: number | null;
  shown: HomeFeedPage[];
  /** The ranking captured when this generation was adopted. Never swapped under the reader. */
  ranking: FeedRanking | null;
  /** A newer generation, from the query, held because the reader was not at the top. */
  pending: HomeFeedPage[] | null;
}

export const EMPTY_FEED_VIEW: FeedViewState = Object.freeze({
  generation: null,
  shown: [],
  ranking: null,
  pending: null,
}) as FeedViewState;

export interface ReconcileContext {
  /** Whether a generation may be drawn as the FIRST content (a restored snapshot may not, yet). */
  canAdoptGeneration: (generation: number) => boolean;
  /** The reader is at the top: a newer feed can replace what is shown without moving anything they are reading. */
  readerAtTop: boolean;
  /** The reader asked for the newest feed (pull to refresh, the "new posts" pill). */
  forceAdopt: boolean;
  rankingFor: (generation: number) => FeedRanking | null;
}

const itemKey = (item: HomeFeedItem) => `${item.type}:${item.id}`;
const itemIdsOf = (page: HomeFeedPage | undefined) => (page?.items ?? []).map(itemKey);

const EVENT_HELP_TYPES = new Set(['event_group', 'help_request_group']);

function isEventHelpPair(a: string | undefined, b: string | undefined): boolean {
  return Boolean(a && b && a !== b && EVENT_HELP_TYPES.has(a) && EVENT_HELP_TYPES.has(b));
}

/**
 * Event carousels and Community Help carousels must never sit next to each other (owner
 * 2026-11-26). Deterministic: a conflicting card is held until a non-promo item lands, then
 * flushed; leftovers are slotted after the nearest earlier post/journey/story row.
 */
export function separateEventAndHelpGroups(items: readonly HomeFeedItem[]): HomeFeedItem[] {
  if (items.length < 2) return items as HomeFeedItem[];
  const result: HomeFeedItem[] = [];
  const pending: HomeFeedItem[] = [];

  const canPlace = (item: HomeFeedItem) => {
    const tip = result[result.length - 1];
    return !tip || !isEventHelpPair(tip.type, item.type);
  };

  const flushPending = () => {
    while (pending.length && canPlace(pending[0]!)) {
      result.push(pending.shift()!);
    }
  };

  for (const item of items) {
    if (!canPlace(item)) {
      pending.push(item);
      continue;
    }
    result.push(item);
    flushPending();
  }

  for (const item of pending) {
    if (canPlace(item)) {
      result.push(item);
      continue;
    }
    let inserted = false;
    for (let index = result.length - 1; index >= 0; index -= 1) {
      const here = result[index]!;
      if (here.type !== 'post' && here.type !== 'turismo_journey' && here.type !== 'turismo_group') continue;
      const after = result[index + 1];
      if (after && isEventHelpPair(item.type, after.type)) continue;
      if (isEventHelpPair(here.type, item.type)) continue;
      result.splice(index + 1, 0, item);
      inserted = true;
      break;
    }
    // No safe slot (feed is only these two carousels): keep order rather than drop content.
    if (!inserted) result.push(item);
  }

  return result;
}

/** Same items in the same order — the only difference can be counters. */
export function samePageItems(a: HomeFeedPage | undefined, b: HomeFeedPage | undefined): boolean {
  const left = itemIdsOf(a);
  const right = itemIdsOf(b);
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

/**
 * Appends a page, dropping anything already shown (an offset page can overlap the one before
 * it). A page with nothing new adds nothing — not even an empty page counted toward the cap.
 *
 * Story rows are keyed by their author, so a later page's row for an author already shown has
 * a known id but may bring stories that are not: it is kept while it does, and composeHomeFeed
 * folds it into the author's one row.
 */
function appendPage(shown: HomeFeedPage[], page: HomeFeedPage): HomeFeedPage[] {
  if (shown.length >= MAX_SHOWN_PAGES) return shown;
  const seen = new Set<string>();
  const seenStories = new Set<string>();
  for (const shownPage of shown) {
    for (const item of shownPage.items) {
      seen.add(itemKey(item));
      if (item.type === 'turismo_group') {
        (item.posts ?? []).forEach((story: { id?: string }) => { if (story?.id) seenStories.add(story.id); });
      }
    }
  }
  const fresh = page.items.filter((item) => (item.type === 'turismo_group'
    ? (item.posts ?? []).some((story: { id?: string }) => !!story?.id && !seenStories.has(story.id))
    : !seen.has(itemKey(item))));
  if (fresh.length === 0) return shown;
  return [...shown, fresh.length === page.items.length ? page : { ...page, items: fresh }];
}

function adopt(pages: HomeFeedPage[], ranking: FeedRanking | null): FeedViewState {
  return {
    generation: pages[0].generation,
    shown: pages.slice(0, MAX_SHOWN_PAGES),
    ranking,
    pending: null,
  };
}

/**
 * Brings the view up to date with what the query holds.
 *
 * Returns the SAME state object when nothing about the view changes, so React skips the render.
 */
export function reconcileFeedView(
  state: FeedViewState,
  pages: readonly HomeFeedPage[] | undefined,
  ctx: ReconcileContext,
): FeedViewState {
  // A reset in flight (no pages yet): keep drawing what is there rather than blanking.
  if (!pages || pages.length === 0) return state;
  const generation = pages[0].generation;

  // Nothing on screen yet: draw the first content once it is allowed to be first.
  if (state.shown.length === 0) {
    if (!ctx.canAdoptGeneration(generation)) return state;
    return adopt([...pages], ctx.rankingFor(generation));
  }

  // The same feed, continued: replace pages with their newer copies, append the rest.
  if (generation === state.generation) {
    let shown = state.shown;
    for (const page of pages) {
      const index = shown.findIndex((p) => p.fetchedAt === page.fetchedAt);
      if (index >= 0) {
        // A newer copy of a page already shown (a counter changed). Only taken while the items
        // are the same ones — a page is never reshuffled under the reader.
        if (shown[index] !== page && samePageItems(shown[index], page)) {
          shown = [...shown.slice(0, index), page, ...shown.slice(index + 1)];
        }
      } else if (page.fetchedAt > shown[shown.length - 1].fetchedAt) {
        shown = appendPage(shown, page);
      }
    }
    return shown === state.shown ? state : { ...state, shown };
  }

  // A different feed (a refresh). Taken at once when the reader asked for it, when the reader
  // is at the top, or when it lists exactly what is already shown.
  if (ctx.forceAdopt || ctx.readerAtTop) return adopt([...pages], ctx.rankingFor(generation));
  if (samePageItems(pages[0], state.shown[0])) {
    // Same posts, maybe new counts: take the new copies, keep the order the reader is reading.
    return { ...adopt([...pages], state.ranking), shown: mergeSameItems(state.shown, pages) };
  }

  // Held. Pages of the held feed that load further down are still appended below the reader,
  // so scrolling goes on; the top waits for the reader to ask for it.
  let shown = state.shown;
  const heldBefore = new Set((state.pending ?? []).map((p) => p.fetchedAt));
  if (state.pending && state.pending[0]?.generation === generation) {
    for (const page of pages.slice(1)) {
      if (!heldBefore.has(page.fetchedAt)) shown = appendPage(shown, page);
    }
  }
  return { ...state, shown, pending: [...pages] };
}

/** The reader asked for the held newer feed ("Novas publicações"). */
export function adoptPendingFeed(
  state: FeedViewState,
  rankingFor: (generation: number) => FeedRanking | null,
): FeedViewState {
  if (!state.pending || state.pending.length === 0) return state;
  return adopt(state.pending, rankingFor(state.pending[0].generation));
}

/** For a same-items refresh: each shown page takes the new copy of itself, position for position. */
function mergeSameItems(shown: HomeFeedPage[], pages: readonly HomeFeedPage[]): HomeFeedPage[] {
  return shown.map((page, index) => (pages[index] && samePageItems(page, pages[index]) ? pages[index] : page));
}

// ── Composition: the pages as the reader sees them ─────────────────────────────────────────

export interface ComposeContext {
  ranking: FeedRanking | null;
  /** Accounts blocked either way. */
  blocked: ReadonlySet<string>;
}

function itemAuthor(item: HomeFeedItem): string | null {
  if (item.type === 'post') return item.authorUserId ?? null;
  if (item.type === 'turismo_journey') return item.author?.id ?? null;
  return null;
}

/**
 * Reorders posts within the slots they already occupy. Everything else stays where it is, so
 * the interleaving of journeys, events and stories holds. Posts the ranking does not mention
 * keep their relative order after the ranked ones. Returns the SAME array when nothing moves.
 */
export function reorderPostsInPlace<T extends { id: string; type: string }>(items: readonly T[], order: readonly string[] | null): T[] {
  if (!order || order.length === 0) return items as T[];
  const rank = new Map(order.map((id, index) => [id, index]));
  const slots: number[] = [];
  const posts: T[] = [];
  items.forEach((item, index) => {
    if (item.type === 'post') {
      slots.push(index);
      posts.push(item);
    }
  });
  if (posts.length < 2) return items as T[];
  const ranked = [...posts].sort(
    (a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
  );
  if (ranked.every((post, index) => post === posts[index])) return items as T[];
  const next = [...items];
  slots.forEach((slot, index) => { next[slot] = ranked[index]; });
  return next;
}

/**
 * The shown pages, flattened into what the reader sees.
 *
 *   - Blocked authors' posts, journeys and stories are left out (blocking hides discovery, not
 *     the historical record — see 20260911090000_block_hides_content.sql).
 *   - Help requests already shown on an earlier page are not repeated. The source has no offset
 *     of its own, so every page used to carry the same carousel again.
 *   - An author has ONE story row. Stories that arrive with a later page join the row the author
 *     already has — it grows sideways, inside its own strip — instead of becoming a second row.
 *   - Posts are ranked within each page's own slots; story rows are placed by the story ranking
 *     within the first page only. Nothing on an earlier page moves when a later one arrives.
 *
 * Items keep their identity wherever nothing about them changed, so a memoised card does not
 * re-render because a page was appended somewhere else.
 */
export function composeHomeFeed(shown: readonly HomeFeedPage[], ctx: ComposeContext): HomeFeedItem[] {
  const out: HomeFeedItem[] = [];
  const seen = new Set<string>();
  const shownHelp = new Set<string>();
  const storyRowIndex = new Map<string, number>();

  shown.forEach((page, pageIndex) => {
    let items: HomeFeedItem[] = [];
    for (const item of page.items) {
      const key = `${item.type}:${item.id}`;
      // Story rows are keyed by their author and MERGE rather than dedupe (below), so they
      // are not skipped here even when an earlier page already drew a row for that author.
      if (item.type !== 'turismo_group' && seen.has(key)) continue;

      const author = itemAuthor(item);
      if (author && ctx.blocked.has(author)) continue;

      if (item.type === 'help_request_group') {
        const requests = (item.requests ?? []).filter((request: { id: string }) => !shownHelp.has(request.id));
        if (requests.length === 0) continue;
        requests.forEach((request: { id: string }) => shownHelp.add(request.id));
        seen.add(key);
        items.push(requests.length === item.requests.length ? item : { ...item, requests });
        continue;
      }

      if (item.type === 'turismo_group') {
        const stories = (item.posts ?? []).filter(
          (story: FeedStory) => !ctx.blocked.has(story.user_id),
        ) as FeedStory[];
        const storyAuthor = item.authorId ?? stories[0]?.user_id;
        if (!storyAuthor || stories.length === 0) continue;
        const existing = storyRowIndex.get(storyAuthor);
        if (existing !== undefined) {
          // The author already has a row on an earlier page: these stories join it.
          const row = out[existing];
          const [merged] = groupStoriesByAuthor([...(row.posts as FeedStory[]), ...stories]);
          if (merged && merged.stories.length !== row.posts.length) out[existing] = { ...row, posts: merged.stories };
          continue;
        }
        if (items.some((pending) => pending.type === 'turismo_group' && (pending.authorId ?? pending.posts?.[0]?.user_id) === storyAuthor)) {
          continue; // the same author twice on one page: the loader groups per author, so this is a stale shape
        }
        items.push(stories.length === item.posts.length ? item : { ...item, posts: stories });
        continue;
      }

      seen.add(key);
      items.push(item);
    }

    if (!page.ranked) items = reorderPostsInPlace(items, ctx.ranking?.order ?? null);
    if (pageIndex === 0 && ctx.ranking?.storyOrder?.length) {
      items = interleaveStoryGroups(items, ctx.ranking.storyOrder);
    }

    for (const item of items) {
      if (item.type === 'turismo_group') {
        storyRowIndex.set(item.authorId ?? item.posts?.[0]?.user_id, out.length);
      }
      out.push(item);
    }
  });

  return separateEventAndHelpGroups(out);
}
