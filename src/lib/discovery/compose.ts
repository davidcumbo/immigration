/**
 * The Home Feed as the reader sees it, once the discovery mix has had its say.
 *
 * Three steps, in this order:
 *
 *   1. INVENTORY — story rows from accounts the reader does not follow leave the stream and
 *      wait for a discovery slot. The ones they do follow keep their place in the timeline,
 *      where lib/homeFeed.ts put them.
 *   2. THE STREAM — followed posts take the next slot while the suggested quota is spent
 *      (./postMix.ts). With nothing followed to promote this is a no-op.
 *   3. THE BLOCKS — the people rail, the community rail, a held-back story row or the Shorts
 *      strip, wherever ./blocks.ts says a block may go, plus the sponsored cards, which keep
 *      the plan the ads engine already gave them (lib/ads/feedPlan.ts).
 *
 * Pure, and separate from Feed.tsx on purpose: the component draws, and every rule about what
 * it draws is asserted here without a rendering harness.
 */

import type { BlockPlanner } from './blocks';
import type { PostMixer } from './postMix';
import type { FeedItemLike } from './followed';
import type { DiscoveryBudget } from './types';

export interface ComposeMixOptions<Ad> {
  budget: DiscoveryBudget;
  planner: BlockPlanner;
  mixer: PostMixer<any>;
  /** The item comes from an account this reader follows. */
  isFollowed: (item: FeedItemLike) => boolean;
  /**
   * The follow sets have resolved, so followed and suggested can be told apart. While they
   * have not, the feed is composed exactly as it arrived — everything would otherwise read as
   * "from a stranger", which would pull every story row out of the stream and hold it for a
   * slot that may never come.
   */
  classifies: boolean;
  /** Rails that are loaded and may be shown (0 while their cooldown holds, or they are empty). */
  availablePeople: number;
  availableCommunities: number;
  /** Items per rail, so a second rail of a kind knows whether it has anything left to show. */
  peoplePerRail: number;
  communitiesPerRail: number;
  /** The sponsored card for the n-th item, if the ads engine placed one there. */
  adFor: (realCount: number) => Ad | undefined;
}

/** Items the feed draws, with the rails, the held-back story rows and the strip folded in. */
export function composeDiscoveryMix<Ad>(
  items: readonly FeedItemLike[],
  options: ComposeMixOptions<Ad>,
): any[] {
  const { budget, planner, mixer, isFollowed, classifies, adFor } = options;

  const stream: any[] = [];
  const suggestedStories: any[] = [];
  items.forEach((item: any) => {
    if (classifies && item.type === 'turismo_group' && !isFollowed(item)) suggestedStories.push(item);
    else stream.push(item);
  });

  const arranged = mixer.arrange(stream, {
    budget,
    enabled: classifies,
    isMixable: (item: any) => item.type === 'post',
    isDiscovery: (item: any) => !isFollowed(item),
  });

  const out: any[] = [];
  const rails = { people: 0, communities: 0 };
  let storyCursor = 0;
  let strips = 0;

  arranged.forEach((item: any, index: number) => {
    out.push(item);
    const realCount = index + 1;
    const ad = adFor(realCount);
    const kind = planner.blockAt(index, {
      available: {
        people: Math.max(0, options.availablePeople - rails.people * options.peoplePerRail),
        communities: Math.max(0, options.availableCommunities - rails.communities * options.communitiesPerRail),
        stories: suggestedStories.length - storyCursor,
        // ONE strip per feed. ViralShortsRow serves every strip from the same shared query, so
        // a second one would repeat the same six posters — and giving it an exclusion of its
        // own would put another request on the feed's path.
        shorts: strips === 0 ? 1 : 0,
      },
      // A rail glued to a sponsored card reads as more advertising.
      occupied: (position) => Boolean(adFor(position + 1)),
    });

    if (kind === 'people') {
      out.push({ id: `people-slot-${index}`, type: 'people_suggestions', slot: rails.people });
      rails.people += 1;
    } else if (kind === 'communities') {
      out.push({ id: `community-slot-${index}`, type: 'community_suggestions', slot: rails.communities });
      rails.communities += 1;
    } else if (kind === 'stories') {
      const row = suggestedStories[storyCursor];
      storyCursor += 1;
      if (row) out.push(row);
    } else if (kind === 'shorts') {
      out.push({ id: 'viral-shorts-row', type: 'viral_shorts' });
      strips += 1;
    }

    if (ad) out.push({ id: `ad-slot-${index}`, type: 'ad', ad });
  });

  // A feed too short to have reached a discovery slot still gets the strip, as it always has:
  // it is the one place on Home that leads to Shorts at all.
  if (arranged.length > 0 && strips === 0) {
    out.push({ id: 'viral-shorts-row', type: 'viral_shorts' });
  }
  return out;
}
