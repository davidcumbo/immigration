/**
 * Panfilo ads — a sponsored partner after a completed answer in Panfilo's chats (HIMMIH Ads
 * delivery v2, placement PANFILO_SPONSORED; the rules are in ads/panfiloPlan.ts).
 *
 * The chat decides what a completed answer is (written to the end, nothing asked of the reader in
 * it) and passes those answers in order; this hook never sees the AI's prompt and adds nothing to it.
 */

import { useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { releaseUnseenSlots } from './ads/delivery';
import { useAdInventory } from './ads/inventory';
import { useAdViewer } from './ads/viewer';
import { buildPanfiloAdPlan, EMPTY_PANFILO_AD_PLAN, type PanfiloAdPlan, type PanfiloAnswer } from './ads/panfiloPlan';

export type { PanfiloAnswer };
export { panfiloAnswersFrom } from './ads/panfiloPlan';

export function usePanfiloAds(options: {
  enabled: boolean;
  surfaceKey: 'PANFILO:discovery' | 'PANFILO:prep';
  answers: readonly PanfiloAnswer[];
}): PanfiloAdPlan {
  const { enabled, surfaceKey, answers } = options;
  const { session } = useAuth();
  const active = enabled && !!session;
  const { inventory } = useAdInventory(active);
  const viewer = useAdViewer(active);
  // Leaving the chat lets go of the cards the reader never reached (delivery.ts).
  useEffect(() => (active ? () => releaseUnseenSlots(surfaceKey) : undefined), [active, surfaceKey]);

  return useMemo(
    () => (active ? buildPanfiloAdPlan({ inventory, viewer, answers, now: Date.now(), surfaceKey }) : EMPTY_PANFILO_AD_PLAN),
    [active, inventory, viewer, answers, surfaceKey],
  );
}
