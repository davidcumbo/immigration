/**
 * The teaching institutions Panfilo.ai can name — the same list /education shows.
 *
 * The directory ships with the app (src/data/*, read through src/lib/educationDirectory.ts, which
 * cleans and freezes it): it is not in the database, so what the model reads is exactly what the
 * page shows, and a change to it is a code change. The three data modules are imported only when
 * the first search needs them, then kept for the isolate's life, indexed once: the country as an
 * ISO code and the folded words of the name, place, category and description.
 *
 * Ranking is for one member: the category asked (infantil … superior, línguas), the words asked,
 * the member's destination (an institution elsewhere is left out unless named), a city, and a free
 * one first among equals. Every reason is a code; nothing here calls a model.
 */
import { countryCodeFromText } from "../../src/lib/ads/geoNames";
import { normalizeInstitutions, type EducationEntry } from "../../src/lib/educationDirectory";
import { foldWords } from "../jobs/matching";

export const EDUCATION_CATEGORIES = ["infantil", "primaria", "secundaria", "tecnico", "superior", "linguas", "especial", "adultos"] as const;
export type EducationCategory = (typeof EDUCATION_CATEGORIES)[number];

export interface IndexedInstitution {
  entry: EducationEntry;
  countryCode: string | null;
  words: readonly string[];
}

/** The entries as the ranking reads them, built once from the cleaned list. */
export function indexInstitutions(entries: readonly EducationEntry[]): IndexedInstitution[] {
  return entries.map((entry) => ({
    entry,
    countryCode: countryCodeFromText(entry.country),
    words: [...new Set([
      ...foldWords(entry.name),
      ...foldWords(entry.city),
      ...foldWords(entry.country),
      ...foldWords(entry.category),
      ...foldWords(entry.description),
      ...entry.languages.flatMap((language) => foldWords(language)),
    ])],
  }));
}

let index: Promise<readonly IndexedInstitution[]> | null = null;

/** The directory, read from its own modules on first use. A failed read can be tried again. */
export function loadEducationIndex(): Promise<readonly IndexedInstitution[]> {
  index ??= Promise.all([
    import("../../src/data/mockEducationData"),
    import("../../src/data/africanFriendlyInstitutions"),
    import("../../src/data/africanUniversities"),
  ])
    .then(([base, african, continent]) => indexInstitutions(normalizeInstitutions([...base.mockInstitutions, ...african.africanFriendlyInstitutions, ...continent.africanUniversities])))
    .catch((error: unknown) => { index = null; throw error; });
  return index;
}

export interface EducationMatchProfile {
  destinationCode: string | null;
  cityWords: readonly string[];
  queryWords: readonly string[];
  category: EducationCategory | null;
}

export type EducationMatchReason = "name_match" | "category_match" | "in_destination" | "in_city" | "free";

export interface EducationMatch {
  institution: EducationEntry;
  countryCode: string | null;
  score: number;
  reasons: EducationMatchReason[];
}

function scoreInstitution(item: IndexedInstitution, profile: EducationMatchProfile): EducationMatch | null {
  const reasons: EducationMatchReason[] = [];
  let score = 0;
  if (profile.category !== null) {
    if (item.entry.category !== profile.category) return null;
    reasons.push("category_match");
    score += 30;
  }
  const words = profile.queryWords.filter((word) => word.length >= 3);
  let named = false;
  if (words.length > 0) {
    named = words.every((word) => item.words.some((candidate) => candidate.startsWith(word)));
    if (!named) return null;
    reasons.push("name_match");
    score += 40;
  }
  if (profile.destinationCode !== null) {
    if (item.countryCode === profile.destinationCode) {
      reasons.push("in_destination");
      score += 25;
    } else if (!named) {
      // A school in another country is not an answer for this member unless they named it.
      return null;
    }
  }
  // A school is where it is: a city asked for is a filter, not a bonus.
  if (profile.cityWords.length > 0) {
    const cityWords = foldWords(item.entry.city);
    if (!profile.cityWords.every((word) => cityWords.includes(word))) return null;
    reasons.push("in_city");
    score += 10;
  }
  if (item.entry.costTier === 0) {
    reasons.push("free");
    score += 5;
  }
  return { institution: item.entry, countryCode: item.countryCode, score, reasons };
}

/** The institutions that fit, best first. With nothing asked and no destination there is nothing to rank. */
export function rankInstitutions(items: readonly IndexedInstitution[], profile: EducationMatchProfile, limit = 10): EducationMatch[] {
  if (profile.destinationCode === null && profile.queryWords.length === 0 && profile.category === null && profile.cityWords.length === 0) return [];
  return items
    .map((item) => scoreInstitution(item, profile))
    .filter((match): match is EducationMatch => match !== null)
    .sort((a, b) => b.score - a.score || Number(b.institution.ranking !== null) - Number(a.institution.ranking !== null) || a.institution.name.localeCompare(b.institution.name))
    .slice(0, Math.max(1, Math.min(limit, 50)));
}
