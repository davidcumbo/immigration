/**
 * Feed ads — the sponsored card interleaved between posts in the home feed.
 *
 * Reached through `/api/public/ads`, the one Worker route this platform's ad system uses
 * that is NOT a direct-to-Supabase read: the payload has to be identical for every visitor
 * (no Authorization header is ever sent) so it can sit in the Cloudflare edge cache and in
 * Redis in front of Postgres — see worker/cache/publicSurface.ts's `loadPublicFeedAds` and
 * the `withEdgeCache` wrapper in worker/index.ts. A crawler or a burst of Home loads is
 * absorbed at the edge, never reaching the database.
 *
 * The endpoint itself is public-shaped (same contract as the other /api/public/ routes),
 * but this module is only ever called from a signed-in Feed render: Feed.tsx shows an
 * anonymous visitor a static landing view with zero data fetching, so a logged-out visitor
 * never triggers this fetch and never sees a feed ad.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { QUERY_TIMING } from './queryPolicy';
import { adMatchesViewer } from './adsRelevance';
import type { Advertisement } from './adsRelevance';

export type FeedAd = Advertisement;

export const FEED_AD_DISPLAY = Object.freeze({
  /**
   * One ad slot every N feed rows, counted from the second item — never the very first
   * thing a visitor sees. A post/journey/event-group each count as one row, matching how
   * the feed itself counts positions.
   */
  everyNthItem: 6,
});

async function fetchFeedAdsRaw(): Promise<FeedAd[]> {
  try {
    const response = await fetch('/api/public/ads');
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? (data as FeedAd[]) : [];
  } catch {
    // An ad inventory that fails to load must never take the feed down with it.
    return [];
  }
}

/**
 * The feed ads eligible for this viewer, already geo-filtered.
 *
 * `enabled` defaults to true rather than gated on session internally: Feed.tsx already
 * decides whether to mount anything that fetches at all for a logged-out visitor, so the
 * gate belongs at the call site (pass `enabled={!!session}`), not duplicated here.
 */
export function useFeedAds(options: { enabled?: boolean; continent: string | null; country: string | null }): FeedAd[] {
  const { enabled = true, continent, country } = options;

  const { data } = useQuery({
    queryKey: ['feed-ads'],
    queryFn: fetchFeedAdsRaw,
    enabled,
    staleTime: QUERY_TIMING.standardStaleTime,
    retry: false,
  });

  return useMemo(
    () => (data ?? []).filter((ad) => adMatchesViewer(ad, continent, country)),
    [data, continent, country]
  );
}

/**
 * Whether the Nth real feed item (`realItemCount`, a 1-based running count of posts,
 * journeys and event groups placed so far — never counting a previously inserted ad) should
 * be immediately followed by a sponsored card, and if so, which one.
 *
 * Returns undefined for every count that is not a positive multiple of `everyNthItem`, so
 * the caller inserts a card after the 6th real item, the 12th, the 18th, and so on — never
 * as the very first thing in the feed. Deterministic in the count, not random: a card keeps
 * the same ad across re-renders, and scrolling back up shows what was there before rather
 * than a different ad each time.
 */
export function adForFeedSlot(ads: FeedAd[], realItemCount: number): FeedAd | undefined {
  if (ads.length === 0) return undefined;
  if (realItemCount <= 0 || realItemCount % FEED_AD_DISPLAY.everyNthItem !== 0) return undefined;
  const slotNumber = realItemCount / FEED_AD_DISPLAY.everyNthItem - 1;
  return ads[slotNumber % ads.length];
}
