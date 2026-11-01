import { describe, expect, it } from 'vitest';
import { storedOptionLabel } from './journeyOptions';
import en from '../../lib/i18n/locales/en';
import es from '../../lib/i18n/locales/es';

const say = (dictionary: Record<string, string>) => (key: string) => dictionary[key] ?? '';

describe('a stored answer of the journey profile', () => {
  it('is said in the reader\'s language while what is saved stays the Portuguese word', () => {
    expect(storedOptionLabel('Casado(a)', say(en))).toBe('Married');
    expect(storedOptionLabel('Casado(a)', say(es))).toBe('Casado(a)');
    expect(storedOptionLabel('Reagrupamento Familiar', say(en))).toBe('Family reunification');
    expect(storedOptionLabel('Visto Aplicado', say(es))).toBe('Visado Solicitado');
    expect(storedOptionLabel('1 ano+', say(es))).toBe('1 año o más');
  });

  it('shows a value it does not know as it was written', () => {
    expect(storedOptionLabel('Outra coisa qualquer', say(en))).toBe('Outra coisa qualquer');
  });
});
