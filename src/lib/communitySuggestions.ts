import { normalizeUserText } from './textSecurity';
import { safeHref } from './safeUrl';
import type { RecItem } from './recommendations/types';

export const COMMUNITY_SUGGESTIONS_LIMIT = 50;
export const COMMUNITIES_PER_RAIL = 6;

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

export function markCommunitySuggestionsSeen(viewerId: string): void {
  try { sessionStorage.setItem(exposureKey(viewerId), String(Date.now())); } catch { /* Storage is optional. */ }
}
