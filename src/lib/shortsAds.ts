/**
 * The ads data layer — introduced for the sponsored card that appears OVER a playing
 * Short, and now also serving that card's detail page.
 *
 * The overlay never touches playback: it fades in a few seconds into the clip, sits above
 * the caption for the number of seconds the campaign was configured with, and fades out
 * again. Tapping it leaves the feed for the ad's own detail page; ignoring it costs the
 * viewer nothing.
 *
 * Rows come from the same `advertisements` table the profile cover and chat backgrounds
 * already use — one ad inventory for the whole platform, distinguished only by
 * `placement`. Targeting is evaluated on the client against the session profile, exactly
 * as ProfilePage does for cover slides: the table is world-readable to authenticated
 * users, so there is nothing to hide here, and doing it in Postgres would mean a bespoke
 * RPC for a list of at most a few dozen rows.
 *
 * The relatedness RANKING lives in `adsRelevance.ts`, kept free of React and Supabase so
 * it can be unit-tested on its own.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth } from './AuthContext';
import { QUERY_TIMING } from './queryPolicy';
import { rankRelatedAds } from './adsRelevance';
import type { Advertisement } from './adsRelevance';

/** The shape every ad surface reads. Defined with the ranking, re-exported here. */
export type ShortAd = Advertisement;
export type { Advertisement };

export const SHORT_AD_DISPLAY = Object.freeze({
  /**
   * How far into the clip the card appears. Long enough that the viewer has seen what they
   * came for and short enough that a 15-second Short still carries the message.
   */
  appearAfterMs: 2500,
  /** Used when a campaign left `display_seconds` unset. */
  defaultSeconds: 8,
  /** Mirrors `advertisements_display_seconds_check` in the database. */
  minSeconds: 3,
  maxSeconds: 60,
  /** Fade duration, in and out. Kept in sync with the CSS transition on the overlay. */
  transitionMs: 320,
  /**
   * One ad slot every N cards, counted from the first. Every Short carrying an overlay
   * would read as an ad break rather than a feed.
   */
  everyNthShort: 3,
});

/** Columns are listed explicitly: `advertisements` is column-granted, not table-granted. */
const AD_COLUMNS =
  'id, type, title, content, image_url, link_url, code_ref, cta_label, display_seconds, placement, target_continent, target_country, target_group_id, created_at';

/** Clamps a campaign's configured seconds into the range the overlay actually supports. */
export function shortAdDisplaySeconds(ad: Pick<ShortAd, 'display_seconds'>): number {
  const configured = Number(ad.display_seconds);
  if (!Number.isFinite(configured) || configured <= 0) return SHORT_AD_DISPLAY.defaultSeconds;
  return Math.min(
    SHORT_AD_DISPLAY.maxSeconds,
    Math.max(SHORT_AD_DISPLAY.minSeconds, Math.round(configured))
  );
}

export async function fetchShortsAds(): Promise<ShortAd[]> {
  const { data, error } = await supabase
    .from('advertisements')
    .select(AD_COLUMNS)
    .eq('placement', 'shorts')
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) throw error;
  return (data ?? []) as ShortAd[];
}

/** A single ad, for the detail page a tap on the overlay opens. */
export async function fetchShortAdById(id: string): Promise<ShortAd | null> {
  const { data, error } = await supabase
    .from('advertisements')
    .select(AD_COLUMNS)
    .eq('id', id)
    .eq('status', 'active')
    .maybeSingle();

  if (error) throw error;
  return (data as ShortAd | null) ?? null;
}

/** Every ad still running, across placements — the pool relatedness is ranked against. */
export async function fetchActiveAds(): Promise<ShortAd[]> {
  const { data, error } = await supabase
    .from('advertisements')
    .select(AD_COLUMNS)
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(60);

  if (error) throw error;
  return (data ?? []) as ShortAd[];
}

/** An empty target means "everyone"; a set one must match the viewer's own profile. */
function matchesViewer(ad: ShortAd, continent: string | null, country: string | null): boolean {
  if (ad.target_continent && ad.target_continent !== continent) return false;
  if (ad.target_country && ad.target_country !== country) return false;
  return true;
}

/**
 * The ads eligible for this viewer, already geo-filtered.
 *
 * Never throws into the feed: an ad inventory that fails to load must leave the Shorts
 * themselves playing, so the query's error state is deliberately collapsed to "no ads".
 */
export function useShortsAds(): ShortAd[] {
  const { profile } = useAuth();
  const continent: string | null = profile?.continent ?? null;
  const country: string | null = profile?.country ?? null;

  const { data } = useQuery({
    queryKey: ['shorts-ads'],
    queryFn: fetchShortsAds,
    staleTime: QUERY_TIMING.standardStaleTime,
    retry: false,
  });

  return useMemo(
    () => (data ?? []).filter((ad) => matchesViewer(ad, continent, country)),
    [data, continent, country]
  );
}

/**
 * Which ad, if any, belongs on the card at `index`.
 *
 * Deterministic in the index rather than random, so a card keeps the same ad across
 * re-renders and a scroll back up shows what was there before.
 */
export function shortAdForIndex(ads: ShortAd[], index: number): ShortAd | undefined {
  if (ads.length === 0) return undefined;
  if (index % SHORT_AD_DISPLAY.everyNthShort !== 0) return undefined;
  return ads[Math.floor(index / SHORT_AD_DISPLAY.everyNthShort) % ads.length];
}

/**
 * Related ads for the detail page's sidebar.
 *
 * Ranked entirely on the client from one small query, rather than through an RPC: the
 * whole live inventory is a few dozen rows an admin wrote, every column here is already
 * readable, and keeping the scoring in TypeScript makes it directly testable.
 */
export function useRelatedAds(current: ShortAd | null | undefined, limit = 6): ShortAd[] {
  const { data } = useQuery({
    queryKey: ['advertisements-active'],
    queryFn: fetchActiveAds,
    enabled: !!current,
    staleTime: QUERY_TIMING.standardStaleTime,
    retry: false,
  });

  return useMemo(
    () => (current && data ? rankRelatedAds(current, data, limit) : []),
    [current, data, limit]
  );
}
