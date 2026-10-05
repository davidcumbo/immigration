import { suggestionDay } from './suggestionDay';
import { normalizeUserText } from './textSecurity';
import { safeHref } from './safeUrl';
import type { RecItem, RecResult } from './recommendations/types';

export const COMMUNITY_SUGGESTIONS_LIMIT = 50;
export const COMMUNITIES_PER_RAIL = 6;
export interface CommunitySuggestionsResult extends RecResult { joinedCount: number | null }

export function communitySuggestionPolicy(joinedCount: number | null, joinedToday?: number | null) {
  if (joinedToday != null && Number.isInteger(joinedToday) && joinedToday >= 0) {
    if (joinedToday === 0) return { first: 8, maxRails: 6, cooldownMinutes: 3 };
    if (joinedToday === 1) return { first: 8, maxRails: 4, cooldownMinutes: 5 };
    return { first: 18, maxRails: 3, cooldownMinutes: 15 };
  }
  // A missing daily count must not be interpreted as zero joins.
  const smallNetwork = joinedCount !== null && joinedCount < 3;
  return { first: smallNetwork ? 8 : 18, maxRails: smallNetwork ? 4 : 3, cooldownMinutes: 15 };
}

export function communitySuggestionSlot(postCount: number, joinedCount: number | null, joinedToday?: number | null): number | null {
  // Offset from people rails so every combination keeps at least five posts between blocks.
  const { first, maxRails } = communitySuggestionPolicy(joinedCount, joinedToday);
  const slot = (postCount - first) / 10;
  return Number.isInteger(slot) && slot >= 0 && slot < maxRails ? slot : null;
}

export function normalizeCommunitySuggestions(items: RecItem[]) {
  const seen = new Set<string>();
  return items.flatMap((item) => {
    if (!item.id || seen.has(item.id) || !item.display) return [];
    const name = normalizeUserText(item.display.name, 120).trim();
    if (!name) return [];
    seen.add(item.id);
    const members = item.display.members;
    return [{
      id: item.id, name, reason: item.reason,
      flag: normalizeUserText(item.display.flag, 32).trim(),
      description: normalizeUserText(item.display.description, 160).trim(),
      bannerUrl: safeHref(item.display.bannerUrl, { allowRelative: true }),
      members: typeof members === 'number' && Number.isSafeInteger(members) && members >= 0 ? members : null,
    }];
  });
}
export type SuggestedCommunity = ReturnType<typeof normalizeCommunitySuggestions>[number];

const exposureKey = (viewerId: string) => 'community-suggestions-seen:' + viewerId;
export function readCommunitySuggestionsSeen(viewerId: string | undefined): number {
  if (!viewerId) return 0;
  try {
    const value = Number(sessionStorage.getItem(exposureKey(viewerId)));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch { return 0; }
}

export function canShowCommunitySuggestions(
  viewerId: string | undefined, now = Date.now(), joinedToday?: number | null,
  lastSeen = readCommunitySuggestionsSeen(viewerId),
): boolean {
  if (!viewerId) return false;
  const { cooldownMinutes } = communitySuggestionPolicy(null, joinedToday);
  const dayStart = Date.parse(suggestionDay(now).start);
  return !lastSeen || lastSeen < dayStart || now - lastSeen >= cooldownMinutes * 60_000;
}
export function markCommunitySuggestionsSeen(viewerId: string): void {
  try { sessionStorage.setItem(exposureKey(viewerId), String(Date.now())); } catch { /* Storage is optional. */ }
}
