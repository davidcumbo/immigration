/**
 * The tabs of /my-journey, in the order the strip draws them.
 *
 * `?tab=` on the address is the open tab — the page reads it on every render and switching tabs
 * rewrites it — so a link opens one directly from anywhere (the process page's "Ver Checklist",
 * the Relocação tab's cards, a link in Panfilo.ai's chat); anything else — a stale link, a typo, a
 * tab that was renamed — opens the first tab instead of an empty page.
 *
 * `relocation` is the Intelligent Immigration Dashboard (the same view /relocation draws).
 */
export const JOURNEY_TABS = ['overview', 'relocation', 'planning', 'documents', 'financial', 'prep', 'logistics', 'programs', 'extra'] as const;

export type JourneyTab = (typeof JOURNEY_TABS)[number];

export const DEFAULT_JOURNEY_TAB: JourneyTab = 'overview';

export function parseJourneyTab(value: string | null | undefined): JourneyTab {
  return (JOURNEY_TABS as readonly string[]).includes(value ?? '') ? (value as JourneyTab) : DEFAULT_JOURNEY_TAB;
}
