/**
 * The tabs of /my-journey, in the order the strip draws them.
 *
 * `?tab=` on the address opens one directly (the process page's "Ver Checklist" and the
 * dashboard's "Open documents" use it); anything else — a stale link, a typo, a tab that was
 * renamed — opens the first tab instead of an empty page.
 *
 * `relocation` is the Intelligent Immigration Dashboard (the same view /relocation draws).
 */
export const JOURNEY_TABS = ['overview', 'relocation', 'planning', 'documents', 'financial', 'prep', 'logistics', 'programs', 'extra'] as const;

export type JourneyTab = (typeof JOURNEY_TABS)[number];

export const DEFAULT_JOURNEY_TAB: JourneyTab = 'overview';

export function parseJourneyTab(value: string | null | undefined): JourneyTab {
  return (JOURNEY_TABS as readonly string[]).includes(value ?? '') ? (value as JourneyTab) : DEFAULT_JOURNEY_TAB;
}
