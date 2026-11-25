import { normalizeUserText } from './textSecurity';
import { safeHref } from './safeUrl';
import type { RecItem } from './recommendations/types';

export const PEOPLE_SUGGESTIONS_LIMIT = 80;
export const PEOPLE_PER_RAIL = 10;

export function normalizePeopleSuggestions(items: RecItem[], viewerId: string) {
  const seen = new Set<string>();
  return items.flatMap((item) => {
    if (!item.id || item.id === viewerId || seen.has(item.id) || !item.display) return [];
    seen.add(item.id);
    const name = normalizeUserText(item.display.fullName, 120).trim()
      || normalizeUserText(item.display.username, 120).trim();
    if (!name) return [];
    return [{
      id: item.id, name,
      avatarUrl: safeHref(item.display.avatarUrl, { allowRelative: true }),
      reason: item.reason,
    }];
  });
}
export type SuggestedPerson = ReturnType<typeof normalizePeopleSuggestions>[number];

const exposureKey = (viewerId: string) => 'people-suggestions-seen:' + viewerId;

export function readPeopleSuggestionsSeen(viewerId: string | undefined): number {
  if (!viewerId) return 0;
  try {
    const value = Number(sessionStorage.getItem(exposureKey(viewerId)));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch { return 0; }
}

export function markPeopleSuggestionsSeen(viewerId: string): void {
  try { sessionStorage.setItem(exposureKey(viewerId), String(Date.now())); } catch { /* Storage is optional. */ }
}
