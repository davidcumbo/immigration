import { useMemo } from 'react';
import { suggestionRailFocusForVisit, type SuggestionRailFocus } from '../lib/suggestionRailFocus';

/** Which of the two social rails (people / communities) may run this visit. */
export function useSuggestionRailFocus(viewerId: string | undefined): SuggestionRailFocus {
  return useMemo(() => suggestionRailFocusForVisit(viewerId), [viewerId]);
}
