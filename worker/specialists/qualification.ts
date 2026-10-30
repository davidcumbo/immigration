/**
 * Which of the eligible specialists is the most qualified for one member's case — the ranking
 * behind "o mais indicado", always shown with its reasons.
 *
 * The candidates are what the database's gate answered (panfilo_case_candidates): only the
 * specialists who may receive THIS member's request right now — the platform switch, the mode,
 * capacity, cooldowns, blocks and bans are the server's to judge, never read here — with the
 * facts the cached catalogue does not hold: the page's country, the owner's languages, the
 * verified reviews, when the page was made. The kind fit comes from the catalogue ranking
 * (matching.ts), handed in by id.
 *
 * Every reason is a code the page translates: the member reads why someone is first (the
 * ranking parameters are disclosed, as the rules require), and the model gets the same codes.
 * The score never reads ad spend, followers or a name — ties go to more reviews, then the
 * platform's verification, then the older page; never alphabetical order. Pure: no I/O.
 */
import { languageKey } from "../jobs/matching";

export interface CandidateFacts {
  id: string;
  /** The page's owner (the person the member would talk to), or null when the page has none. */
  ownerId: string | null;
  name: string;
  verified: boolean;
  /** The page's country, ISO, or null. */
  country: string | null;
  /** The owner's spoken languages, as written on their profile. */
  languages: string[];
  /** The average of the verified reviews (0–5), or null without any. */
  ratingAvg: number | null;
  ratingCount: number;
  /** When the page was made, ISO; null when the gate did not say. */
  createdAt: string | null;
}

export type CandidateReason = "exact_kind" | "verified" | "rating" | "country" | "language";

export interface RankedCandidate {
  candidate: CandidateFacts;
  score: number;
  reasons: CandidateReason[];
  /** Offers every kind of help the case asked for. */
  exact: boolean;
}

export interface QualificationInput {
  candidates: readonly CandidateFacts[];
  /** By specialist id: whether the catalogue says they offer the kind asked for, exactly or in part. Absent: no kind fit. */
  kindMatches: ReadonlyMap<string, { exact: boolean }>;
  /** The case's country, ISO (from the conversation), or null. */
  country: string | null;
  /** The conversation's language (pt, en, fr, es). */
  language: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNTRY = /^[A-Z]{2}$/;
const LANGUAGES_READ = 20;

const EXACT_KIND_POINTS = 100;
const PARTIAL_KIND_POINTS = 40;
const COUNTRY_POINTS = 30;
const VERIFIED_POINTS = 20;
const RATING_POINTS_MAX = 25;
/** Fewer reviews than this say nothing yet: a single five-star review never outranks a verified page. */
const RATING_REVIEWS_MIN = 3;
const LANGUAGE_POINTS = 10;

function cleanText(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

/** A row of panfilo_case_candidates → the facts the ranking reads; null when it is not a candidate. */
export function toCandidateFacts(row: Record<string, unknown>): CandidateFacts | null {
  if (typeof row.id !== "string" || !UUID.test(row.id)) return null;
  const name = cleanText(row.name, 120);
  if (!name) return null;
  const avg = typeof row.rating_avg === "number" && Number.isFinite(row.rating_avg) ? Math.min(5, Math.max(0, row.rating_avg)) : null;
  const count = typeof row.rating_count === "number" && Number.isInteger(row.rating_count) && row.rating_count > 0 ? row.rating_count : 0;
  return {
    id: row.id.toLowerCase(),
    ownerId: typeof row.owner_id === "string" && UUID.test(row.owner_id) ? row.owner_id.toLowerCase() : null,
    name,
    verified: row.verified === true,
    country: typeof row.country === "string" && COUNTRY.test(row.country) ? row.country : null,
    languages: Array.isArray(row.languages) ? row.languages.filter((value): value is string => typeof value === "string").slice(0, LANGUAGES_READ) : [],
    ratingAvg: count > 0 ? avg : null,
    ratingCount: count,
    createdAt: cleanText(row.created_at, 40),
  };
}

/** The rating's weight: the average, damped by how many reviews stand behind it (n / (n + 3)); nothing under three. */
export function ratingPoints(avg: number | null, count: number): number {
  if (avg === null || count < RATING_REVIEWS_MIN) return 0;
  return RATING_POINTS_MAX * (avg / 5) * (count / (count + 3));
}

/** Older first; a page whose date is unknown comes after one that is dated. */
function olderFirst(a: string | null, b: string | null): number {
  const left = a === null ? Number.POSITIVE_INFINITY : Date.parse(a);
  const right = b === null ? Number.POSITIVE_INFINITY : Date.parse(b);
  return (Number.isNaN(left) ? Number.POSITIVE_INFINITY : left) - (Number.isNaN(right) ? Number.POSITIVE_INFINITY : right);
}

function scoreCandidate(candidate: CandidateFacts, input: QualificationInput): RankedCandidate {
  const reasons: CandidateReason[] = [];
  let score = 0;
  const kind = input.kindMatches.get(candidate.id);
  const exact = kind?.exact === true;
  if (exact) {
    reasons.push("exact_kind");
    score += EXACT_KIND_POINTS;
  } else if (kind) {
    score += PARTIAL_KIND_POINTS;
  }
  if (input.country !== null && candidate.country === input.country) {
    reasons.push("country");
    score += COUNTRY_POINTS;
  }
  if (candidate.verified) {
    reasons.push("verified");
    score += VERIFIED_POINTS;
  }
  const rating = ratingPoints(candidate.ratingAvg, candidate.ratingCount);
  if (rating > 0) {
    reasons.push("rating");
    score += rating;
  }
  const spoken = languageKey(input.language) ?? input.language;
  if (candidate.languages.some((language) => languageKey(language) === spoken)) {
    reasons.push("language");
    score += LANGUAGE_POINTS;
  }
  return { candidate, score, reasons, exact };
}

/** The eligible specialists, the most qualified first. */
export function rankCandidates(input: QualificationInput): RankedCandidate[] {
  return input.candidates
    .map((candidate) => scoreCandidate(candidate, input))
    .sort((a, b) =>
      b.score - a.score
      || b.candidate.ratingCount - a.candidate.ratingCount
      || Number(b.candidate.verified) - Number(a.candidate.verified)
      || olderFirst(a.candidate.createdAt, b.candidate.createdAt));
}
