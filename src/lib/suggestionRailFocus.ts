/**
 * People vs community suggestion rails never show together.
 *
 * Each visit locks one focus for the whole session (Home, Search, Shorts rails that
 * share this helper). When that rail is actually seen, the opposite is stored for the
 * next visit — so the two rows always alternate.
 */

export type SuggestionRailFocus = 'people' | 'communities';

const storageKey = (viewerId: string) => `suggestion-rail-focus:${viewerId}`;

/** Visit-stable lock so a mid-scroll markSeen cannot flip the other rail into the feed. */
let visitFocus: SuggestionRailFocus | null = null;
let visitViewer: string | undefined;

export function resetSuggestionRailFocusForTests(): void {
  visitFocus = null;
  visitViewer = undefined;
}

export function readSuggestionRailFocus(viewerId: string | undefined): SuggestionRailFocus {
  if (!viewerId) return 'people';
  try {
    const raw = sessionStorage.getItem(storageKey(viewerId));
    return raw === 'communities' ? 'communities' : 'people';
  } catch {
    return 'people';
  }
}

/** Focus for this browser session / SPA lifetime. First call wins until reset. */
export function suggestionRailFocusForVisit(viewerId: string | undefined): SuggestionRailFocus {
  if (!viewerId) return 'people';
  if (visitFocus && visitViewer === viewerId) return visitFocus;
  visitViewer = viewerId;
  visitFocus = readSuggestionRailFocus(viewerId);
  return visitFocus;
}

/** After a rail was shown, queue the other kind for the next visit. */
export function markSuggestionRailShown(viewerId: string | undefined, shown: SuggestionRailFocus): void {
  if (!viewerId) return;
  try {
    sessionStorage.setItem(storageKey(viewerId), shown === 'people' ? 'communities' : 'people');
  } catch {
    /* Storage is optional. */
  }
}
