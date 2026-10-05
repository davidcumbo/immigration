/**
 * Explore ads — a sponsored tile in the Search page's Explore grid (HIMMIH Ads delivery v2,
 * placement EXPLORE). Same engine as the Feed (ads/listPlan.ts): slots every
 * `feed_spacing_min`–`feed_spacing_max` tiles (never in the first rows), a slot's context taken
 * from the captions of the Shorts around it, the auction choosing between eligible ads.
 *
 * Only the Explore state of Search asks for it — /videos mounts the same grid without ads.
 */

import { useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { releaseUnseenSlots } from './ads/delivery';
import { useAdInventory } from './ads/inventory';
import { useAdViewer } from './ads/viewer';
import { buildListAdPlan, EMPTY_LIST_AD_PLAN, type ListAdPlan } from './ads/listPlan';

/** Mixed into the delivery session's seed, so Explore's slots do not mirror the Feed's. */
const EXPLORE_SEED_SALT = 0x45585052;

export function useExploreAds(options: {
  enabled: boolean;
  items: ReadonlyArray<{ caption?: string | null }>;
}): ListAdPlan {
  const { enabled, items } = options;
  const { session } = useAuth();
  const active = enabled && !!session;
  const { inventory } = useAdInventory(active);
  const viewer = useAdViewer(active);
  // Leaving Explore lets go of the slots the reader never scrolled to (delivery.ts).
  useEffect(() => (active ? () => releaseUnseenSlots('EXPLORE') : undefined), [active]);

  return useMemo(
    () => (active
      ? buildListAdPlan({
        inventory,
        viewer,
        items,
        now: Date.now(),
        placement: 'EXPLORE',
        surfaceKey: 'EXPLORE',
        spacingMin: inventory?.config.feedSpacingMin ?? 8,
        spacingMax: inventory?.config.feedSpacingMax ?? 12,
        seedSalt: EXPLORE_SEED_SALT,
        textOf: (item) => item.caption ?? '',
      })
      : EMPTY_LIST_AD_PLAN),
    [active, inventory, viewer, items],
  );
}
