import type { JourneyTab } from './journeyTabs';
import { stripLeadingEmoji } from './marketListing';

/**
 * The inner screens of the Painel de Viagem's tools, the way Settings has its own (SettingsPage): a tool's
 * first screen is a list of groups of rows, and a row that leads to a topic opens that topic's screen,
 * addressed by `?screen=` beside `?tab=` — Back returns to the tool's list, and any page can link straight
 * to one (`/my-journey?tab=financial&screen=expenses`).
 *
 * `labelKeys` are the dictionary keys of the screen's name, the bar's title (joined with ": ").
 */
interface JourneyScreenMeta {
  labelKeys: readonly string[];
}

export const JOURNEY_SCREENS: Partial<Record<JourneyTab, Record<string, JourneyScreenMeta>>> = {
  documents: {
    origin: { labelKeys: ['levelOne', 'origin'] },
    destination: { labelKeys: ['levelTwo', 'destination'] },
    generate: { labelKeys: ['documentGenerator'] },
    // One document, by `?doc=`: its own name is the title (see `journeyScreenTitle`).
    document: { labelKeys: ['documents'] },
  },
  financial: {
    income: { labelKeys: ['income'] },
    expenses: { labelKeys: ['journeyExpenses'] },
  },
  prep: {
    chat: { labelKeys: ['journeyPrepChat'] },
    guide: { labelKeys: ['journeyPrepGuide'] },
  },
  logistics: {
    packing: { labelKeys: ['packingList'] },
    arrival: { labelKeys: ['arrivalChecklist'] },
    contacts: { labelKeys: ['emergencyContacts'] },
  },
  programs: {
    dv_lottery: { labelKeys: ['journeyProgramDv'] },
    express_entry: { labelKeys: ['journeyProgramExpress'] },
    other_programs: { labelKeys: ['otherProgramsTab'] },
  },
  extra: {
    courses: { labelKeys: ['courses'] },
    notes: { labelKeys: ['notes'] },
  },
};

/** The screen `?screen=` names for this tool; a value the tool does not have (a stale link, a typo) is none. */
export function journeyScreen(tab: JourneyTab, value: string | null | undefined): string | null {
  const screens = JOURNEY_SCREENS[tab];
  return value && screens && Object.prototype.hasOwnProperty.call(screens, value) ? value : null;
}

/** The bar's title for an open screen (a name that opens with a pictogram in the dictionary is shown as its words). */
export function journeyScreenTitle(tab: JourneyTab, screen: string, t: (key: string) => string): string {
  const meta = JOURNEY_SCREENS[tab]?.[screen];
  return meta ? meta.labelKeys.map((key) => stripLeadingEmoji(t(key))).join(': ') : '';
}
