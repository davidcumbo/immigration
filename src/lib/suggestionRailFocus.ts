/**
 * Optional next-visit preference for suggestion rails (sessionStorage).
 *
 * Rails no longer XOR-gate on this focus (that blanked Shorts/Search/Feed when the
 * locked kind had nothing to show). `markSuggestionRailShown` still advances the
 * stored preference when a rail is seen, for analytics / future cadence hints.
 */

export type SuggestionRailFocus = 'people' | 'communities' | 'topics' | 'places' | 'explorers';

const storageKey = (viewerId: string) => `suggestion-rail-focus:${viewerId}`;

const NEXT_FOCUS: Record<SuggestionRailFocus, SuggestionRailFocus> = {
  people: 'communities',
  communities: 'topics',
  topics: 'places',
  places: 'explorers',
  explorers: 'people',
};

/** Visit-stable lock so a mid-scroll markSeen cannot flip another rail into the feed. */
let visitFocus: SuggestionRailFocus | null = null;
let visitViewer: string | undefined;

export function resetSuggestionRailFocusForTests(): void {
  visitFocus = null;
  visitViewer = undefined;
}

function parseFocus(raw: string | null): SuggestionRailFocus {
  if (raw === 'communities' || raw === 'topics' || raw === 'places' || raw === 'explorers') return raw;
  return 'people';
}

export function readSuggestionRailFocus(viewerId: string | undefined): SuggestionRailFocus {
  if (!viewerId) return 'people';
  try {
    return parseFocus(sessionStorage.getItem(storageKey(viewerId)));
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

/** After a rail was shown, queue the next kind for the following visit. */
export function markSuggestionRailShown(viewerId: string | undefined, shown: SuggestionRailFocus): void {
  if (!viewerId) return;
  try {
    sessionStorage.setItem(storageKey(viewerId), NEXT_FOCUS[shown]);
  } catch {
    /* Storage is optional. */
  }
}
