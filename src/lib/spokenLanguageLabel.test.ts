import { describe, expect, it } from 'vitest';
import { spokenLanguageLabel, SPOKEN_LANGUAGE_OPTIONS } from './spokenLanguageLabel';

describe('spokenLanguageLabel', () => {
  const t = (key: string) =>
    ({
      langNamePortuguese: 'Lipulutugɛ́si',
      langNameMandarin: 'Mandarin',
      langNameFrench: 'Lifalansé',
    }[key] ?? '');

  it('maps stored Portuguese names to the reader language', () => {
    expect(spokenLanguageLabel('Português', t)).toBe('Lipulutugɛ́si');
    expect(spokenLanguageLabel('Francês', t)).toBe('Lifalansé');
    expect(spokenLanguageLabel('Mandarim', t)).toBe('Mandarin');
  });

  it('returns the stored string when there is no mapping', () => {
    expect(spokenLanguageLabel('Kikongo', t)).toBe('Kikongo');
  });

  it('keeps the editor option list in Portuguese storage form', () => {
    expect(SPOKEN_LANGUAGE_OPTIONS).toContain('Português');
    expect(SPOKEN_LANGUAGE_OPTIONS).toContain('Mandarim');
  });
});
