import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { PAGE_TITLE_ROUTES } from './pageTitles';

/**
 * The page at /my-journey is called "Painel de Viagem" (owner, 2026-10-24; it was "Minha Jornada").
 * One key, `myJourney`, names it: the browser tab, the bar of the page, the link back to it from
 * /relocation and the label of its tab row. The route, the profile's "Jornada" tab and the
 * interactive journeys ("Jornadas") are other things and keep their names.
 */
const NAMES = {
  pt: 'Painel de Viagem',
  en: 'Travel Dashboard',
  fr: 'Tableau de bord du voyage',
  es: 'Panel de viaje',
} as const;
const OLD_NAMES = /Minha Jornada|My Journey|Mon parcours|Mi Viaje/i;

describe('the name of the page at /my-journey', () => {
  it.each(Object.entries(NAMES))('is %s → "%s"', (lang, name) => {
    expect(readSource(`src/lib/i18n/locales/${lang}.ts`)).toContain(`"myJourney": "${name}",`);
  });

  it('is named by the same key in the browser tab, the bar of the page and the way back from /relocation', () => {
    expect(PAGE_TITLE_ROUTES).toContainEqual(['/my-journey', 'myJourney']);
    expect(readSource('src/pages/MyJourneyPage.tsx')).toContain("title={t('myJourney')}");
    expect(readSource('src/pages/RelocationDashboardPage.tsx')).toContain("{t('myJourney')}");
  });

  it('leaves no sentence in any language that still calls the page by its old name', () => {
    for (const lang of Object.keys(NAMES)) expect(readSource(`src/lib/i18n/locales/${lang}.ts`), lang).not.toMatch(OLD_NAMES);
    expect(readSource('src/lib/panfiloPlatform.ts')).not.toMatch(OLD_NAMES);
  });

  it('names the page in the sentence that sends an advertiser\'s audience there, in every language', () => {
    for (const [lang, name] of Object.entries(NAMES)) {
      const locale = readSource(`src/lib/i18n/locales/${lang}.ts`);
      const sentence = locale.match(/"adsWhyChangeDestination": "([^"]+)",/)?.[1] ?? '';
      expect(sentence.toLowerCase(), lang).toContain(name.toLowerCase());
    }
  });

  it('keeps the route the address bar and every saved link use', () => {
    expect(readSource('src/App.tsx')).toContain('<Route path="/my-journey" element={session ? <MyJourneyPage /> : <Navigate to="/auth" replace />} />');
  });
});
