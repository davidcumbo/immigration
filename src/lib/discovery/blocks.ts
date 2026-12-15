/**
 * Step 4, second half: WHERE the discovery blocks land.
 *
 * The old rule was arithmetic — people rails at post 3, 13, 23…, community rails at 8, 18,
 * 28…, one Shorts strip at a random early slot. It was predictable in both senses: the reader
 * learned where the rails were, and the cadence could not answer "this person follows nobody"
 * or "this person has dismissed four suggestions today".
 *
 * This decides per position instead, from the budget: a block may land once the gap since the
 * last one is spent, while the per-kind caps and the overall cap hold, and never on a position
 * that already carries a sponsored card.
 *
 * First landing is session-stable and VARIABLE (owner 2026-11-26): sometimes right after the
 * first post, sometimes after ~20 posts, sometimes after ~50 — chosen from the seed and how
 * heavy this reader's discovery budget is. Switching kind is also variable: sometimes people /
 * communities / stories / Shorts may follow each other at the normal gap, sometimes the mix
 * asks for a wider pause — driven by the reader's share, not a hard ban.
 *
 * ONE DECISION PER POSITION, FOREVER (the stability rule, lib/homeFeed.ts). A position is
 * decided the first time it is asked about — including when the answer is "nothing", because a
 * rail whose data arrives late must appear BELOW the reader rather than pushing the post they
 * are reading down the screen. Asking twice returns the same answer, so React may render as
 * often as it likes, and a budget that grows mid-scroll only affects positions nobody has seen.
 *
 * Exception: while `pending` is true (people/community queries still in flight), a miss is
 * NOT committed. Committing null on the first paint while rails were still loading locked the
 * whole first page empty forever — and with feed laps, no new positions ever arrived.
 */

import { DISCOVERY_SHARE_BASE, DISCOVERY_SHARE_NEUTRAL } from './budget';
import { DISCOVERY_KINDS, type DiscoveryAvailability, type DiscoveryBudget, type DiscoveryKind } from './types';

/**
 * Legacy floor used by older call sites. The live planner uses `firstOffsetFor` so a session
 * may open on a rail or wait until deep scroll.
 */
export const FIRST_BLOCK_POSITION = 2;

/** Session-stable candidates for the first discovery landing (0 = after the first feed item). */
export const FIRST_OFFSET_EARLY = [0, 1, 3, 8, 15] as const;
export const FIRST_OFFSET_MID = [3, 8, 15, 20, 28] as const;
export const FIRST_OFFSET_LATE = [15, 20, 28, 35, 50] as const;

/** Wider pause used when this switch is not allowed to follow at the normal gap. */
export const SUGGESTION_KIND_GAP = 8;

/**
 * Sometimes different kinds may follow each other; sometimes they need a wider pause.
 * Heavier discovery budgets follow more often; the roll is stable per (seed, placement index).
 */
export function mayFollowAtNormalGap(seed: number, total: number, budget: DiscoveryBudget): boolean {
  const chance = Math.max(2, Math.min(8, Math.round(budget.targetShare * 12)));
  const roll = Math.abs(seed * 13 + total * 19) % 10;
  return roll < chance;
}

/**
 * When the mix does not allow a follow, switching kind needs a wider post gap than repeating
 * the same kind. Same kind always uses the normal gap.
 */
function kindSwitchConflict(
  last: DiscoveryKind | null,
  next: DiscoveryKind,
  position: number,
  lastPlaced: number,
  needGap: number,
  allowFollow: boolean,
): boolean {
  if (!last || last === next || allowFollow) return false;
  return position - lastPlaced <= Math.max(needGap * 2, SUGGESTION_KIND_GAP);
}

export interface BlockContext {
  /** How many of each kind are loaded and still unplaced. */
  available: DiscoveryAvailability;
  /** Positions that already carry something of their own (a sponsored card). */
  occupied?: (position: number) => boolean;
  /**
   * Rails that may still grow (suggestion queries in flight). A miss must not be locked yet —
   * return null without committing so the same position can place a rail when data arrives.
   */
  pending?: boolean;
}

export interface BlockPlanner {
  /** The block that follows the item at `position` (0-based), or null. Idempotent. */
  blockAt(position: number, ctx: BlockContext): DiscoveryKind | null;
  /** A richer or poorer budget, applied to positions not yet decided. */
  setBudget(next: DiscoveryBudget): void;
  /** For tests and for the Shorts strip, which needs to know it is the second one. */
  placedOf(kind: DiscoveryKind): number;
  placed(): number;
  /** First position that may take a discovery block this session. */
  firstOffset(): number;
}

/**
 * Where the first rail may land. Heavy discovery budgets lean early (including position 0);
 * followed-rich / neutral budgets lean later (20 / 35 / 50). Stable for a given seed + share.
 */
export function firstOffsetFor(seed: number, budget: DiscoveryBudget): number {
  // people_push alone is BASE+0.06 (0.38). The old 0.4 cut left that band in MID, so
  // "aggressive" people rails often opened after post 15–28 and looked absent (owner
  // 2026-12-15). Anything at/above the discovery base opens early.
  const band = budget.targetShare >= DISCOVERY_SHARE_BASE
    ? FIRST_OFFSET_EARLY
    : budget.targetShare > DISCOVERY_SHARE_NEUTRAL
      ? FIRST_OFFSET_MID
      : FIRST_OFFSET_LATE;
  return band[Math.abs(seed) % band.length]!;
}

/**
 * Extra posts between blocks, session-stable per placement index — spacing is not a fixed
 * metronome (sometimes near minGap, sometimes stretched toward a wider pause).
 */
function gapFor(seed: number, total: number, minGap: number): number {
  const stretch = Math.abs(seed * 17 + total * 31) % 4;
  // 0 → minGap, 1 → minGap+2, 2 → minGap+4, 3 → minGap+10
  return minGap + stretch * 2 + (stretch === 3 ? 4 : 0);
}

/**
 * Weighted kind order for this slot. People stay aggressive (double weight) but no longer
 * monopolise every free slot — stories / shorts / communities / topics still rotate in.
 * Topics stay single-weight so membership and affinity ranking decide WHICH theme, while
 * the planner's gaps decide WHERE it lands between posts.
 */
function kindOrder(seed: number, total: number): DiscoveryKind[] {
  const offset = Math.abs(seed + total * 3) % DISCOVERY_KINDS.length;
  const rotated: DiscoveryKind[] = [];
  for (let step = 0; step < DISCOVERY_KINDS.length; step += 1) {
    rotated.push(DISCOVERY_KINDS[(offset + step) % DISCOVERY_KINDS.length]!);
  }
  const weighted: DiscoveryKind[] = [];
  for (const kind of rotated) {
    weighted.push(kind);
    if (kind === 'people') weighted.push(kind);
  }
  return weighted;
}

/**
 * `seed` rotates first offset, gap stretch and which kind wins, so two readers with the same
 * budget do not see the same layout. It never changes WHETHER a slot exists once the gap and
 * caps allow one.
 */
export function createBlockPlanner(budget: DiscoveryBudget, seed: number): BlockPlanner {
  let current = budget;
  const decided = new Map<number, DiscoveryKind | null>();
  const counts = new Map<DiscoveryKind, number>();
  let lastPlaced = -Infinity;
  let lastKind: DiscoveryKind | null = null;
  let total = 0;
  // Fixed for the planner's life so a mid-scroll budget change cannot yank a late first rail
  // up into positions the reader already scrolled past empty.
  const opening = firstOffsetFor(seed, budget);

  const placedOf = (kind: DiscoveryKind) => counts.get(kind) ?? 0;

  return {
    placedOf,
    placed: () => total,
    firstOffset: () => opening,
    setBudget(next) {
      current = next;
    },
    blockAt(position, ctx) {
      const remembered = decided.get(position);
      if (remembered !== undefined) return remembered;

      const commit = (kind: DiscoveryKind | null) => {
        decided.set(position, kind);
        if (kind) {
          counts.set(kind, placedOf(kind) + 1);
          lastPlaced = position;
          lastKind = kind;
          total += 1;
        }
        return kind;
      };

      if (position < opening) return commit(null);
      if (total >= current.maxBlocks) return commit(null);
      const needGap = gapFor(seed, total, current.minGap);
      if (Number.isFinite(lastPlaced) && position - lastPlaced <= needGap) return commit(null);
      // A rail glued to a sponsored card reads as more advertising. The ads plan owns its
      // slots (lib/ads/feedPlan.ts); the mix works around them.
      if (ctx.occupied?.(position)) return commit(null);

      const allowFollow = mayFollowAtNormalGap(seed, total, current);
      const tryKind = (kind: DiscoveryKind) => {
        if (kindSwitchConflict(lastKind, kind, position, lastPlaced, needGap, allowFollow)) return false;
        if ((ctx.available[kind] ?? 0) <= 0) return false;
        if (placedOf(kind) >= current.caps[kind]) return false;
        return true;
      };

      for (const kind of kindOrder(seed, total)) {
        if (!tryKind(kind)) continue;
        return commit(kind);
      }
      // Still waiting on rail fetches: leave the slot undecided so people can land early.
      if (ctx.pending) return null;
      return commit(null);
    },
  };
}
