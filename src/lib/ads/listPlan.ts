/**
 * Sponsored slots in a scrolling list or grid (HIMMIH Ads delivery v2) — the part the Feed and the
 * Explore grid share. Pure: no React, no network.
 *
 * Slots fall every `spacingMin`–`spacingMax` items, never first, at positions drawn from the
 * delivery session's seed (so they stay put as more pages load), and a slot's CONTEXT is the text
 * of the items right around it — three before and one after.
 */

import { detectAdContexts } from './contexts';
import { chooseAdForSlot, deliverySession, slotPositions } from './delivery';
import { readAdDayCounts, readHiddenAds } from './readerState';
import type { AdInventory, AdMatchReason, AdPlacement, AdSlotChoice, AdUnit, AdViewer } from './types';

export interface ListAdPlan {
  /** The ad that follows the `realCount`-th item (1-based), if a slot falls there. */
  adAt(realCount: number): AdSlotChoice | undefined;
}

export const EMPTY_LIST_AD_PLAN: ListAdPlan = Object.freeze({ adAt: () => undefined });

const CONTEXT_BEFORE = 3;
const CONTEXT_AFTER = 1;

export interface ListAdPlanInput<T> {
  inventory: AdInventory | null;
  viewer: AdViewer | null;
  items: readonly T[];
  now: number;
  placement: AdPlacement;
  /** One list of slots per surface — the delivery session keys every slot by it. */
  surfaceKey: string;
  spacingMin: number;
  spacingMax: number;
  /** Mixed into the session seed, so two surfaces do not put their ads at the same positions. */
  seedSalt: number;
  /** The visible text of one item, for its slot's context. */
  textOf: (item: T) => string;
  /** A surface's own test on top of targeting (delivery.ts SlotRequest.relevance). */
  relevance?: (unit: AdUnit, reasons: AdMatchReason[]) => AdMatchReason[] | null;
}

export function buildListAdPlan<T>(input: ListAdPlanInput<T>): ListAdPlan {
  const { inventory, viewer, items, now, placement, surfaceKey, spacingMin, spacingMax, seedSalt, textOf, relevance } = input;
  if (!inventory || !viewer || inventory.units.length === 0 || items.length === 0) return EMPTY_LIST_AD_PLAN;
  if (!inventory.units.some((unit) => unit.placements.includes(placement))) return EMPTY_LIST_AD_PLAN;
  const session = deliverySession(viewer.userId, now);
  const positions = slotPositions(spacingMin, spacingMax, session.seed ^ seedSalt, items.length);
  const slotByPosition = new Map(positions.map((position, index) => [position, index]));
  const allowedContexts = inventory.config.contexts.length > 0 ? new Set(inventory.config.contexts.map((c) => c.code)) : undefined;
  const decided = new Map<number, AdSlotChoice | undefined>();

  return {
    adAt(realCount: number) {
      if (decided.has(realCount)) return decided.get(realCount);
      const slotIndex = slotByPosition.get(realCount);
      let choice: AdSlotChoice | undefined;
      if (slotIndex !== undefined) {
        const around = items.slice(Math.max(0, realCount - CONTEXT_BEFORE), realCount + CONTEXT_AFTER);
        const text = around.map(textOf).join(' ');
        choice = chooseAdForSlot(session, {
          inventory,
          viewer,
          placement,
          surfaceKey,
          slotIndex,
          surface: { contexts: detectAdContexts(text, allowedContexts) },
          hidden: readHiddenAds(viewer.userId),
          counts: readAdDayCounts(viewer.userId, now),
          now,
          relevance,
        }) ?? undefined;
      }
      decided.set(realCount, choice);
      return choice;
    },
  };
}
