import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveAccountPreferences } from './accountPreferences';

const LANGUAGES = ['en', 'pt', 'fr', 'es'] as const;

describe('resolveAccountPreferences', () => {
  it('an account with saved preferences brings them to the device', () => {
    expect(resolveAccountPreferences({ theme: 'light', preferred_language: 'fr' }, 'en', LANGUAGES))
      .toEqual({ theme: 'light', language: 'fr', saveLanguage: null });
  });

  it('a brand-new account has no language yet: keep the device language and save it to the account', () => {
    expect(resolveAccountPreferences({ theme: null, preferred_language: null }, 'pt', LANGUAGES))
      .toEqual({ theme: null, language: null, saveLanguage: 'pt' });
  });

  it('an unsupported stored language is treated as none', () => {
    expect(resolveAccountPreferences({ preferred_language: 'de' }, 'en', LANGUAGES))
      .toEqual({ theme: null, language: null, saveLanguage: 'en' });
  });

  it('a language chosen in another HIMMIH product that this app does not offer is kept, not overwritten', () => {
    // Kiswahili, picked in HIMMIH Business: the device keeps its own language and nothing is saved.
    expect(resolveAccountPreferences({ preferred_language: 'sw' }, 'pt', LANGUAGES))
      .toEqual({ theme: null, language: null, saveLanguage: null });
    // Once this app offers it too, the account's choice is applied as any other.
    expect(resolveAccountPreferences({ preferred_language: 'sw' }, 'pt', [...LANGUAGES, 'sw'] as const))
      .toEqual({ theme: null, language: 'sw', saveLanguage: null });
    // Planned registry locale stored on the account: never overwritten with the device language.
    expect(resolveAccountPreferences({ preferred_language: 'ar' }, 'pt', LANGUAGES))
      .toEqual({ theme: null, language: null, saveLanguage: null });
  });

  it('the four looks are themes, nothing else', () => {
    for (const theme of ['dark', 'light', 'pink', 'mono']) {
      expect(resolveAccountPreferences({ theme, preferred_language: 'en' }, 'en', LANGUAGES).theme).toBe(theme);
    }
    expect(resolveAccountPreferences({ theme: 'sepia', preferred_language: 'en' }, 'en', LANGUAGES).theme).toBeNull();
  });

  it('no profile, nothing to do', () => {
    expect(resolveAccountPreferences(null, 'en', LANGUAGES)).toEqual({ theme: null, language: null, saveLanguage: null });
  });
});

// The rule above only works if a new account really arrives with NO language: the column's old
// DEFAULT 'en' made every new account "choose" English, and members with a Portuguese phone were
// switched to English right after signing up (production, 2026-10-24).
describe('profiles.preferred_language starts empty', () => {
  it('has no default in the latest migration that touches it', () => {
    const dir = 'supabase/migrations';
    const statements = readdirSync(dir).sort().flatMap((file) =>
      [...readFileSync(`${dir}/${file}`, 'utf8').matchAll(/preferred_language\s+(?:varchar\(\d+\)\s+)?(set default|drop default|default)\b/gi)].map((m) => m[1].toLowerCase()));
    expect(statements.length).toBeGreaterThan(0);
    expect(statements[statements.length - 1]).toBe('drop default');
  });
});
