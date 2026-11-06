/**
 * Immigration-aware job matching, over the jobs HIMMIH Talent publishes (the one authorized source:
 * organizations on HIMMIH Business post them, the platform validates them, nothing is scraped).
 *
 * The score reads real job fields against the member's journey profile and says WHY in codes the
 * page translates (never in prose from a model): a job in the destination country, with visa
 * sponsorship, that accepts foreign candidates, open to the member's nationality, within their
 * experience and languages, in their field. A blocker is a requirement the job states that the
 * member does not meet; it is shown, never hidden, and never decides alone — the member may know
 * better than the profile.
 *
 * Pure: no I/O, so it is tested without a database and shared by the tool and the dashboard.
 */

export interface MatchableJob {
  id: string;
  title: string;
  country_code?: string | null;
  city?: string | null;
  workplace?: string | null;
  employment_type?: string | null;
  visa_sponsorship?: boolean | null;
  relocation_support?: boolean | null;
  accepts_foreign_candidates?: boolean | null;
  origin_country_codes?: readonly string[] | null;
  min_experience_years?: number | null;
  min_education?: string | null;
  required_languages?: ReadonlyArray<{ language?: string | null; level?: string | null }> | null;
  skills?: readonly string[] | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  published_at?: string | null;
  closes_at?: string | null;
  organization?: { id?: string; name?: string; verified?: boolean } | null;
}

export interface MatchProfile {
  /** ISO codes resolved from the journey profile's free-text countries; null when unknown. */
  destinationCode: string | null;
  originCode: string | null;
  yearsOfExperience: number | null;
  /** Folded, lowercase words of the profession and field ("engenheiro civil"). */
  professionWords: readonly string[];
  /** Folded language names the member speaks ("portugues", "ingles", "english"). */
  spokenLanguages: readonly string[];
  /** Words the member typed in the search, folded. */
  queryWords?: readonly string[];
}

export type MatchReason =
  | "destination_match"
  | "visa_sponsorship"
  | "relocation_support"
  | "accepts_foreign_candidates"
  | "open_to_nationality"
  | "experience_ok"
  | "field_match"
  | "language_match"
  | "remote_work"
  | "verified_organization";

export type MatchBlocker =
  | "foreign_candidates_not_accepted"
  | "nationality_not_listed"
  | "experience_below_minimum"
  | "language_missing";

export interface JobMatch {
  job: MatchableJob;
  score: number;
  reasons: MatchReason[];
  blockers: MatchBlocker[];
}

const REASON_POINTS: Readonly<Record<MatchReason, number>> = {
  destination_match: 3,
  visa_sponsorship: 2,
  accepts_foreign_candidates: 2,
  open_to_nationality: 1,
  relocation_support: 1,
  field_match: 2,
  language_match: 1,
  experience_ok: 1,
  remote_work: 1,
  verified_organization: 1,
};

const BLOCKER_POINTS: Readonly<Record<MatchBlocker, number>> = {
  foreign_candidates_not_accepted: -4,
  nationality_not_listed: -2,
  experience_below_minimum: -1,
  language_missing: -1,
};

/** Lowercase, accents removed, words only. */
export function foldWords(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word.length >= 3);
}

/** Language names as the app languages write them, folded to one key. */
const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  portugues: "pt", portuguese: "pt", portugais: "pt", pt: "pt",
  ingles: "en", english: "en", anglais: "en", en: "en",
  frances: "fr", french: "fr", francais: "fr", fr: "fr",
  espanhol: "es", spanish: "es", espanol: "es", castelhano: "es", es: "es",
  suaili: "sw", swahili: "sw", kiswahili: "sw", sw: "sw",
  alemao: "de", german: "de", deutsch: "de", allemand: "de", aleman: "de", de: "de",
  italiano: "it", italian: "it", italien: "it", it: "it",
  arabe: "ar", arabic: "ar", ar: "ar",
  mandarim: "zh", chinese: "zh", chines: "zh", chinois: "zh", zh: "zh",
  neerlandes: "nl", dutch: "nl", holandes: "nl", nl: "nl",
};

export function languageKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // Not foldWords: an ISO code ("fr") is two letters and must survive.
  const words = value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);
  const joined = words.join(" ");
  if (!joined) return null;
  return LANGUAGE_ALIASES[joined] ?? LANGUAGE_ALIASES[words[0] ?? ""] ?? joined;
}

function stem(word: string): string {
  return word.slice(0, 6);
}

function wordsOverlap(a: readonly string[], b: readonly string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const stems = new Set(a.map(stem));
  return b.some((word) => stems.has(stem(word)));
}

export function scoreJob(job: MatchableJob, profile: MatchProfile): JobMatch {
  const reasons: MatchReason[] = [];
  const blockers: MatchBlocker[] = [];
  const country = typeof job.country_code === "string" ? job.country_code.toUpperCase() : null;

  if (profile.destinationCode && country === profile.destinationCode) reasons.push("destination_match");
  if (job.visa_sponsorship === true) reasons.push("visa_sponsorship");
  if (job.relocation_support === true) reasons.push("relocation_support");
  if (job.accepts_foreign_candidates === true) reasons.push("accepts_foreign_candidates");
  if (job.accepts_foreign_candidates === false && profile.originCode && country && profile.originCode !== country) blockers.push("foreign_candidates_not_accepted");

  const origins = (job.origin_country_codes ?? []).map((code) => String(code).toUpperCase()).filter(Boolean);
  if (origins.length > 0 && profile.originCode) {
    if (origins.includes(profile.originCode)) reasons.push("open_to_nationality");
    else blockers.push("nationality_not_listed");
  }

  if (typeof job.min_experience_years === "number" && job.min_experience_years > 0 && profile.yearsOfExperience !== null) {
    if (profile.yearsOfExperience >= job.min_experience_years) reasons.push("experience_ok");
    else blockers.push("experience_below_minimum");
  }

  const jobWords = [...foldWords(job.title), ...(job.skills ?? []).flatMap((skill) => foldWords(skill))];
  if (wordsOverlap(profile.professionWords, jobWords) || (profile.queryWords && wordsOverlap(profile.queryWords, jobWords))) reasons.push("field_match");

  const required = (job.required_languages ?? []).map((entry) => languageKey(entry?.language)).filter((key): key is string => !!key);
  if (required.length > 0 && profile.spokenLanguages.length > 0) {
    const spoken = new Set(profile.spokenLanguages.map((language) => languageKey(language) ?? language));
    const missing = required.filter((key) => !spoken.has(key));
    if (missing.length === 0) reasons.push("language_match");
    else blockers.push("language_missing");
  }

  if (job.workplace === "REMOTE") reasons.push("remote_work");
  if (job.organization?.verified === true) reasons.push("verified_organization");

  const score = reasons.reduce((sum, reason) => sum + REASON_POINTS[reason], 0)
    + blockers.reduce((sum, blocker) => sum + BLOCKER_POINTS[blocker], 0);
  return { job, score, reasons, blockers };
}

/** The best matches first; ties keep the newest publication first. */
export function rankJobs(jobs: readonly MatchableJob[], profile: MatchProfile, limit = 10): JobMatch[] {
  return jobs
    .map((job) => scoreJob(job, profile))
    .sort((a, b) => b.score - a.score || (b.job.published_at ?? "").localeCompare(a.job.published_at ?? ""))
    .slice(0, Math.max(1, Math.min(limit, 50)));
}
