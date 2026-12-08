/**
 * Tigrinya (ti) must not remain selectable or loadable after product removal.
 */
import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANGUAGE_REGISTRY, isAvailableLanguage } from './languageRegistry';
import { SUPPORTED_LANGUAGES } from './language';
import { officialGeoLanguage } from './officialLanguageFallback';

const read = (path: string) => readFileSync(path, 'utf8');

describe('Tigrinya locale removed', () => {
  it('is not in the registry or selectable languages', () => {
    expect(LANGUAGE_REGISTRY.some((e) => e.id === 'ti')).toBe(false);
    expect(SUPPORTED_LANGUAGES).not.toContain('ti');
    expect(isAvailableLanguage('ti')).toBe(false);
    expect(isAvailableLanguage('ti-ET')).toBe(false);
    expect(isAvailableLanguage('ti-ER')).toBe(false);
  });

  it('has no dictionary file or loadLocale importer', () => {
    expect(existsSync('src/lib/i18n/locales/ti.ts')).toBe(false);
    const load = read('src/lib/i18n/loadLocale.ts');
    expect(load).not.toMatch(/locales\/ti/);
    expect(load).not.toMatch(/\bti:\s*\(\)\s*=>\s*import/);
  });

  it('is absent from Ethiopic CSS and speech locale maps', () => {
    const css = read('src/index.css');
    expect(css).not.toMatch(/html\[lang='ti'\]/);
    expect(css).not.toMatch(/Tigrinya/);
    const panfilo = read('src/panfiloChat/PanfiloChatParts.tsx');
    expect(panfilo).not.toMatch(/\bti:\s*'fr-FR'/);
  });

  it('does not map through officialGeoLanguage as a known UI id', () => {
    // Unknown tags fall through to the default geo fill (pt), not a ti entry.
    expect(officialGeoLanguage('ti')).toBe('pt');
  });

  it('ships a migration that clears stored ti preferences and drops the delivery arm', () => {
    const sql = read('supabase/migrations/20261208190000_remove_tigrinya_locale.sql');
    expect(sql).toMatch(/preferred_language = null/);
    expect(sql).toMatch(/'ti',\s*'ti-er',\s*'ti-et'/);
    expect(sql).toMatch(/create or replace function public\.platform_delivery_language/);
    expect(sql).toMatch(/position\(\$\$when 'ti' then\$\$/);
  });
});
