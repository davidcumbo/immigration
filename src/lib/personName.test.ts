import { describe, expect, it } from 'vitest';
import { normalizePersonName, validatePersonName } from './personName';

/**
 * The same table drives supabase/tests/person_name_normalization.sql, so the browser, the Worker
 * and the database can never disagree on a name. Change one, change both.
 */
export const PERSON_NAME_CASES: ReadonlyArray<readonly [string, string]> = [
  ['JOÃO SILVA', 'João Silva'],
  ['joão silva', 'João Silva'],
  ['  maria   da   silva ', 'Maria da Silva'],
  ['MARIA DA SILVA', 'Maria da Silva'],
  ['Maria da Silva', 'Maria da Silva'],
  ['joão Silva', 'João Silva'],
  ['João SILVA', 'João Silva'],
  ['ana-rita costa', 'Ana-Rita Costa'],
  ["o'neil", "O'Neil"],
  ["JOANA D'ARC", "Joana d'Arc"],
  ["Pedro d'Ávila", "Pedro d'Ávila"],
  ['McDonald', 'McDonald'],
  ['Vincent van Gogh', 'Vincent van Gogh'],
  ['JOÃO PAULO II', 'João Paulo II'],
  ['João Paulo II', 'João Paulo II'],
  ['WANG LI', 'Wang Li'],
  ['Wang LI', 'Wang Li'],
  ['ÉLODIE ÇA', 'Élodie Ça'],
  ['de souza', 'De Souza'],
  ['محمد علي', 'محمد علي'],
  ['王小明', '王小明'],
  ['', ''],
];

describe('normalizePersonName', () => {
  it.each(PERSON_NAME_CASES)('%j → %j', (input, expected) => {
    expect(normalizePersonName(input)).toBe(expected);
  });

  it('is idempotent: a normalized name never changes again', () => {
    for (const [, expected] of PERSON_NAME_CASES) expect(normalizePersonName(expected)).toBe(expected);
  });

  it('never leaves a name entirely in capitals', () => {
    for (const [input] of PERSON_NAME_CASES) {
      const out = normalizePersonName(input);
      const letters = out.replace(/[^\p{L}]/gu, '');
      const caseless = letters === letters.toLocaleLowerCase() && letters === letters.toLocaleUpperCase();
      if (letters.length > 1 && !caseless) expect(out).not.toBe(out.toLocaleUpperCase());
    }
  });
});

describe('validatePersonName', () => {
  it('accepts real names and returns them normalized', () => {
    expect(validatePersonName('JOÃO SILVA')).toEqual({ ok: true, value: 'João Silva' });
    expect(validatePersonName('J. R. R. Tolkien')).toEqual({ ok: true, value: 'J. R. R. Tolkien' });
    expect(validatePersonName('José Mª Pérez')).toEqual({ ok: true, value: 'José Mª Pérez' });
  });

  it('refuses what is not a name, saying why', () => {
    expect(validatePersonName('   ')).toEqual({ ok: false, problem: 'required' });
    expect(validatePersonName('J')).toEqual({ ok: false, problem: 'too_short' });
    expect(validatePersonName('João123')).toEqual({ ok: false, problem: 'invalid_characters' });
    expect(validatePersonName('João 🙂')).toEqual({ ok: false, problem: 'invalid_characters' });
    expect(validatePersonName('https://example.com')).toEqual({ ok: false, problem: 'invalid_characters' });
    expect(validatePersonName('<script>')).toEqual({ ok: false, problem: 'invalid_characters' });
    expect(validatePersonName('a'.repeat(81))).toEqual({ ok: false, problem: 'too_long' });
  });
});
