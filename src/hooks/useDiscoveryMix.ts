/**
 * The discovery mix, wired to React.
 *
 * A thin shell around lib/discovery/: one cached read for the durable half of the budget, the
 * in-memory session counters for the half that is seconds old, and the two planners that
 * decide where discovery lands. Every rule lives in those pure modules; this file only feeds
 * them and keeps their state across renders.
 *
 * It is the single source of cadence on this platform. The Home Feed asks it where blocks go
 * and which post takes the next slot; the people and community rails ask it whether they may
 * be shown again yet (hooks/usePeopleSuggestionFrequency.ts and its community twin, which the
 * Shorts player also uses). Nothing else decides frequency.
 *
 * The planners are REFS on purpose. They remember what they already decided, which is what
 * keeps the feed still (lib/homeFeed.ts): a budget that grows while someone is scrolling must
 * only affect the screenfuls below them. They are rebuilt when the feed is genuinely a new
 * feed — a different first item, i.e. a refresh — and not when a page is appended.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { fetchRecConfig } from '../lib/recommendations/client';
import { suggestionDay } from '../lib/suggestionDay';
import { readPeopleSuggestionsSeen } from '../lib/peopleSuggestions';
import { readPlacesToVisitFeedSeen } from '../lib/placesToVisitFeed';
import { readViralExplorersFeedSeen } from '../lib/viralExplorersFeed';
import { readCommunitySuggestionsSeen } from '../lib/communitySuggestions';
import { readGroupTopicFeedSeen } from '../lib/groupTopicFeed';
import { fetchDiscoveryProfile } from '../lib/discovery/client';
import { discoveryBudget, measureInventory, neutralDiscoveryBudget } from '../lib/discovery/budget';
import { createBlockPlanner, type BlockPlanner } from '../lib/discovery/blocks';
import { createPostMixer, type PostMixer } from '../lib/discovery/postMix';
import { createFollowedTest, createOwnTest, isOwnedFeedItem, type FeedItemLike } from '../lib/discovery/followed';
import { createShortsPin, createStoryRouter, type ShortsPin, type StoryRouter } from '../lib/discovery/compose';
// ShortsPin is part of DiscoveryMix so Feed can lock shorts_carousel:home for the generation.
import {
  observeDiscoveryDepth,
  readDiscoverySession,
  resetDiscoverySession,
  subscribeDiscoverySession,
} from '../lib/discovery/sessionState';
import {
  DISCOVERY_MIX_ENABLED,
  UNKNOWN_DISCOVERY_PROFILE,
  type DiscoveryBudget,
  type DiscoveryInventory,
  type DiscoveryProfile,
} from '../lib/discovery/types';

/** The rails that remember when they were last shown, so a revisit does not repeat them. */
export type RailSurface = 'people' | 'communities' | 'topics' | 'places' | 'explorers';

export interface DiscoveryMix {
  budget: DiscoveryBudget;
  profile: DiscoveryProfile;
  inventory: DiscoveryInventory;
  /** The read resolved: rails wait for it rather than guess a cadence. */
  ready: boolean;
  /**
   * This reader's own behaviour may be used, and their follow set is known well enough to
   * tell followed from suggested. False means: compose the feed as it arrives, do not label
   * anything, and keep the blocks on the neutral cadence.
   */
  classifies: boolean;
  /** The item comes from an account this reader follows (or is their own). */
  isFollowed: (item: FeedItemLike) => boolean;
  /** The item is the reader's own. */
  isOwn: (item: FeedItemLike) => boolean;
  /** Enough time has passed since this rail was last seen, under the current budget. */
  cooldownReady: (surface: RailSurface) => boolean;
  planner: BlockPlanner;
  mixer: PostMixer<any>;
  router: StoryRouter;
  /** Locks the Home Shorts strip index for this feed generation (anti-flicker). */
  shortsPin: ShortsPin;
}

/** Stable identity for "no items" — see the budget memo below. */
const NO_ITEMS: readonly FeedItemLike[] = Object.freeze([]);

export function useDiscoveryMix(options: {
  viewerId: string | undefined;
  enabled: boolean;
  items?: readonly FeedItemLike[];
  /** The feed's generation (hooks/useHomeFeed.ts). The planners live exactly as long as it. */
  generation?: number | null;
}): DiscoveryMix {
  const { viewerId, enabled, items = NO_ITEMS, generation = null } = options;

  // The cooldown has to be able to elapse while the page is open, and a tab that comes back
  // from the background has to re-check it: the same minute timer the per-surface policies
  // used before this engine existed.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [enabled]);
  const day = suggestionDay(now);

  // The resolved per-viewer config, shared with useHomeFeed through the same query key: read
  // here for one field, whether this reader's behaviour may be used at all.
  const { data: recConfig } = useQuery({
    ...sensitiveQueryOptions(),
    staleTime: QUERY_TIMING.standardStaleTime,
    queryKey: queryKeys.recommendations.config(viewerId),
    queryFn: fetchRecConfig,
    enabled: enabled && Boolean(viewerId),
  });

  const profileQuery = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.discoveryProfile(viewerId, day.start),
    queryFn: () => fetchDiscoveryProfile(viewerId!),
    enabled: enabled && Boolean(viewerId),
    // Its inputs move on the scale of minutes at best (a follow, a dismissal, a day boundary),
    // and a tab in the background does not refetch at all (TanStack's default).
    refetchInterval: 10 * 60_000,
  });
  const profile = profileQuery.data ?? UNKNOWN_DISCOVERY_PROFILE;

  // This visit's counters, as an external store: a dismissal must reach the budget on the
  // next render, not on the next visit.
  const [session, setSession] = useState(readDiscoverySession);
  useEffect(() => subscribeDiscoverySession(() => setSession(readDiscoverySession())), []);
  // A different account in the same tab starts from zero (lib/discovery/sessionState.ts).
  const accountRef = useRef<string | undefined>(viewerId);
  if (accountRef.current !== viewerId) {
    accountRef.current = viewerId;
    resetDiscoverySession();
  }
  useEffect(() => {
    if (enabled) observeDiscoveryDepth(items.length);
  }, [enabled, items.length]);

  const isFollowed = useMemo(() => createFollowedTest(profile, viewerId), [profile, viewerId]);
  const isOwn = useMemo(() => createOwnTest(viewerId), [viewerId]);

  const inventory = useMemo(
    () => measureInventory(items, isFollowed, isOwnedFeedItem),
    [items, isFollowed],
  );

  // `=== true`, not `!== false`: a config that has not arrived yet is UNKNOWN, and unknown must not
  // read as "personalization allowed". The failure path already agreed (fetchRecConfig answers
  // DEFAULT_REC_CONFIG, enabled:false); what this changes is the in-flight window, where the lax
  // form briefly allowed it. Cost: the mix starts one request later for a reader whose config is
  // not cached; it was already waiting on the profile read, so nothing visible moves.
  const personalized = enabled && Boolean(viewerId) && recConfig?.enabled === true && profile.resolved;
  /**
   * Reordering the stream and labelling a post are statements about this reader, so both wait
   * on the engine's own opt-out as well as on a follow set complete enough to be trusted.
   */
  const classifies = DISCOVERY_MIX_ENABLED && personalized && profile.followedComplete;
  const budget = useMemo(
    () => (personalized
      ? discoveryBudget({ profile, inventory, session, personalized: true })
      : neutralDiscoveryBudget()),
    [personalized, profile, inventory, session],
  );

  /**
   * The exposure from BEFORE this visit. Captured once per viewer per day: a rail that becomes
   * visible marks itself seen, and reading that mark live would make it — and every rail below
   * it — disappear from the feed the reader is still scrolling through.
   */
  const priorExposure = useMemo(() => ({
    people: readPeopleSuggestionsSeen(viewerId),
    communities: readCommunitySuggestionsSeen(viewerId),
    topics: readGroupTopicFeedSeen(viewerId),
    places: readPlacesToVisitFeedSeen(viewerId),
    explorers: readViralExplorersFeedSeen(viewerId),
  }), [viewerId, day.start]);

  const cooldownReady = (surface: RailSurface) => {
    if (!viewerId) return false;
    const lastSeen = priorExposure[surface];
    const dayStart = Date.parse(day.start);
    // People rails reappear much sooner than other discovery surfaces.
    const minutes = surface === 'people'
      ? Math.max(1, Math.round(budget.cooldownMinutes / 3))
      : budget.cooldownMinutes;
    return !lastSeen || lastSeen < dayStart || now - lastSeen >= minutes * 60_000;
  };

  // A new feed (a refresh, a different first post) starts from a clean sheet; an appended page
  // never does.
  // Keyed on the feed's GENERATION, not on its first item. The first item also changes when the
  // reader blocks its author (it is filtered out), and rebuilding the planners then re-decided every
  // block and every slot on screen. The first item is only the fallback for a caller that has no
  // generation to give (the Shorts player's rail hooks, which use no planner at all).
  const generationKey = `${viewerId ?? ''}:${generation ?? `item:${items[0]?.id ?? ''}`}`;
  const plannersRef = useRef<{
    key: string;
    planner: BlockPlanner;
    mixer: PostMixer<any>;
    router: StoryRouter;
    shortsPin: ShortsPin;
  } | null>(null);
  if (!plannersRef.current || plannersRef.current.key !== generationKey) {
    // The seed only rotates which kind takes the first free slot (lib/discovery/blocks.ts).
    plannersRef.current = {
      key: generationKey,
      planner: createBlockPlanner(budget, hashSeed(generationKey)),
      mixer: createPostMixer<any>(),
      router: createStoryRouter(),
      shortsPin: createShortsPin(),
    };
  }
  plannersRef.current.planner.setBudget(budget);

  return {
    budget,
    profile,
    inventory,
    ready: profileQuery.isFetched,
    classifies,
    isFollowed,
    isOwn,
    cooldownReady,
    planner: plannersRef.current.planner,
    mixer: plannersRef.current.mixer,
    router: plannersRef.current.router,
    shortsPin: plannersRef.current.shortsPin,
  };
}

/** A stable small integer from a string. Not a hash anybody depends on — a rotation offset. */
function hashSeed(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}
