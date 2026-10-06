import { PEOPLE_PER_RAIL, peopleSuggestionPolicy, peopleSuggestionSlot, type SuggestedPerson } from './peopleSuggestions';
import { COMMUNITIES_PER_RAIL, communitySuggestionPolicy, communitySuggestionSlot, type SuggestedCommunity } from './communitySuggestions';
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
function plan(previous: ShortSuggestionPlacement[], items: readonly ShortFeedItem[], entities: readonly { id: string }[], activeShortIndex: number, kind: ShortSuggestionKind, maxRails: number, perRail: number, slotAt: (count: number) => number | null) {
  const keys = shortKeys(items), own = previous.filter(slot => slot.kind === kind);
  const used = new Set(own.flatMap(slot => slot.ids));
  const available = entities.filter(entity => !used.has(entity.id));
  const next = [...previous]; let count = own.length;
  for (let index = Math.max(0, activeShortIndex); index < items.length - 1 && count < maxRails; index++) {
    if (slotAt(index + 1) === null || !available.length) continue;
    if (next.some(slot => { const position = keys.indexOf(slot.afterKey); return position >= 0 && Math.abs(position - index) < 5; })) continue;
    next.push({ kind, afterKey: keys[index], ids: available.splice(0, perRail).map(entity => entity.id) }); count++;
  }
  return next.length === previous.length ? previous : next;
}
export function planShortSuggestions(previous: ShortSuggestionPlacement[], items: readonly ShortFeedItem[], people: readonly SuggestedPerson[], activeShortIndex: number, companions: number | null | undefined, addedToday: number | null) {
  return plan(previous, items, people, activeShortIndex, 'people', peopleSuggestionPolicy(companions, addedToday).maxRails, PEOPLE_PER_RAIL, count => peopleSuggestionSlot(count, companions, addedToday));
}
export function planShortCommunitySuggestions(previous: ShortSuggestionPlacement[], items: readonly ShortFeedItem[], communities: readonly SuggestedCommunity[], activeShortIndex: number, joinedCount: number | null, joinedToday: number | null) {
  return plan(previous, items, communities, activeShortIndex, 'communities', communitySuggestionPolicy(joinedCount, joinedToday).maxRails, COMMUNITIES_PER_RAIL, count => communitySuggestionSlot(count, joinedCount, joinedToday));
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
