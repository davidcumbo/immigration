/**
 * Step 4, first half: HOW MUCH discovery this reader gets right now.
 *
 * One number drives everything else — the share of the feed that may come from accounts the
 * reader does not follow. People recommendations are the aggressive surface (owner 2026-11-25):
 * the band sits high, people take most of the block budget, and cooldowns stay short.
 *
 * Every rule is an ADDITIVE term with a reason code, so a cadence that feels wrong can be
 * explained by printing `reasons` instead of reading the whole file. An unknown input
 * contributes nothing: `null` is never read as zero, because "the read failed" and "this
 * person follows nobody" would otherwise produce the same, maximal, cadence.
 */

import type {
  DiscoveryBudget,
  DiscoveryInventory,
  DiscoveryKind,
  DiscoveryProfile,
  DiscoverySessionState,
} from './types';

/** Aggressive people push: a large share of every scroll is discovery, mostly people rails. */
export const DISCOVERY_SHARE_BASE = 0.32;
export const DISCOVERY_SHARE_MIN = 0.14;
export const DISCOVERY_SHARE_MAX = 0.55;

/**
 * What a reader who has turned personalization off gets: still discovery-heavy so a new
 * account finds people, but with no behavioural terms.
 */
export const DISCOVERY_SHARE_NEUTRAL = 0.28;

/** Below this many loaded items the inventory says nothing yet — one page of a thin feed. */
const INVENTORY_MIN_SAMPLE = 5;
/** Below this many exposures the 7-day engagement ratio is noise. */
const LEARNING_MIN_EXPOSURES = 10;
/** The view the per-kind caps are sized against: roughly what a long scroll draws. */
const VIEW_ITEMS = 40;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Rounded to 3 decimals so a share is comparable in tests without epsilon arithmetic. */
const round3 = (value: number) => Math.round(value * 1000) / 1000;

function derive(share: number, reasons: string[]): DiscoveryBudget {
  const targetShare = round3(clamp(share, DISCOVERY_SHARE_MIN, DISCOVERY_SHARE_MAX));
  /**
   * Floor of two so aggressive people rails can land every few posts. The band still does its
   * work through maxBlocks and the people-heavy per-kind caps.
   */
  const minGap = clamp(Math.round(1 / targetShare) - 1, 2, 10);
  const maxBlocks = clamp(Math.ceil(targetShare * VIEW_ITEMS), 4, 16);
  const caps: Record<DiscoveryKind, number> = {
    // People own most of the discovery budget — communities / stories / shorts / topics / places share the rest.
    people: Math.max(4, Math.round(maxBlocks * 0.75)),
    stories: Math.max(1, Math.round(maxBlocks * 0.15)),
    communities: Math.max(1, Math.round(maxBlocks * 0.15)),
    // The strip is a sampler (ViralShortsRow: six posters and "Ver mais"). A second one only
    // at the top of the band, and never more: the Shorts page is one tap away.
    shorts: targetShare >= 0.28 ? 2 : 1,
    // Coloured theme cards from group chats — a few per scroll, never more than communities.
    topics: Math.max(1, Math.round(maxBlocks * 0.12)),
    // Visitas country cards — companions / destination / groups; same band as topics.
    places: Math.max(1, Math.round(maxBlocks * 0.12)),
    // Exploradores virais leaderboard — own slot, never glued to a places card.
    explorers: Math.max(1, Math.round(maxBlocks * 0.1)),
    // Event carousels from the home page — discovery slots, never pinned at the top.
    events: Math.max(1, Math.round(maxBlocks * 0.12)),
  };
  // Aggressive cadence → short wait (1–8 minutes).
  const cooldownMinutes = clamp(Math.round(1 + (DISCOVERY_SHARE_MAX - targetShare) * 18), 1, 8);
  return { targetShare, minGap, maxBlocks, caps, cooldownMinutes, reasons };
}

/** The baseline, for a reader whose behaviour must not be used. */
export function neutralDiscoveryBudget(): DiscoveryBudget {
  return derive(DISCOVERY_SHARE_NEUTRAL, ['neutral']);
}

export interface DiscoveryBudgetInput {
  profile: DiscoveryProfile;
  inventory: DiscoveryInventory;
  session: DiscoverySessionState;
  /** False when the reader opted out of personalization, or the engine is off for them. */
  personalized: boolean;
}

/**
 * The mix for this reader, right now.
 *
 * Terms, in the order they are applied:
 *
 *   people_push — always-on boost so user recommendations stay aggressive.
 *   network     — few people followed means the followed inventory cannot fill a feed.
 *   inventory   — what the loaded pages actually hold, measured.
 *   session     — a long scroll has already consumed the fresh followed content.
 *   learning    — the 7-day record: clicks on suggestions push up, dismissals push down.
 *   this visit  — a dismissal a second ago outweighs last week's average.
 *   acted today — they already followed or joined a lot today: the ask eases slightly.
 */
export function discoveryBudget(input: DiscoveryBudgetInput): DiscoveryBudget {
  const { profile, inventory, session, personalized } = input;
  if (!personalized) return neutralDiscoveryBudget();

  let share = DISCOVERY_SHARE_BASE;
  const reasons: string[] = [];
  const add = (delta: number, reason: string) => {
    share += delta;
    reasons.push(reason);
  };

  // Always push people recommendations hard (owner: muito agressivas).
  add(0.06, 'people_push');

  // ── Network size ───────────────────────────────────────────────────────────────────────
  if (profile.accompanying !== null || profile.communities !== null) {
    const network = (profile.accompanying ?? 0) + (profile.communities ?? 0);
    if (network <= 2) add(0.12, 'network_empty');
    else if (network <= 9) add(0.08, 'network_small');
    else if (network >= 60) add(-0.02, 'network_large');
  }

  // ── Inventory ──────────────────────────────────────────────────────────────────────────
  const loaded = inventory.followed + inventory.discovery;
  if (loaded >= INVENTORY_MIN_SAMPLE) {
    const followedRatio = inventory.followed / loaded;
    if (followedRatio <= 0.05) add(0.08, 'inventory_empty');
    else if (followedRatio >= 0.5) add(-0.04, 'inventory_rich');
    if (inventory.exhausted) add(0.05, 'inventory_exhausted');
  }

  // ── This session's depth ───────────────────────────────────────────────────────────────
  if (session.depth >= 45) add(0.06, 'long_session');
  else if (session.depth >= 20) add(0.03, 'session');

  // ── The 7-day learning window ──────────────────────────────────────────────────────────
  if (profile.exposures !== null && profile.exposures >= LEARNING_MIN_EXPOSURES && profile.positives !== null) {
    const rate = profile.positives / profile.exposures;
    if (rate >= 0.12) add(0.06, 'discovery_engaged');
    else if (rate <= 0.02) add(-0.03, 'discovery_ignored');
  }
  if (profile.negatives !== null) {
    if (profile.negatives >= 8) add(-0.08, 'negative_feedback_strong');
    else if (profile.negatives >= 3) add(-0.04, 'negative_feedback');
  }

  // ── This visit ─────────────────────────────────────────────────────────────────────────
  if (session.dismissals > 0) add(Math.max(-0.08, session.dismissals * -0.03), 'dismissed_now');
  if (session.engagements > 0) add(Math.min(0.1, session.engagements * 0.05), 'engaged_now');

  // ── Already acted today ────────────────────────────────────────────────────────────────
  // Only ease off after many accompanies — keep recommending people aggressively otherwise.
  if (profile.addedToday !== null || profile.joinedToday !== null) {
    const acted = (profile.addedToday ?? 0) + (profile.joinedToday ?? 0);
    if (acted >= 10) add(-0.03, 'acted_today');
  }

  return derive(share, reasons);
}

/**
 * The inventory of what is loaded, counted rather than assumed.
 *
 * `exhausted` means the last stretch of the feed held nothing from a followed account: the
 * reader has reached the end of what their own network produced, which is exactly the moment
 * recommendations exist for.
 */
export function measureInventory<T>(
  items: readonly T[],
  isFollowed: (item: T) => boolean,
  isCountable: (item: T) => boolean,
  tail = 10,
): DiscoveryInventory {
  let followed = 0;
  let discovery = 0;
  const countable: T[] = [];
  for (const item of items) {
    if (!isCountable(item)) continue;
    countable.push(item);
    if (isFollowed(item)) followed += 1;
    else discovery += 1;
  }
  const window = countable.slice(-tail);
  const exhausted = window.length >= tail && !window.some(isFollowed);
  return { followed, discovery, exhausted };
}
