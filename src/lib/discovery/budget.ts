/**
 * Step 4, first half: HOW MUCH discovery this reader gets right now.
 *
 * One number drives everything else — the share of the feed that may come from accounts the
 * reader does not follow. The baseline is the published industry figure (15–20 % of what
 * people see in a large social feed comes from recommendations); the rules below move it
 * inside a band, and nothing outside this file decides cadence.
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

/** The band. The base is the middle of Meta's published 15–20 %. */
export const DISCOVERY_SHARE_BASE = 0.17;
export const DISCOVERY_SHARE_MIN = 0.06;
export const DISCOVERY_SHARE_MAX = 0.35;

/**
 * What a reader who has turned personalization off gets: a fixed, modest share with no
 * behavioural terms at all. Discovery is how a new account finds anything, so it does not
 * go to zero — but nothing about this reader's behaviour is allowed to move it.
 */
export const DISCOVERY_SHARE_NEUTRAL = 0.15;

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
   * One block per 1/share items, so the gap is what is left after the block itself — with a
   * FLOOR of four. The model's own figure is "1 a cada 5-6 posts"; without the floor the top of
   * the band puts a block after every third item, which reads as a feed of suggestions with
   * posts in between rather than the other way round. The band still does its work through
   * maxBlocks and the per-kind caps.
   */
  const minGap = clamp(Math.round(1 / targetShare) - 1, 4, 14);
  const maxBlocks = clamp(Math.ceil(targetShare * VIEW_ITEMS), 2, 10);
  const caps: Record<DiscoveryKind, number> = {
    people: Math.max(1, Math.round(maxBlocks * 0.4)),
    stories: Math.max(1, Math.round(maxBlocks * 0.3)),
    communities: Math.max(1, Math.round(maxBlocks * 0.3)),
    // The strip is a sampler (ViralShortsRow: six posters and "Ver mais"). A second one only
    // at the top of the band, and never more: the Shorts page is one tap away.
    shorts: targetShare >= 0.24 ? 2 : 1,
  };
  // Generous cadence, short wait; cautious cadence, long wait. Same 2–20 minute range the
  // per-surface policies used before this engine existed.
  const cooldownMinutes = clamp(Math.round(2 + (DISCOVERY_SHARE_MAX - targetShare) * 60), 2, 25);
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
 *   network     — few people followed means the followed inventory cannot fill a feed.
 *   inventory   — what the loaded pages actually hold, measured. The strongest signal there
 *                 is: a feed with nothing from friends in it has to be filled with something.
 *   session     — a long scroll has already consumed the fresh followed content.
 *   learning    — the 7-day record: clicks on suggestions push up, dismissals push down.
 *   this visit  — a dismissal a second ago outweighs last week's average.
 *   acted today — they already followed or joined today: the ask can ease off.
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

  // ── Network size ───────────────────────────────────────────────────────────────────────
  if (profile.accompanying !== null || profile.communities !== null) {
    const network = (profile.accompanying ?? 0) + (profile.communities ?? 0);
    if (network <= 2) add(0.12, 'network_empty');
    else if (network <= 9) add(0.06, 'network_small');
    else if (network >= 60) add(-0.04, 'network_large');
  }

  // ── Inventory ──────────────────────────────────────────────────────────────────────────
  const loaded = inventory.followed + inventory.discovery;
  if (loaded >= INVENTORY_MIN_SAMPLE) {
    const followedRatio = inventory.followed / loaded;
    if (followedRatio <= 0.05) add(0.08, 'inventory_empty');
    else if (followedRatio >= 0.5) add(-0.07, 'inventory_rich');
    if (inventory.exhausted) add(0.05, 'inventory_exhausted');
  }

  // ── This session's depth ───────────────────────────────────────────────────────────────
  if (session.depth >= 45) add(0.06, 'long_session');
  else if (session.depth >= 20) add(0.03, 'session');

  // ── The 7-day learning window ──────────────────────────────────────────────────────────
  if (profile.exposures !== null && profile.exposures >= LEARNING_MIN_EXPOSURES && profile.positives !== null) {
    const rate = profile.positives / profile.exposures;
    if (rate >= 0.12) add(0.06, 'discovery_engaged');
    else if (rate <= 0.02) add(-0.05, 'discovery_ignored');
  }
  if (profile.negatives !== null) {
    if (profile.negatives >= 8) add(-0.14, 'negative_feedback_strong');
    else if (profile.negatives >= 3) add(-0.08, 'negative_feedback');
  }

  // ── This visit ─────────────────────────────────────────────────────────────────────────
  // What someone just did outweighs their weekly average, and a dismissal is the clearest
  // instruction this engine ever receives.
  if (session.dismissals > 0) add(Math.max(-0.12, session.dismissals * -0.05), 'dismissed_now');
  if (session.engagements > 0) add(Math.min(0.08, session.engagements * 0.04), 'engaged_now');

  // ── Already acted today ────────────────────────────────────────────────────────────────
  if (profile.addedToday !== null || profile.joinedToday !== null) {
    const acted = (profile.addedToday ?? 0) + (profile.joinedToday ?? 0);
    if (acted >= 5) add(-0.05, 'acted_today');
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
