import { PEOPLE_PER_RAIL, type SuggestedPerson } from './peopleSuggestions';
import { COMMUNITIES_PER_RAIL, type SuggestedCommunity } from './communitySuggestions';
import type { DiscoveryBudget } from './discovery/types';
import type { ShortFeedItem } from './shortsClient';
import type { AdSlotChoice } from './ads/types';
export type ShortSuggestionKind = 'people' | 'communities';
export interface ShortSuggestionPlacement { kind: ShortSuggestionKind; afterKey: string; ids: string[] }
// One member per kind, so a check on `kind` narrows to exactly one shape.
export type ShortsTimelineEntry =
  | { kind: 'short'; key: string; shortIndex: number; short: ShortFeedItem }
  | { kind: 'people'; key: string; shortIndex: number; ids: string[] }
  | { kind: 'communities'; key: string; shortIndex: number; ids: string[] }
  /** A sponsored Short (HIMMIH Ads, placement SHORTS), planned by lib/sponsoredShorts.ts. */
  | { kind: 'ad'; key: string; shortIndex: number; choice: AdSlotChoice };
/** A sponsored Short after the Short whose key is `afterKey`; once placed it never moves. */
export interface ShortAdPlacement { afterKey: string; choice: AdSlotChoice }
/** Each Short's key in the timeline: its id and which occurrence of it (the feed loops). */
export function shortKeys(items: readonly ShortFeedItem[]) {
  const occurrences = new Map<string, number>();
  return items.map(item => { const count = occurrences.get(item.id) ?? 0; occurrences.set(item.id, count + 1); return 'short:' + item.id + ':' + count; });
}
// Append only ahead of the viewer. Existing slots survive follow/join/dismiss and
// asynchronous ranking updates, without moving the video being watched.
//
// How many rails and how far apart is the discovery budget's answer, the same one that places
// suggested posts, story rows and the Shorts strip in the Home Feed (lib/discovery/): its cap
// for this kind, and its gap — one rail per `minGap + 1` Shorts, never in the first few.
function plan(previous: ShortSuggestionPlacement[], items: readonly ShortFeedItem[], entities: readonly { id: string }[], activeShortIndex: number, kind: ShortSuggestionKind, budget: DiscoveryBudget, perRail: number) {
  const keys = shortKeys(items), own = previous.filter(slot => slot.kind === kind);
  const used = new Set(own.flatMap(slot => slot.ids));
  const available = entities.filter(entity => !used.has(entity.id));
  const maxRails = budget.caps[kind], gap = budget.minGap + 1;
  const next = [...previous]; let count = own.length;
  for (let index = Math.max(0, activeShortIndex); index < items.length - 1 && count < maxRails; index++) {
    // The lead is the gap itself: the viewer never swipes straight from the Short they are
    // watching into a rail, and a fresh feed shows its first one after `gap` Shorts.
    if (index + 1 < activeShortIndex + gap || !available.length) continue;
    // Twice the gap from a rail of the SAME kind, one gap from any other: that is what makes
    // people and communities alternate instead of one kind taking every early slot.
    if (next.some(slot => {
      const position = keys.indexOf(slot.afterKey);
      return position >= 0 && Math.abs(position - index) < (slot.kind === kind ? gap * 2 : gap);
    })) continue;
    next.push({ kind, afterKey: keys[index], ids: available.splice(0, perRail).map(entity => entity.id) }); count++;
  }
  return next.length === previous.length ? previous : next;
}
export function planShortSuggestions(previous: ShortSuggestionPlacement[], items: readonly ShortFeedItem[], people: readonly SuggestedPerson[], activeShortIndex: number, budget: DiscoveryBudget) {
  return plan(previous, items, people, activeShortIndex, 'people', budget, PEOPLE_PER_RAIL);
}
export function planShortCommunitySuggestions(previous: ShortSuggestionPlacement[], items: readonly ShortFeedItem[], communities: readonly SuggestedCommunity[], activeShortIndex: number, budget: DiscoveryBudget) {
  return plan(previous, items, communities, activeShortIndex, 'communities', budget, COMMUNITIES_PER_RAIL);
}
export function buildShortsTimeline(
  items: readonly ShortFeedItem[],
  placements: readonly ShortSuggestionPlacement[],
  ads: readonly ShortAdPlacement[] = [],
): ShortsTimelineEntry[] {
  const keys = shortKeys(items), byKey = new Map(placements.map(slot => [slot.afterKey, slot]));
  const adByKey = new Map(ads.map(ad => [ad.afterKey, ad]));
  return items.flatMap((short, shortIndex): ShortsTimelineEntry[] => {
    const key = keys[shortIndex], slot = byKey.get(key), ad = adByKey.get(key);
    const out: ShortsTimelineEntry[] = [{ kind: 'short', key, shortIndex, short }];
    if (slot) out.push(slot.kind === 'people'
      ? { kind: 'people', key: 'people:' + key, shortIndex, ids: slot.ids }
      : { kind: 'communities', key: 'communities:' + key, shortIndex, ids: slot.ids });
    // One card between two Shorts, never two: a rail placed on the same Short wins the slot.
    if (ad && !slot) out.push({ kind: 'ad', key: 'ad:' + key, shortIndex, choice: ad.choice });
    return out;
  });
}
