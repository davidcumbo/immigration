/**
 * A member's name, written the way names are written: every name starts with a capital letter,
 * and a name typed all in capitals ("JOÃO SILVA") or all in lower case ("joão silva") is
 * rewritten as "João Silva".
 *
 * Shared by the auth form (formats as the member leaves the field) and the Worker (the value it
 * forwards to Supabase). The database applies the SAME rule in public.normalize_person_name
 * (migration ..._person_name_normalization.sql) on every write to profiles.full_name, so a name
 * that reaches the table by another path — Google sign-in, the profile editor — follows it too.
 * Keep the three in step; personName.test.ts and supabase/tests/person_name_normalization.sql
 * share their cases for that reason.
 *
 * What a careful person typed is respected: in a mixed-case name only a word typed entirely in
 * capitals is rewritten and a lower-case first letter is raised, so "Maria da Silva", "McDonald",
 * "van Gogh" and "João Paulo II" stay exactly as written.
 */

/** Words that stay lower case inside a name (Portuguese, Spanish, French, Italian, Dutch, German). */
const PARTICLES = new Set([
  'da', 'das', 'de', 'del', 'della', 'delle', 'den', 'der', 'des', 'di', 'do', 'dos', 'du',
  'e', 'la', 'le', 'ten', 'ter', 'van', 'von', 'y', 'zu',
]);

/**
 * Generational suffixes only ("João Paulo II"). A general Roman-numeral pattern would also match
 * real surnames — "Li" is 51 and "Xi" is 11 — and leave them shouting.
 */
const ROMAN_NUMERAL = /^(II|III|IV|VI|VII|VIII|IX)$/;
const APOSTROPHES = /['’ʼ]/;
/** "d'Ávila", "l'Aquila": an elided particle a careful writer keeps in lower case. */
const ELIDED_PARTICLE = /^[dl]['’ʼ]/;

const upperFirst = (part: string) => (part ? part.charAt(0).toLocaleUpperCase() + part.slice(1) : part);
const hasLower = (value: string) => value !== value.toLocaleUpperCase();
const hasUpper = (value: string) => value !== value.toLocaleLowerCase();
const letterCount = (value: string) => (value.match(/\p{L}/gu) ?? []).length;

/** "maria-josé" → "Maria-José", "o'neil" → "O'Neil", "d'ávila" (not first) → "d'Ávila". */
function titleCaseWord(word: string, isFirst: boolean): string {
  const lower = word.toLocaleLowerCase();
  if (!isFirst && PARTICLES.has(lower)) return lower;
  if (!isFirst && ROMAN_NUMERAL.test(word.toLocaleUpperCase())) return word.toLocaleUpperCase();
  return lower
    .split('-')
    .map((part) => {
      const apostrophe = part.search(APOSTROPHES);
      // A one-letter prefix before an apostrophe (O', D', L') is its own word: both sides start
      // with a capital, except an elided particle inside a name ("Joana d'Arc").
      if (apostrophe === 1) {
        const prefix = part.charAt(0);
        const keepPrefixLower = !isFirst && (prefix === 'd' || prefix === 'l');
        return (keepPrefixLower ? prefix : prefix.toLocaleUpperCase()) + part.charAt(1) + upperFirst(part.slice(2));
      }
      return upperFirst(part);
    })
    .join('-');
}

/** Collapses whitespace and applies the capitalization rule. Never rejects — see validatePersonName. */
export function normalizePersonName(raw: string): string {
  const collapsed = raw.normalize('NFC').replace(/\s+/gu, ' ').trim();
  if (!collapsed) return '';
  const words = collapsed.split(' ');
  // Typed all in capitals or all in lower case: rewrite every word.
  if (!hasLower(collapsed) || !hasUpper(collapsed)) {
    return words.map((word, index) => titleCaseWord(word, index === 0)).join(' ');
  }
  // Mixed case: keep the member's own casing, fixing only shouted words and a lower-case start.
  return words
    .map((word, index) => {
      const shouted = letterCount(word) >= 2 && !hasLower(word) && !ROMAN_NUMERAL.test(word);
      if (shouted) return titleCaseWord(word, index === 0);
      if (index === 0) return upperFirst(word);
      const lower = word.toLocaleLowerCase();
      if ((word === lower && PARTICLES.has(lower)) || ELIDED_PARTICLE.test(word)) return word;
      return hasLower(word.charAt(0)) ? upperFirst(word) : word;
    })
    .join(' ');
}

export const PERSON_NAME_MIN_LETTERS = 2;
export const PERSON_NAME_MAX_LENGTH = 80;

export type PersonNameProblem = 'required' | 'too_short' | 'too_long' | 'invalid_characters';

/**
 * Letters of any alphabet (with their accents), spaces, hyphens, apostrophes and the period of
 * an abbreviation ("Jr."). No digits, symbols, emoji or links: a name is a name.
 */
const ALLOWED = /^[\p{L}\p{M}][\p{L}\p{M} .'’ʼ-]*$/u;

export function validatePersonName(raw: string): { ok: true; value: string } | { ok: false; problem: PersonNameProblem } {
  const value = normalizePersonName(raw);
  if (!value) return { ok: false, problem: 'required' };
  if (value.length > PERSON_NAME_MAX_LENGTH) return { ok: false, problem: 'too_long' };
  if (!ALLOWED.test(value)) return { ok: false, problem: 'invalid_characters' };
  if (letterCount(value) < PERSON_NAME_MIN_LETTERS) return { ok: false, problem: 'too_short' };
  return { ok: true, value };
}
