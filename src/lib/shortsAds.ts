/**
 * The LEGACY ads data layer (the `advertisements` table): what is left of it serves the old
 * ads' detail page (AdDetailPage, fetchShortAdById + useRelatedAds). The cover ads of the profile
 * and group pages are gone (the owner, 2026-10-17), and so is the sponsored card that used
 * to sit over a playing Short: ads in Shorts are HIMMIH Ads now, full-screen sponsored
 * Shorts (lib/sponsoredShorts.ts, components/ads/ShortAdSlide.tsx).
 *
 * The relatedness RANKING lives in `adsRelevance.ts`, kept free of React and Supabase so it can
 * be unit-tested on its own.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { QUERY_TIMING } from './queryPolicy';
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
