import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { JOURNEY_TABS } from './journeyTabs';
import { JOURNEY_SCREENS, journeyScreen, journeyScreenTitle } from './journeyScreens';

describe('journeyScreen', () => {
  it('opens the screen ?screen= names, for every screen of the tool', () => {
    for (const [tab, screens] of Object.entries(JOURNEY_SCREENS)) {
      for (const screen of Object.keys(screens ?? {})) expect(journeyScreen(tab as (typeof JOURNEY_TABS)[number], screen), `${tab}/${screen}`).toBe(screen);
    }
    expect(journeyScreen('financial', 'expenses')).toBe('expenses');
    expect(journeyScreen('programs', 'dv_lottery')).toBe('dv_lottery');
  });

  it('opens the tool\'s list for a screen the tool does not have: a stale link, another tool\'s screen, a typo, a prototype key', () => {
    for (const stale of [null, undefined, '', 'Expenses', ' expenses', 'income ', 'nope', '__proto__', 'constructor', 'toString', 'hasOwnProperty', '0']) {
      expect(journeyScreen('financial', stale as string | null | undefined), String(stale)).toBeNull();
    }
    expect(journeyScreen('financial', 'packing')).toBeNull();
    expect(journeyScreen('overview', 'income')).toBeNull();
    expect(journeyScreen('relocation', 'origin')).toBeNull();
  });
});

describe('the screens of the Painel de Viagem', () => {
  it('belong to tools the page has, and are named in all four languages', () => {
    for (const [tab, screens] of Object.entries(JOURNEY_SCREENS)) {
      expect(JOURNEY_TABS as readonly string[]).toContain(tab);
      for (const [screen, meta] of Object.entries(screens ?? {})) {
        expect(meta.labelKeys.length, `${tab}/${screen}`).toBeGreaterThan(0);
        for (const lang of ['pt', 'en', 'es', 'fr']) {
          const locale = readSource(`src/lib/i18n/locales/${lang}.ts`);
          for (const key of meta.labelKeys) expect(locale, `${lang}: ${key}`).toMatch(new RegExp(`^\\s*"${key}":`, 'm'));
        }
      }
    }
  });

  it('titles the bar with the screen\'s own name, the words of a composed name joined', () => {
    const dictionary: Record<string, string> = { levelOne: 'Nível 1', origin: 'Origem', journeyExpenses: 'Despesas' };
    const t = (key: string) => dictionary[key] ?? key;
    expect(journeyScreenTitle('documents', 'origin', t)).toBe('Nível 1: Origem');
    expect(journeyScreenTitle('financial', 'expenses', t)).toBe('Despesas');
    expect(journeyScreenTitle('financial', 'nope', t)).toBe('');
  });

  const PAGE = readSource('src/pages/MyJourneyPage.tsx');

  it('reads the screen from the address, beside the tab, and clears it when another tool opens', () => {
    expect(PAGE).toContain("journeyScreen(activeTab, searchParams.get('screen'))");
    const setTab = PAGE.slice(PAGE.indexOf('const setActiveTab = useCallback'), PAGE.indexOf('const openScreen = useCallback'));
    expect(setTab).toContain("next.delete('screen');");
    expect(setTab).toContain("next.delete('doc');");
  });

  it('opens a screen with a history entry, so the phone\'s Back also returns to the list', () => {
    const open = PAGE.slice(PAGE.indexOf('const openScreen = useCallback'), PAGE.indexOf('const openToolScreen = useCallback'));
    expect(open).toContain("params.set('screen', next)");
    expect(open).not.toContain('replace: true');
  });

  it('draws the bar of an open screen with its own title and a Back that returns to the tool\'s list', () => {
    expect(PAGE).toContain('onBack={goBack}');
    expect(PAGE).toContain('title={screenTitle}');
    const back = PAGE.slice(PAGE.indexOf('const goBack = () => {'), PAGE.indexOf('// Each tool that has a guide'));
    // No screen: back to the panel's list of tools. A document: back to its level's list. Any other screen: the tool's list.
    expect(back).toContain("setActiveTab('overview')");
    expect(back).toContain("openScreen(screen === 'document' ? documentListScreen : null)");
  });

  it('opens a tool, and each of its screens, at the top: pages always do', () => {
    expect(PAGE).toContain("const viewKey = `${activeTab}|${searchParams.get('screen') ?? ''}|${searchParams.get('doc') ?? ''}`;");
    expect(PAGE).toContain('if (shownView.current === viewKey) return;');
    expect(PAGE).toContain('window.scrollTo({ top: 0 });');
  });

  it('leaves a document that is gone (deleted, a stale link) for its list, and the interview tool without a simulation on its start screen', () => {
    expect(PAGE).toContain("const screen = screenParam === 'document' && !openDocument ? null : activeTab === 'prep' && !interviewContent ? null : screenParam;");
  });
});
