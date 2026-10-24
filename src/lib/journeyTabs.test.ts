import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { DEFAULT_JOURNEY_TAB, JOURNEY_TABS, parseJourneyTab } from './journeyTabs';
import { VISA_PROCESS_STAGES } from './visaProcessStages';
import { PAGE_TITLE_ROUTES } from './pageTitles';

describe('parseJourneyTab', () => {
  it('opens the tab ?tab= names, for every tab the strip draws', () => {
    for (const tab of JOURNEY_TABS) expect(parseJourneyTab(tab)).toBe(tab);
    expect(parseJourneyTab('relocation')).toBe('relocation');
  });

  it('opens the first tab for an address that names none, or one that no longer exists', () => {
    for (const stale of [null, undefined, '', 'Relocation', ' relocation', 'relocation ', 'timeline', '__proto__', 'constructor', 'toString', '0']) {
      expect(parseJourneyTab(stale as string | null | undefined), String(stale)).toBe(DEFAULT_JOURNEY_TAB);
    }
    expect(DEFAULT_JOURNEY_TAB).toBe('overview');
    expect(JOURNEY_TABS[0]).toBe(DEFAULT_JOURNEY_TAB);
  });

  it('puts Relocação right after Início, so it is the first thing beside the home tab on a phone', () => {
    expect(JOURNEY_TABS.slice(0, 2)).toEqual(['overview', 'relocation']);
  });

  it('is a list without repeats', () => {
    expect(new Set(JOURNEY_TABS).size).toBe(JOURNEY_TABS.length);
  });
});

describe('the journey page and its tabs', () => {
  const PAGE = readSource('src/pages/MyJourneyPage.tsx');

  it('lists every other tab once among the panel\'s tools, and draws one view for every tab', () => {
    const tools = PAGE.slice(PAGE.indexOf('const journeyTools'), PAGE.indexOf('];', PAGE.indexOf('const journeyTools')));
    for (const tab of JOURNEY_TABS) {
      if (tab !== DEFAULT_JOURNEY_TAB) expect(tools, `${tab} among the tools`).toContain(`id: '${tab}'`);
      expect(PAGE, `${tab} view`).toContain(`activeTab === '${tab}'`);
    }
    expect(tools.match(/id: '/g)).toHaveLength(JOURNEY_TABS.length - 1);
  });

  it('reads the tab from the address through the shared list, not a copy of it', () => {
    expect(PAGE).toContain("parseJourneyTab(searchParams.get('tab'))");
    expect(PAGE).not.toContain('VALID_TABS');
  });

  it('draws the dashboard as the Relocação tab: lazy, behind a skeleton of its own grid, with the tab named in all four languages', () => {
    expect(PAGE).toMatch(/const RelocationDashboardView = lazy\(\(\) => import\('\.\.\/components\/relocation\/RelocationDashboardView'\)/);
    // Only the skeleton is imported statically; the view (cards, dialogs, assistant) waits for the tab.
    expect(PAGE).not.toMatch(/import \{[^}]*RelocationDashboardView[^}]*\} from/);
    expect(PAGE).toMatch(/<Suspense fallback=\{<RelocationDashboardSkeleton \/>\}>\s*<RelocationDashboardView/);
    expect(PAGE).toContain("{ id: 'relocation', label: t('relocTab'), icon: Plane }");
    for (const lang of ['pt', 'en', 'fr', 'es']) {
      expect(readSource(`src/lib/i18n/locales/${lang}.ts`), lang).toMatch(/"relocTab": "[^"]+",/);
    }
  });

  it('lets every stage of the visa process point at a tab that exists', () => {
    for (const stage of VISA_PROCESS_STAGES) expect(JOURNEY_TABS).toContain(stage.journeyTab);
  });

  it('draws the dashboard nowhere else: /relocation is no page, it opens this tab', () => {
    const app = readSource('src/App.tsx');
    expect(app).toContain('<Navigate to="/my-journey?tab=relocation" replace />');
    expect(app).not.toContain('RelocationDashboardPage');
    expect(PAGE_TITLE_ROUTES.some(([route]) => route === '/relocation')).toBe(false);
    // The one tab that opens from an address is named by ?tab=, so the redirect lands on it.
    expect(parseJourneyTab('relocation')).toBe('relocation');
  });
});
