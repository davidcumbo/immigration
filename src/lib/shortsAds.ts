/**
 * The LEGACY ads data layer (the `advertisements` table): what is left of it serves the old
 * ads' detail page (AdDetailPage, fetchShortAdById + useRelatedAds) and the cover slides of the
 * profile and group pages (useCoverAds). The sponsored card that used
 * to sit over a playing Short is gone: ads in Shorts are HIMMIH Ads now, full-screen sponsored
 * Shorts (lib/sponsoredShorts.ts, components/ads/ShortAdSlide.tsx).
 *
 * The relatedness RANKING lives in `adsRelevance.ts`, kept free of React and Supabase so it can
 * be unit-tested on its own.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { QUERY_TIMING } from './queryPolicy';
import { publicContentQueryOptions } from './queryOptions';
import { queryKeys } from './queryKeys';
import { rankRelatedAds } from './adsRelevance';
import type { Advertisement } from './adsRelevance';

/** The shape every ad surface reads. Defined with the ranking, re-exported here. */
export type ShortAd = Advertisement;
export type { Advertisement };

/** Columns are listed explicitly: `advertisements` is column-granted, not table-granted. */
const AD_COLUMNS =
  'id, type, title, content, image_url, link_url, code_ref, cta_label, display_seconds, placement, target_continent, target_country, target_group_id, created_at';

/** A single legacy ad, for its detail page. */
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

/** A cover slide's ad: what it draws, its targeting, and until when it runs. */
export type CoverAd = ShortAd & { expires_at: string };

/** Every running cover ad — one shared answer for every screen and every target (public rows). */
export async function fetchCoverAds(): Promise<CoverAd[]> {
  const { data, error } = await supabase
    .from('advertisements')
    .select(`${AD_COLUMNS}, expires_at`)
    .eq('placement', 'cover')
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString());

  if (error) throw error;
  return (data ?? []) as CoverAd[];
}

/** Where a cover is shown: the continent and country its ads are targeted against. */
export interface CoverAdTarget {
  continent: string | null;
  country: string | null;
}

const EMPTY_COVER_ADS: CoverAd[] = [];

/**
 * The cover ads for one place, for the profile page (the profile's own place) and the group page
 * (the viewer's). One request however many screens and places ask — the list is the same for all
 * of them and is cut down here — and none before there is a place (null). An ad is dropped the
 * moment its `expires_at` passes, even from a list that was fetched before: re-checked at every
 * render, and the same array back while nothing has expired, so a slideshow's timer keeps running.
 */
export function useCoverAds(target: CoverAdTarget | null): CoverAd[] {
  // Scalars, not the object: a caller's target is a fresh object on every render.
  const placed = target !== null;
  const continent = target?.continent ?? null;
  const country = target?.country ?? null;
  const { data } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.reference.coverAdvertisements(),
    queryFn: fetchCoverAds,
    enabled: placed,
  });
  const targeted = useMemo(
    () => (!placed || !data
      ? EMPTY_COVER_ADS
      : data.filter((ad) => (!ad.target_continent || ad.target_continent === continent)
        && (!ad.target_country || ad.target_country === country))),
    [data, placed, continent, country],
  );
  const now = Date.now();
  const running = (ad: CoverAd) => Date.parse(ad.expires_at) > now;
  return targeted.every(running) ? targeted : targeted.filter(running);
}
