import { suggestionDay } from './suggestionDay';
export { suggestionDay as peopleSuggestionDay } from './suggestionDay';
import { normalizeUserText } from './textSecurity';
import { safeHref } from './safeUrl';
import type { RecItem } from './recommendations/types';

export const PEOPLE_SUGGESTIONS_LIMIT = 50;
export const PEOPLE_PER_RAIL = 6;

// Daily additions take priority over lifetime network size. Positions count posts
// only: people use 3 + 10n, communities 8 + 10n, always five posts apart.
export function peopleSuggestionPolicy(companions: number | null | undefined, addedToday?: number | null) {
  if (addedToday != null && Number.isInteger(addedToday) && addedToday >= 0) {
    if (addedToday === 0) return { first: 3, maxRails: 8, cooldownMinutes: 2 };
    if (addedToday < 3) return { first: 3, maxRails: 6, cooldownMinutes: 5 };
    if (addedToday < 5) return { first: 3, maxRails: 4, cooldownMinutes: 10 };
    return { first: 13, maxRails: 3, cooldownMinutes: 20 };
  }
  // A failed/unresolved read is not evidence that the viewer added nobody.
  const smallNetwork = companions != null && companions < 10;
  return { first: smallNetwork ? 3 : 13, maxRails: smallNetwork ? 6 : 3, cooldownMinutes: smallNetwork ? 5 : 15 };
}

export function peopleSuggestionSlot(postCount: number, companions: number | null | undefined, addedToday?: number | null): number | null {
  const { first, maxRails } = peopleSuggestionPolicy(companions, addedToday);
  const slot = (postCount - first) / 10;
  return Number.isInteger(slot) && slot >= 0 && slot < maxRails ? slot : null;
}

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

export function canShowPeopleSuggestions(
  viewerId: string | undefined, companions: number | null | undefined, now = Date.now(),
  addedToday?: number | null, lastSeen = readPeopleSuggestionsSeen(viewerId),
): boolean {
  if (!viewerId) return false;
  const { cooldownMinutes } = peopleSuggestionPolicy(companions, addedToday);
  const dayStart = Date.parse(suggestionDay(now).start);
  return !lastSeen || lastSeen < dayStart || now - lastSeen >= cooldownMinutes * 60_000;
}

export function markPeopleSuggestionsSeen(viewerId: string): void {
  try { sessionStorage.setItem(exposureKey(viewerId), String(Date.now())); } catch { /* Storage is optional. */ }
}
