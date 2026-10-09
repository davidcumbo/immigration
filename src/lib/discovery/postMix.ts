/**
 * The stream itself: posts from the people and groups this reader follows come first, and
 * suggested posts fill what is left of the quota.
 *
 * This is the part of the model that is NOT an insert. A suggested post is a post — it sits in
 * the stream, in a slot a post would have occupied anyway. All this does is choose WHICH post
 * takes the next slot: while the discovery share is already met and there is still something
 * from a followed account waiting, the followed one goes first and the suggested one waits its
 * turn. Nothing is dropped; the order changes, and only below what has been drawn.
 *
 * ON A NETWORK THIS SIZE IT IS MOSTLY A NO-OP, BY DESIGN. A reader who follows nobody has no
 * followed posts to promote, the quota is irrelevant, and the feed is served exactly as it
 * arrives. That is the same way the model degrades on a big platform for a new account — the
 * recommendations are not a garnish there either, they are the feed. As the network grows, the
 * same code starts holding suggestions back without a line changing.
 *
 * STABILITY. A slot keeps the item it was first given (`frozen` below), so a budget that moves
 * mid-scroll, a page arriving underneath, or a re-render cannot reorder what is on screen.
 * Only slots nobody has seen yet are open to a new decision.
 */

import type { DiscoveryBudget } from './types';

export interface PostMixOptions<T> {
  budget: DiscoveryBudget;
  /** The item comes from an account this reader does not follow. */
  isDiscovery: (item: T) => boolean;
  /**
   * May be pulled UP into an earlier slot. Everything non-discovery, unless the caller says
   * otherwise — the Home Feed excludes the reader's own posts, because hoisting somebody's old
   * post above everything newer is not what "followed first" is for.
   */
  isPromotable?: (item: T) => boolean;
  /** Only these items take part: everything else keeps its exact place in the stream. */
  isMixable: (item: T) => boolean;
  /** Off for an anonymous reader, and whenever the engine is not in play. */
  enabled: boolean;
}

export interface PostMixer<T> {
  arrange(items: readonly T[], options: PostMixOptions<T>): T[];
  /** For tests: the keys this mixer has committed, slot by slot. */
  committed(): readonly string[];
}

export function createPostMixer<T extends { id: string; type: string }>(): PostMixer<T> {
  /** Slot index (counting mixable slots only) → the key of the item placed in it. */
  const frozen: string[] = [];
  const keyOf = (item: T) => `${item.type}:${item.id}`;

  return {
    committed: () => frozen,
    arrange(items, options) {
      if (items.length === 0) return items as T[];

      const slots: number[] = [];
      const pool: T[] = [];
      items.forEach((item, index) => {
        if (options.isMixable(item)) {
          slots.push(index);
          pool.push(item);
        }
      });
      if (pool.length === 0) return items as T[];

      /**
       * Disabled still COMMITS the arrival order.
       *
       * The follow sets arrive one request after the feed does, so the first screenful is
       * drawn before this can tell followed from suggested. If those slots were left
       * undecided, switching on would re-decide them — and re-order posts the reader is
       * already looking at. Recording what they were given keeps them, and the mix then
       * applies to the slots below, which is the whole contract of this module.
       */
      if (!options.enabled) {
        pool.forEach((item, slot) => {
          if (frozen[slot] === undefined) frozen[slot] = keyOf(item);
        });
        return items as T[];
      }

      const byKey = new Map(pool.map((item) => [keyOf(item), item]));
      const used = new Set<string>();
      const out = items.slice();
      let discoveryPlaced = 0;
      let cursor = 0;

      /** The next item nobody has taken, in the order the feed delivered them. */
      const nextFree = (): T | null => {
        while (cursor < pool.length && used.has(keyOf(pool[cursor]))) cursor += 1;
        return cursor < pool.length ? pool[cursor] : null;
      };

      slots.forEach((slotIndex, slot) => {
        let pick: T | null = null;

        // A slot already decided keeps its item — unless that item is gone (blocked, expired,
        // deleted), in which case the slot is decided again rather than left empty.
        const remembered = frozen[slot];
        if (remembered && !used.has(remembered)) pick = byKey.get(remembered) ?? null;

        if (!pick) {
          const head = nextFree();
          if (!head) return;
          const wouldExceed = (discoveryPlaced + 1) / (slot + 1) > options.budget.targetShare;
          if (options.isDiscovery(head) && wouldExceed) {
            // Promote the next promotable item. When there is none, the quota gives way: an
            // empty slot would be a worse feed than one more suggestion.
            const promotable = options.isPromotable ?? ((item: T) => !options.isDiscovery(item));
            const followed = pool.find((item) => !used.has(keyOf(item)) && promotable(item));
            pick = followed ?? head;
          } else {
            pick = head;
          }
        }

        used.add(keyOf(pick));
        frozen[slot] = keyOf(pick);
        if (options.isDiscovery(pick)) discoveryPlaced += 1;
        out[slotIndex] = pick;
      });

      return out;
    },
  };
}
