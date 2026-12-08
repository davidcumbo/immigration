/**
 * Locale dictionaries ship as Vite hashed `/assets/*.js` chunks. Pages
 * marks those URLs immutable for a year (`public/_headers`), so a second
 * visit can reuse the chunk from the HTTP cache without a network round-trip
 * — the offline / versioning requirement for on-demand i18n.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { availableLanguageIds, languageVersion } from './languageRegistry';

describe('locale asset HTTP cache (offline + versioning)', () => {
  it('publishes /assets/* as immutable year-long cache', () => {
    const headers = readFileSync(resolve(process.cwd(), 'public/_headers'), 'utf8');
    expect(headers).toMatch(/\/assets\/\*[\s\S]*?Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/);
  });

  it('pins a non-zero dictionary version on every selectable language', () => {
    for (const id of availableLanguageIds()) {
      expect(languageVersion(id), id).toMatch(/^[1-9]/);
    }
  });
});
