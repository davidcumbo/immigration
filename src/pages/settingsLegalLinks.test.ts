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
    expect(source).toContain("id: 'legal'");
    expect(source).toContain("t('settingsLegalTitle')");
    const list = source.indexOf('{view === null && (');
    const screens = source.indexOf("{view === 'account' && (");
    expect(list).toBeGreaterThan(-1);
    expect(list).toBeLessThan(screens);
    // LEGAL_LINKS feed the searchable catalog that the list renders.
    expect(source.indexOf('LEGAL_LINKS.map')).toBeLessThan(screens);
  });
});

