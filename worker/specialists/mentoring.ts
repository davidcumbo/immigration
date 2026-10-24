/**
 * Which HIMMIH specialists offer mentoring — a HIMMIH video session, or mentoring listed as what
 * they do — ranked for one member.
 *
 * A mentor here is a specialist of the directory (the cached business_profiles list) with at least
 * one listed service that books as a HIMMIH video call (services.video_mode optional/only, the
 * platform's own sessions: worker/mentoring), or listed under a mentoring category, or named so.
 * Then what the sessions are about for the member's case (caseKinds.ts: a session about work for a
 * work case, about the application for a study case…, or about emigration in general), the member's
 * destination and city (from the listed address) and the platform's verification. Every reason is a
 * code; pure, no I/O.
 */
import { foldWords } from "../jobs/matching";
import { sessionFit, type CaseKind, type SessionFit } from "./caseKinds";
import { addressCountry, stemsIn, type MatchableSpecialist } from "./matching";

export type VideoMode = "off" | "optional" | "only";

export interface MentoringService {
  id: string;
  business_id: string;
  title: string;
  /** What the specialist wrote about it, shortened: read to tell what the session is about, never shown. */
  description: string | null;
  video_mode: VideoMode;
  minutes: number | null;
  price: number | null;
  currency: string | null;
}

/** A video session as a mentor match carries it: what it is about for the member's case. */
export interface RankedSession extends MentoringService {
  fit: SessionFit | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MENTOR_CATEGORIES: readonly string[] = ["mentorshipCategory", "expatCoaching", "culturalIntegration"];
const MENTOR_STEMS: readonly string[] = ["mentor", "coach", "orientac", "orientad", "acompanh", "tutor"];
const SERVICES_SHOWN = 4;
const DESCRIPTION_READ = 240;

function cleanText(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

function amount(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** A cached services row → a service as mentoring reads it (video mode, length, price); null when it is not a service. */
export function toMentoringService(row: Record<string, unknown>): MentoringService | null {
  if (typeof row.id !== "string" || !UUID.test(row.id) || typeof row.business_id !== "string") return null;
  const title = cleanText(row.title, 120) ?? cleanText(row.name, 120);
  if (!title) return null;
  const mode = row.video_mode === "optional" || row.video_mode === "only" ? row.video_mode : "off";
  const minutes = amount(row.session_minutes);
  return {
    id: row.id,
    business_id: row.business_id,
    title,
    description: cleanText(row.description, DESCRIPTION_READ),
    video_mode: mode,
    minutes: minutes === null ? null : Math.trunc(minutes),
    price: amount(row.price),
    currency: cleanText(row.currency, 5)?.toUpperCase() ?? null,
  };
}

export interface MentorMatchProfile {
  destinationCode: string | null;
  cityWords: readonly string[];
  queryWords: readonly string[];
  /** The member's case (work, study, family…), when the plan or the request says it. */
  caseKind?: CaseKind | null;
}

export type MentorMatchReason =
  | "video_sessions" | "mentoring_listed" | "name_match" | "fits_case" | "immigration_topic" | "in_destination" | "in_city" | "verified";

export interface MentorMatch {
  specialist: MatchableSpecialist;
  /** The services that book as a HIMMIH video session, the ones about the member's case first. */
  videoServices: RankedSession[];
  country: string | null;
  score: number;
  reasons: MentorMatchReason[];
}

/** The sessions about the member's case first, then those about emigration, then the rest. */
const fitRank = (fit: SessionFit | null): number => (fit === "case" ? 0 : fit === "immigration" ? 1 : 2);

function scoreMentor(specialist: MatchableSpecialist, services: readonly MentoringService[], profile: MentorMatchProfile): MentorMatch | null {
  const caseKind = profile.caseKind ?? null;
  const videoServices: RankedSession[] = services
    .filter((service) => service.video_mode !== "off")
    .map((service) => ({ ...service, fit: sessionFit([...foldWords(service.title), ...foldWords(service.description)], caseKind, specialist.categories) }))
    // A stable sort: within the same fit, the order the specialist listed them.
    .sort((a, b) => fitRank(a.fit) - fitRank(b.fit));
  const words = [...foldWords(specialist.name), ...services.flatMap((service) => foldWords(service.title))];
  const listed = specialist.categories.some((category) => MENTOR_CATEGORIES.includes(category)) || stemsIn(words, MENTOR_STEMS);
  // Neither a video session nor mentoring listed: not a mentor, whatever else fits.
  if (videoServices.length === 0 && !listed) return null;
  const reasons: MentorMatchReason[] = [];
  let score = 0;
  if (videoServices.length > 0) {
    reasons.push("video_sessions");
    score += 40;
  }
  if (listed) {
    reasons.push("mentoring_listed");
    score += 30;
  }
  const query = profile.queryWords.filter((word) => word.length >= 3);
  if (query.length > 0) {
    const haystack = [...words, ...specialist.categories.flatMap((category) => foldWords(category))];
    if (!query.every((word) => haystack.some((candidate) => candidate.startsWith(word)))) return null;
    reasons.push("name_match");
    score += 40;
  }
  // What the video sessions are about, for this case: a session about the case itself counts most — more
  // than where the specialist is, since a video session is held from anywhere; one about emigration in
  // general helps any case.
  if (videoServices.some((service) => service.fit === "case")) {
    reasons.push("fits_case");
    score += 60;
  } else if (videoServices.some((service) => service.fit === "immigration")) {
    reasons.push("immigration_topic");
    score += 10;
  }
  const country = addressCountry(specialist.address);
  if (profile.destinationCode !== null && country === profile.destinationCode) {
    reasons.push("in_destination");
    score += 25;
  }
  const addressWords = foldWords(specialist.address);
  if (profile.cityWords.length > 0 && profile.cityWords.every((word) => addressWords.includes(word))) {
    reasons.push("in_city");
    score += 10;
  }
  if (specialist.verified) {
    reasons.push("verified");
    score += 5;
  }
  return { specialist, videoServices: videoServices.slice(0, SERVICES_SHOWN), country, score, reasons };
}

/** The mentors that fit, best first; a specialist who offers no mentoring is left out. */
export function rankMentors(specialists: readonly MatchableSpecialist[], services: readonly MentoringService[], profile: MentorMatchProfile, limit = 10): MentorMatch[] {
  const byBusiness = new Map<string, MentoringService[]>();
  for (const service of services) {
    const list = byBusiness.get(service.business_id) ?? [];
    list.push(service);
    byBusiness.set(service.business_id, list);
  }
  return specialists
    .map((specialist) => scoreMentor(specialist, byBusiness.get(specialist.id) ?? [], profile))
    .filter((match): match is MentorMatch => match !== null)
    .sort((a, b) => b.score - a.score || Number(b.specialist.verified) - Number(a.specialist.verified) || a.specialist.name.localeCompare(b.specialist.name))
    .slice(0, Math.max(1, Math.min(limit, 50)));
}
