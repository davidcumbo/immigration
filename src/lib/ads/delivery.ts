/**
 * Choosing which ad goes in which slot (HIMMIH Ads delivery v2) — the part every placement shares.
 *
 * A DELIVERY SESSION is this tab's run of ads for one reader: it holds every slot already decided,
 * so a slot keeps its ad across re-renders and new pages (scrolling back up shows what was there),
 * and it counts what was handed out so the caps hold. It ends when the reader changes or after 30
 * idle minutes — the usual analytics definition of a session.
 *
 * For a new slot:
 *   1. nothing at all during the new-user grace period, or past the session or daily cap;
 *   2. candidates: units on this placement, not hidden by the reader, matching the reader and the
 *      surface (targeting.ts), under their ad set's daily frequency cap;
 *   3. not the ad (or, when possible, the advertiser) of the previous slot on the same surface;
 *   4. the auction (auction.ts): expected value per impression × relevance to this reader × budget
 *      pacing × quality, drawn with weights ∝ score². Seeded per slot, so the choice is reproducible.
 *
 * Ingestion re-checks everything the server can know. What the client decides is only what to
 * SHOW; what is billed is decided there.
 */

import { pickByAuction } from './auction';
import { matchAdUnit, inNewUserGrace } from './targeting';
import { isAdHidden, type AdDayCounts, type HiddenAds } from './readerState';
import type { AdInventory, AdMatchReason, AdPlacement, AdSlotChoice, AdSurfaceContext, AdUnit, AdViewer } from './types';

interface SlotAssignment {
  unitId: string;
  adSetId: string;
  advertiserId: string | null;
  viewed: boolean;
}

export interface DeliverySession {
  userId: string;
  seed: number;
  lastActivity: number;
  slots: Map<string, SlotAssignment>;
}

const SESSION_IDLE_MS = 30 * 60 * 1000;

let current: DeliverySession | null = null;

/** The live session for `userId`, starting a new one on a reader change or after idling. */
export function deliverySession(userId: string, now: number, seed?: number): DeliverySession {
  if (!current || current.userId !== userId || now - current.lastActivity > SESSION_IDLE_MS) {
    current = {
      userId,
      seed: seed ?? Math.floor(Math.random() * 2 ** 31),
      lastActivity: now,
      slots: new Map(),
    };
  }
  current.lastActivity = now;
  return current;
}

/** Tests only: forget the session. */
export function resetDeliverySession(): void {
  current = null;
  displaySlots.clear();
}

/** Marks a slot's ad as actually seen, so it moves from "handed out" to today's counts. */
export function markSlotViewed(slotKey: string): void {
  const slot = current?.slots.get(slotKey);
  if (slot) slot.viewed = true;
}

/**
 * The reader left a surface: its slots whose ad was never seen stop counting against the caps.
 * While the surface is on screen they are "on their way to the screen"; once it is gone they would
 * only keep the next surface from showing an ad, for impressions nobody is going to see. Seen slots
 * stay — they are today's counts, and the session cap counts them.
 */
export function releaseUnseenSlots(surfaceKey: string): void {
  if (!current) return;
  const prefix = `${surfaceKey}#`;
  for (const [key, slot] of current.slots) {
    if (!slot.viewed && key.startsWith(prefix)) current.slots.delete(key);
  }
}

/** mulberry32 — tiny, fast, and good enough to spread ads; never used for anything secret. */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Item counts after which an ad goes: each gap drawn between `min` and `max` items, the first one
 * too — so the very first ad never sits on top of the list and the rhythm is not mechanical.
 */
export function slotPositions(min: number, max: number, seed: number, upTo: number): number[] {
  const low = Math.max(2, Math.floor(min));
  const high = Math.max(low, Math.floor(max));
  const rng = createRng(seed ^ 0x5bd1e995);
  const positions: number[] = [];
  let at = 0;
  while (positions.length < 500) {
    at += low + Math.floor(rng() * (high - low + 1));
    if (at > upTo) break;
    positions.push(at);
  }
  return positions;
}

export interface SlotRequest {
  inventory: AdInventory;
  viewer: AdViewer;
  placement: AdPlacement;
  /** One list of slots per surface ("FEED", "STORIES", "SEARCH:<query>"…). */
  surfaceKey: string;
  slotIndex: number;
  surface: AdSurfaceContext;
  hidden: HiddenAds;
  counts: AdDayCounts;
  now: number;
  /**
   * A surface's own test on top of targeting (Search: the ad must answer the search). Given the
   * reasons an ad matched, it returns the reasons to show — or null when the ad does not belong
   * on this surface at all.
   */
  relevance?: (unit: AdUnit, reasons: AdMatchReason[]) => AdMatchReason[] | null;
  /**
   * Home Stories strip catalogue: show live STORIES creatives while the campaign is active,
   * without burning the shared session/day/frequency caps that Feed and the Stories viewer use
   * for billable delivery. Sticky per slot until the unit leaves inventory eligibility.
   */
  displayOnly?: boolean;
}

/** Sticky strip picks (displayOnly) — not billable session reservations. */
const displaySlots = new Map<string, { unitId: string; advertiserId: string | null }>();

/** The ad for one slot, or null when this slot stays empty. */
export function chooseAdForSlot(session: DeliverySession, request: SlotRequest): AdSlotChoice | null {
  const {
    inventory, viewer, placement, surfaceKey, slotIndex, surface, hidden, counts, now, relevance,
    displayOnly = false,
  } = request;
  const config = inventory.config;
  const slotKey = `${surfaceKey}#${slotIndex}`;

  if (!inventory.preview && inNewUserGrace(viewer, config.newUserGraceDays, now)) return null;

  const eligible = inventory.units.flatMap((unit) => {
    if (isAdHidden(hidden, unit)) return [];
    const match = matchAdUnit(unit, viewer, surface, placement);
    if (!match.eligible) return [];
    const reasons = relevance ? relevance(unit, match.reasons) : match.reasons;
    return reasons ? [{ unit, reasons }] : [];
  });

  if (displayOnly) {
    const existing = displaySlots.get(slotKey);
    if (existing) {
      const kept = eligible.find((candidate) => candidate.unit.id === existing.unitId);
      if (kept) return { ...kept, placement, slotKey, preview: inventory.preview };
      displaySlots.delete(slotKey);
    }
    let candidates = eligible;
    if (candidates.length === 0) return null;
    const previous = displaySlots.get(`${surfaceKey}#${slotIndex - 1}`);
    if (previous) {
      const otherAd = candidates.filter(({ unit }) => unit.id !== previous.unitId);
      if (otherAd.length > 0) candidates = otherAd;
      const otherAdvertiser = candidates.filter(
        ({ unit }) => !previous.advertiserId || unit.advertiser.id !== previous.advertiserId,
      );
      if (otherAdvertiser.length > 0) candidates = otherAdvertiser;
    }
    const rng = createRng(session.seed ^ hashString(slotKey));
    const chosen = pickByAuction(candidates, now, rng());
    if (!chosen) return null;
    displaySlots.set(slotKey, {
      unitId: chosen.unit.id,
      advertiserId: chosen.unit.advertiser.id,
    });
    return { ...chosen, placement, slotKey, preview: inventory.preview };
  }

  // A slot already decided keeps its ad while that ad is still allowed here.
  const existing = session.slots.get(slotKey);
  if (existing) {
    const kept = eligible.find((candidate) => candidate.unit.id === existing.unitId);
    if (kept) return { ...kept, placement, slotKey, preview: inventory.preview };
    session.slots.delete(slotKey);
  }

  // Everything handed out this session but not yet seen still counts against the caps — it is
  // on its way to the screen.
  let pendingTotal = 0;
  const pendingBySet: Record<string, number> = {};
  for (const slot of session.slots.values()) {
    if (slot.viewed) continue;
    pendingTotal += 1;
    pendingBySet[slot.adSetId] = (pendingBySet[slot.adSetId] ?? 0) + 1;
  }
  if (session.slots.size >= config.maxAdsPerSession) return null;
  if (counts.total + pendingTotal >= config.maxAdsPerDay) return null;

  let candidates = eligible.filter(({ unit }) => {
    if (unit.frequencyCapPerDay === null) return true;
    const seen = (counts.bySet[unit.adSetId] ?? 0) + (pendingBySet[unit.adSetId] ?? 0);
    return seen < unit.frequencyCapPerDay;
  });
  if (candidates.length === 0) return null;

  // Not the same ad twice in a row; not the same advertiser twice in a row when there is a choice.
  const previous = session.slots.get(`${surfaceKey}#${slotIndex - 1}`);
  if (previous) {
    const otherAd = candidates.filter(({ unit }) => unit.id !== previous.unitId);
    if (otherAd.length > 0) candidates = otherAd;
    const otherAdvertiser = candidates.filter(({ unit }) => !previous.advertiserId || unit.advertiser.id !== previous.advertiserId);
    if (otherAdvertiser.length > 0) candidates = otherAdvertiser;
  }

  // The auction (auction.ts): expected value × relevance × pacing × quality, drawn by score².
  const rng = createRng(session.seed ^ hashString(slotKey));
  const chosen = pickByAuction(candidates, now, rng());
  if (!chosen) return null;

  session.slots.set(slotKey, {
    unitId: chosen.unit.id,
    adSetId: chosen.unit.adSetId,
    advertiserId: chosen.unit.advertiser.id,
    viewed: false,
  });
  return { ...chosen, placement, slotKey, preview: inventory.preview };
}
