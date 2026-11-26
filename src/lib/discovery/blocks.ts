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

import { DISCOVERY_KINDS, type DiscoveryAvailability, type DiscoveryBudget, type DiscoveryKind } from './types';

/** Never the first two items: the feed opens with the feed, not with a suggestion. */
export const FIRST_BLOCK_POSITION = 2;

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
}

/**
 * `seed` only rotates which kind gets the first free slot, so two readers with the same
 * budget do not see the same order of rails. It never changes WHETHER a slot exists.
 */
export function createBlockPlanner(budget: DiscoveryBudget, seed: number): BlockPlanner {
  let current = budget;
  const decided = new Map<number, DiscoveryKind | null>();
  const counts = new Map<DiscoveryKind, number>();
  let lastPlaced = -Infinity;
  let total = 0;

  const placedOf = (kind: DiscoveryKind) => counts.get(kind) ?? 0;

  return {
    placedOf,
    placed: () => total,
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
          total += 1;
        }
        return kind;
      };

      if (position < FIRST_BLOCK_POSITION) return commit(null);
      if (total >= current.maxBlocks) return commit(null);
      if (position - lastPlaced <= current.minGap) return commit(null);
      // A rail glued to a sponsored card reads as more advertising. The ads plan owns its
      // slots (lib/ads/feedPlan.ts); the mix works around them.
      if (ctx.occupied?.(position)) return commit(null);

      // People first when the budget still has room — user recommendations are the aggressive
      // surface. Other kinds rotate among the leftover slots so one kind never eats everything.
      const tryKind = (kind: DiscoveryKind) => {
        if ((ctx.available[kind] ?? 0) <= 0) return false;
        if (placedOf(kind) >= current.caps[kind]) return false;
        return true;
      };
      if (tryKind('people')) return commit('people');
      const offset = Math.abs(seed + total) % DISCOVERY_KINDS.length;
      for (let step = 0; step < DISCOVERY_KINDS.length; step += 1) {
        const kind = DISCOVERY_KINDS[(offset + step) % DISCOVERY_KINDS.length];
        if (kind === 'people') continue;
        if (!tryKind(kind)) continue;
        return commit(kind);
      }
      // Still waiting on rail fetches: leave the slot undecided so people can land on page one.
      if (ctx.pending) return null;
      return commit(null);
    },
  };
}
