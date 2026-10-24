import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SITE_PATHS } from '../content/legal';
import { SITE_SLUGS } from '../content/legal/types';

// Settings carries a link to every institutional page, so a member never has to hunt for them.
// A page added to src/content/legal without its row here, or a row pointing nowhere, fails.
describe('Settings → legal and information', () => {
  const source = fs.readFileSync('src/pages/SettingsPage.tsx', 'utf8');
  const listed = [...source.matchAll(/\{ path: "(\/[a-z]+)", labelKey: "([A-Za-z]+)" \}/g)].map((m) => ({ path: m[1], labelKey: m[2] }));

  it('lists every institutional page once', () => {
    expect(listed.map((row) => row.path).sort()).toEqual(SITE_SLUGS.map((slug) => SITE_PATHS[slug]).sort());
  });

  it('labels every row with a key that exists in all four languages', () => {
    for (const lang of ['en', 'pt', 'es', 'fr']) {
      const locale = fs.readFileSync(`src/lib/i18n/locales/${lang}.ts`, 'utf8');
      for (const { labelKey } of [...listed, { labelKey: 'settingsLegalTitle' }]) {
        expect(locale, `${lang}: ${labelKey}`).toMatch(new RegExp(`^  "${labelKey}": "`, 'm'));
      }
    }
  });

  it('draws the group once, on the settings list itself', () => {
    expect(source.match(/LEGAL_LINKS\.map/g)).toHaveLength(1);
    const list = source.indexOf('{view === null && (');
    const card = source.indexOf("t('settingsLegalTitle')");
    expect(list).toBeGreaterThan(-1);
    expect(card).toBeGreaterThan(list);
    // Still inside the list, before the first screen opens.
    expect(card).toBeLessThan(source.indexOf("{view === 'account' && ("));
  });
});
