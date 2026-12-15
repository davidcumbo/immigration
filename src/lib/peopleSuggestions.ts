import { normalizeUserText } from './textSecurity';
import { safeHref } from './safeUrl';
import type { RecItem } from './recommendations/types';

export const PEOPLE_SUGGESTIONS_LIMIT = 80;
export const PEOPLE_PER_RAIL = 10;

function normalizeProofAvatars(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    const href = safeHref(entry, { allowRelative: true });
    if (href && !out.includes(href)) out.push(href);
    if (out.length >= 3) break;
  }
  return out;
}

export function normalizePeopleSuggestions(items: RecItem[], viewerId: string) {
  const seen = new Set<string>();
  return items.flatMap((item) => {
    if (!item.id || item.id === viewerId || seen.has(item.id) || !item.display) return [];
    seen.add(item.id);
    const name = normalizeUserText(item.display.fullName, 120).trim()
      || normalizeUserText(item.display.username, 120).trim();
    if (!name) return [];
    const proofAvatars = normalizeProofAvatars(item.display.proofAvatars);
    const proofCountRaw = Number(item.display.proofCount);
    const proofCount = Number.isFinite(proofCountRaw)
      ? Math.max(0, Math.floor(proofCountRaw))
      : proofAvatars.length;
    return [{
      id: item.id, name,
      avatarUrl: safeHref(item.display.avatarUrl, { allowRelative: true }),
      reason: item.reason,
      proofCount: proofCount > 0 ? proofCount : proofAvatars.length,
      proofAvatars,
    }];
  });
}
/** Optional overrides so specialist rails reuse SuggestedPersonCard without a second chrome. */
export type SuggestedPerson = ReturnType<typeof normalizePeopleSuggestions>[number] & {
  reasonLabel?: string;
  /** When set, wins over `recommendationProofText` (e.g. booking social proof). */
  proofLabel?: string;
};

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
