/**
 * The Home Feed as the reader sees it, once the discovery mix has had its say.
 *
 * Two steps, deliberately separate, because the ads engine has to see the same list the render
 * walks (lib/ads/feedPlan.ts plans "a card after every 6th item" — if it counted a list that
 * still held the story rows the mix pulled out, every sponsored card would land against a
 * different post than the one it was planned for):
 *
 *   1. prepareDiscoveryStream — the inventory and the stream. Story rows from accounts the
 *      reader does not follow leave the stream and wait for a discovery slot; event carousels
 *      always leave too (they must not pin under the mode bar by timestamp); the posts are
 *      ordered followed-first while the suggested quota is spent (./postMix.ts).
 *   2. composeDiscoveryMix — the blocks between the items: the people rail, the community rail,
 *      a held-back story/event row or the Shorts strip, wherever ./blocks.ts says one may go,
 *      plus the sponsored cards the ads plan already decided.
 *
 * Pure, and separate from Feed.tsx on purpose: the component draws, and every rule about what
 * it draws is asserted here without a rendering harness.
 */

import type { BlockPlanner } from './blocks';
import type { PostMixer } from './postMix';
import type { FeedItemLike } from './followed';
import type { DiscoveryBudget } from './types';

/**
 * Remembers, per story row, whether it went into the stream or was held back for a slot.
 *
 * The follow sets arrive one request after the feed, so the first screenful can be drawn before
 * a row can be classified. A row the reader has already been shown must not then be yanked out
 * of the stream to wait for a discovery slot — so the first decision for a row is the only one.
 */
export interface StoryRouter {
  /** True when this row waits for a discovery slot. `hold` is what the mix would like. */
  route(id: string, hold: boolean): boolean;
}

export function createStoryRouter(): StoryRouter {
  const decided = new Map<string, boolean>();
  return {
    route(id, hold) {
      const remembered = decided.get(id);
      if (remembered !== undefined) return remembered;
      decided.set(id, hold);
      return hold;
    },
  };
}

/**
 * Locks the Home Shorts strip to the first stream index that received it.
 * Without this, a short first page falls back to an end-splice and a later page
 * can place `shorts` earlier via the planner — same React key, different row → flicker.
 */
export interface ShortsPin {
  /** 0-based stream index after which the strip sits, or null before first place. */
  get(): number | null;
  /** Remember the first placement; later calls keep returning that index. */
  lock(streamIndex: number): number;
}

export function createShortsPin(): ShortsPin {
  let locked: number | null = null;
  return {
    get: () => locked,
    lock(streamIndex) {
      if (locked === null) locked = Math.max(0, streamIndex);
      return locked;
    },
  };
}

/** Stable singleton id — `shorts_carousel:{batch}` with one Home batch for the generation. */
export const SHORTS_CAROUSEL_ID = 'shorts_carousel:home';
const VIRAL_SHORTS_ITEM = { id: SHORTS_CAROUSEL_ID, type: 'viral_shorts' as const };

/** Insert the singleton strip immediately after the stream item at `streamIndex`. */
function insertShortsAfterStreamIndex(out: any[], stream: readonly any[], streamIndex: number): void {
  const target = stream[Math.min(streamIndex, Math.max(0, stream.length - 1))];
  if (!target) {
    out.push({ ...VIRAL_SHORTS_ITEM });
    return;
  }
  const at = out.findIndex((row) => row === target || row?.id === target.id);
  if (at < 0) {
    out.push({ ...VIRAL_SHORTS_ITEM });
    return;
  }
  out.splice(at + 1, 0, { ...VIRAL_SHORTS_ITEM });
}

export interface PrepareOptions {
  budget: DiscoveryBudget;
  mixer: PostMixer<any>;
  router: StoryRouter;
  /** The item comes from an account this reader follows (their own counts). */
  isFollowed: (item: FeedItemLike) => boolean;
  /** The item is the reader's OWN. */
  isOwn: (item: FeedItemLike) => boolean;
  /**
   * The follow sets have resolved and may be used. While they have not, the feed is composed
   * exactly as it arrives — everything would otherwise read as "from a stranger", which would
   * pull every story row out of the stream and hold it for a slot that may never come.
   */
  classifies: boolean;
}

export interface PreparedStream {
  /** What the feed draws, in order, before the blocks are folded in. */
  stream: any[];
  /** Story rows waiting for a discovery slot. */
  held: any[];
  /**
   * Event carousels pulled out of the chronological stream so they land in
   * discovery slots (never glued to the top by a fresh `created_at`).
   */
  heldEvents: any[];
}

export function prepareDiscoveryStream(
  items: readonly FeedItemLike[],
  options: PrepareOptions,
): PreparedStream {
  const { classifies, isFollowed, isOwn, router, mixer, budget } = options;

  const stream: any[] = [];
  const held: any[] = [];
  const heldEvents: any[] = [];
  items.forEach((item: any) => {
    // Events always leave the stream for an `events` discovery slot — a new
    // event's timestamp must not pin the carousel under the mode bar.
    if (item.type === 'event_group') {
      heldEvents.push(item);
      return;
    }
    const wouldHold = classifies && item.type === 'turismo_group' && !isFollowed(item);
    if (item.type === 'turismo_group' && router.route(String(item.id), wouldHold)) held.push(item);
    else stream.push(item);
  });

  const arranged = mixer.arrange(stream, {
    budget,
    enabled: classifies,
    isMixable: (item: any) => item.type === 'post',
    isDiscovery: (item: any) => !isFollowed(item),
    // The reader's OWN posts are not discovery, but they are not something to promote either:
    // hoisting a person's months-old post above everything newer is not a feed anybody wants.
    isPromotable: (item: any) => isFollowed(item) && !isOwn(item),
  });

  return { stream: arranged, held, heldEvents };
}

export interface ComposeMixOptions<Ad> {
  budget: DiscoveryBudget;
  planner: BlockPlanner;
  /** Rails that are loaded and may be shown (0 while their cooldown holds, or they are empty). */
  availablePeople: number;
  availableCommunities: number;
  /** Live group themes still unplaced (0 while cooldown holds, or the Worker answered empty). */
  availableTopics?: number;
  /** Visitas country cards still unplaced. */
  availablePlaces?: number;
  /** Exploradores virais leaderboards still unplaced (0 or 1 — one card). */
  availableExplorers?: number;
  /**
   * Event carousels still unplaced. Defaults to `prepared.heldEvents.length` when omitted
   * so callers that already held the groups do not have to re-count them.
   */
  availableEvents?: number;
  /** Items per rail, so a second rail of a kind knows whether it has anything left to show. */
  peoplePerRail: number;
  communitiesPerRail: number;
  /** Theme cards per discovery slot (usually one coloured card). */
  topicsPerSlot?: number;
  /** Visitas country cards per discovery slot (usually one). */
  placesPerSlot?: number;
  /** Exploradores cards per discovery slot (usually one leaderboard). */
  explorersPerSlot?: number;
  /** The sponsored card for the n-th item of `prepared.stream`, if the ads engine placed one. */
  adFor: (realCount: number) => Ad | undefined;
  /** True while people/community/topic/places/explorers suggestion queries are still in flight. */
  railsPending?: boolean;
  /**
   * Session pin for the Shorts strip index. Once the strip has appeared after stream
   * item N, every later compose keeps it there for this feed generation.
   */
  shortsPin?: ShortsPin;
}

/** Items the feed draws, with the rails, the held-back story rows and the strip folded in. */
export function composeDiscoveryMix<Ad>(
  prepared: PreparedStream,
  options: ComposeMixOptions<Ad>,
): any[] {
  const { planner, adFor } = options;
  const { stream, held, heldEvents } = prepared;
  const eventPool = Array.isArray(heldEvents) ? heldEvents : [];

  const out: any[] = [];
  const rails = { people: 0, communities: 0, topics: 0, places: 0, explorers: 0, events: 0 };
  let storyCursor = 0;
  let eventCursor = 0;
  let strips = 0;
  const topicsPerSlot = Math.max(1, options.topicsPerSlot ?? 1);
  const placesPerSlot = Math.max(1, options.placesPerSlot ?? 1);
  const explorersPerSlot = Math.max(1, options.explorersPerSlot ?? 1);
  const availableTopics = Math.max(0, options.availableTopics ?? 0);
  const availablePlaces = Math.max(0, options.availablePlaces ?? 0);
  const availableExplorers = Math.max(0, options.availableExplorers ?? 0);
  const availableEvents = Math.max(
    0,
    options.availableEvents ?? eventPool.length,
  );

  const pin = options.shortsPin;
  const pinnedAt = pin?.get();
  // Once pinned, the planner must not place shorts elsewhere — we force-insert at the pin.
  const shortsAvailable = () => (strips === 0 && pinnedAt === null ? 1 : 0);

  stream.forEach((item: any, index: number) => {
    out.push(item);
    const realCount = index + 1;
    const ad = adFor(realCount);

    // Locked slot: place the strip here even when the planner would pick another kind.
    if (pinnedAt !== null && index === pinnedAt && strips === 0) {
      out.push({ ...VIRAL_SHORTS_ITEM });
      strips += 1;
    }

    const kind = planner.blockAt(index, {
      available: {
        people: Math.max(0, options.availablePeople - rails.people * options.peoplePerRail),
        communities: Math.max(0, options.availableCommunities - rails.communities * options.communitiesPerRail),
        topics: Math.max(0, availableTopics - rails.topics * topicsPerSlot),
        places: Math.max(0, availablePlaces - rails.places * placesPerSlot),
        explorers: Math.max(0, availableExplorers - rails.explorers * explorersPerSlot),
        events: Math.max(0, availableEvents - eventCursor),
        stories: held.length - storyCursor,
        // ONE strip per feed. ViralShortsRow serves every strip from the same shared query, so
        // a second one would repeat the same six posters — and giving it an exclusion of its
        // own would put another request on the feed's path.
        shorts: shortsAvailable(),
      },
      // A rail glued to a sponsored card reads as more advertising.
      occupied: (position) => Boolean(adFor(position + 1)),
      pending: options.railsPending === true,
    });

    if (kind === 'people') {
      out.push({ id: `people-slot-${index}`, type: 'people_suggestions', slot: rails.people });
      rails.people += 1;
    } else if (kind === 'communities') {
      out.push({ id: `community-slot-${index}`, type: 'community_suggestions', slot: rails.communities });
      rails.communities += 1;
    } else if (kind === 'topics') {
      out.push({ id: `topic-slot-${index}`, type: 'group_topic', slot: rails.topics });
      rails.topics += 1;
    } else if (kind === 'places') {
      out.push({ id: `places-slot-${index}`, type: 'places_to_visit', slot: rails.places });
      rails.places += 1;
    } else if (kind === 'explorers') {
      out.push({ id: `explorers-slot-${index}`, type: 'viral_explorers', slot: rails.explorers });
      rails.explorers += 1;
    } else if (kind === 'events') {
      const row = eventPool[eventCursor];
      eventCursor += 1;
      rails.events += 1;
      if (row) out.push(row);
    } else if (kind === 'stories') {
      const row = held[storyCursor];
      storyCursor += 1;
      if (row) out.push(row);
    } else if (kind === 'shorts') {
      // Pin re-insert (above) and a remembered planner decision can both fire on the
      // same index after the first compose — ViralShortsRow is one shared query, so a
      // second strip is the same posters stacked (owner report 2026-12-14).
      if (strips === 0) {
        out.push({ ...VIRAL_SHORTS_ITEM });
        strips += 1;
        pin?.lock(index);
      }
    }

    if (ad) out.push({ id: `ad-slot-${index}`, type: 'ad', ad });
  });

  // A feed too short to have reached a discovery slot still gets the strip, as it always has:
  // it is the one place on Home that leads to Shorts at all. Never glue it to a trailing
  // discovery block (stories / people / communities) — sit it after the last post instead.
  // Once a pin exists, re-insert at that stream index only (never a moving end-splice).
  if (stream.length > 0 && strips === 0) {
    if (pinnedAt !== null) {
      insertShortsAfterStreamIndex(out, stream, pinnedAt);
      strips += 1;
    } else {
      let at = out.length;
      while (at > 0) {
        const type = out[at - 1]?.type;
        if (type === 'post' || type === 'ad') break;
        at -= 1;
      }
      out.splice(at, 0, { ...VIRAL_SHORTS_ITEM });
      strips += 1;
      // Lock to the last stream index that appears before this splice point.
      let streamIndex = stream.length - 1;
      for (let i = at - 1; i >= 0; i -= 1) {
        const row = out[i];
        const found = stream.findIndex((s) => s === row || s?.id === row?.id);
        if (found >= 0) {
          streamIndex = found;
          break;
        }
      }
      pin?.lock(streamIndex);
    }
  }

  // Same for events: if the planner never opened an `events` slot (short page,
  // late first offset, caps), still show one carousel — after posts / Shorts,
  // never pinned above the stream by a fresh timestamp.
  if (eventCursor === 0 && eventPool.length > 0) {
    const row = eventPool[0];
    eventCursor = 1;
    let at = out.length;
    while (at > 0) {
      const type = out[at - 1]?.type;
      if (type === 'post' || type === 'ad' || type === 'viral_shorts') break;
      at -= 1;
    }
    if (row) out.splice(at, 0, row);
  }
  return out;
}
