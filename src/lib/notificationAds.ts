/**
 * Sponsored cards in the Notifications list (HIMMIH Ads delivery v2, placement NOTIFICATIONS).
 * Same engine as Feed/Search: inventory + auction, one IMAGE card near the top when eligible.
 */

import { useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { releaseUnseenSlots } from './ads/delivery';
import { useAdInventory } from './ads/inventory';
import { buildListAdPlan, EMPTY_LIST_AD_PLAN, type ListAdPlan } from './ads/listPlan';
import { useAdViewer } from './ads/viewer';
import type { AdSlotChoice } from './ads/types';

const NOTIFICATIONS_SEED_SALT = 0x4e4f5449;
const SURFACE_KEY = 'NOTIFICATIONS:list';

/** Spacing among notification rows: show at most one sponsored card early in the list. */
const SPACING_MIN = 3;
const SPACING_MAX = 5;

export function useNotificationAds(options: {
  enabled: boolean;
  /** Notification rows already on screen — slots are counted against this length. */
  itemCount: number;
}): AdSlotChoice | null {
  const { enabled, itemCount } = options;
  const { session } = useAuth();
  const active = enabled && !!session && itemCount > 0;
  const { inventory } = useAdInventory(active);
  const viewer = useAdViewer(active);
  useEffect(() => (active ? () => releaseUnseenSlots(SURFACE_KEY) : undefined), [active]);

  const items = useMemo(
    () => Array.from({ length: itemCount }, (_, i) => ({ i })),
    [itemCount],
  );

  const plan: ListAdPlan = useMemo(
    () => (active
      ? buildListAdPlan({
        inventory,
        viewer,
        items,
        now: Date.now(),
        placement: 'NOTIFICATIONS',
        surfaceKey: SURFACE_KEY,
        spacingMin: SPACING_MIN,
        spacingMax: SPACING_MAX,
        seedSalt: NOTIFICATIONS_SEED_SALT,
        textOf: () => '',
        relevance: (unit, reasons) => (unit.image ? reasons : null),
      })
      : EMPTY_LIST_AD_PLAN),
    [active, inventory, viewer, items],
  );

  // Prefer the first slot the engine filled (typically after a few organic rows).
  return useMemo(() => {
    for (let n = 1; n <= itemCount; n++) {
      const choice = plan.adAt(n);
      if (choice) return choice;
    }
    return null;
  }, [plan, itemCount]);
}
