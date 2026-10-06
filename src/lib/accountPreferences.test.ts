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

  it('only light and dark are themes', () => {
    expect(resolveAccountPreferences({ theme: 'sepia', preferred_language: 'en' }, 'en', LANGUAGES).theme).toBeNull();
  });

  it('no profile, nothing to do', () => {
    expect(resolveAccountPreferences(null, 'en', LANGUAGES)).toEqual({ theme: null, language: null, saveLanguage: null });
  });
});
