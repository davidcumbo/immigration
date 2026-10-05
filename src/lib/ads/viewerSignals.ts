/**
 * The pure parts of reading a reader's targeting signals (viewer.ts holds the hook).
 */

import { languageCodeFromText } from './languageNames';

/** Under 18 on the profile's birth date. An unknown birth date is not a known minor. */
export function isKnownMinor(birthDate: unknown, now: number): boolean {
  if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(birthDate)) return false;
  const born = new Date(`${birthDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(born.getTime())) return false;
  const adult = new Date(born);
  adult.setUTCFullYear(born.getUTCFullYear() + 18);
  return now < adult.getTime();
}

/** Every language the reader is known to read, app language first, as ISO codes. */
export function viewerLanguages(appLanguage: string, profile: Record<string, unknown> | null): string[] {
  const out: string[] = [];
  const add = (value: unknown) => {
    const code = languageCodeFromText(value);
    if (code && !out.includes(code)) out.push(code);
  };
  add(appLanguage);
  add(profile?.preferred_language);
  add(profile?.language);
  const spoken = profile?.spoken_languages;
  if (Array.isArray(spoken)) spoken.slice(0, 20).forEach(add);
  return out;
}
