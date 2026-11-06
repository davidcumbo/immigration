/**
 * Which HIMMIH specialists fit what a member asks for — the exact one first.
 *
 * A member asks for a kind of help ("advogado de emigração", "tradutora juramentada", "agência
 * de vistos"). Each kind is a set of word stems in the four app languages (the same table the
 * discovery chat reads), and a specialist has the kinds its listed categories, its name and its
 * services' titles say. "Advogado da emigração" asks for two kinds, lawyer and visa; a specialist
 * listed as both is the exact answer, one listed as only one of them is "of the right area".
 * Then the place: a specialist whose address names the member's destination country (and city),
 * and the platform's own verification.
 *
 * Every reason is a code the page translates, never prose from a model. Pure: no I/O, shared by
 * the Panfilo.ai tool and the dashboard's quick action, tested without a database.
 */
import { countryCodeFromText } from "../../src/lib/ads/geoNames";
import { foldWords } from "../jobs/matching";

export type HelpKind = "lawyer" | "translator" | "consultant" | "agency" | "language" | "visa" | "banking";

/** What each kind of help is called, as stems (prefix of a folded word), in pt/en/fr/es. */
export const HELP_KINDS: Readonly<Record<HelpKind, readonly string[]>> = {
  lawyer: ["advogad", "advocac", "abogad", "avocat", "lawyer", "attorne", "juridic", "solicitad"],
  translator: ["tradut", "traduc", "translat", "traduct", "apostil", "juramentad", "sworn"],
  consultant: ["consult", "assesso", "asesor", "conseill", "mentor"],
  agency: ["agenci", "agency", "agence", "despach"],
  language: ["idioma", "lingua", "language", "langue", "ielts", "toefl", "delf"],
  visa: ["visto", "visa", "imigrac", "emigrac", "inmigrac", "immigrat", "residenc", "cidadan", "nacionalid", "legaliz",
    "reagrup", "cplp", "vfs", "nif", "niss", "aima", "agendament"],
  banking: ["bancari", "banco", "bank"],
};

export const HELP_KIND_IDS: readonly HelpKind[] = Object.keys(HELP_KINDS) as HelpKind[];

/** The directory's category keys (src/lib/specialistCategories.ts) that mean each kind of help. */
export const KIND_CATEGORIES: Readonly<Record<HelpKind, readonly string[]>> = {
  lawyer: ["lawyer", "legalAdvisory"],
  // Citizenship and golden-visa pages answer a visa case: a member asking for "visto" or "nacionalidade" means them too.
  visa: ["visaSpecialist", "relocation", "citizenship", "goldenVisa"],
  consultant: ["consultant", "expatCoaching", "mentorshipCategory", "culturalIntegration", "compliance"],
  translator: ["translation"],
  agency: ["travelAgency", "recruitment", "expatConcierge", "logistics"],
  language: ["education"],
  banking: ["bankAccounts", "expatFinances", "accounting", "taxAdvisor", "internationalTaxation", "doubleTaxation", "investments"],
};

export function stemsIn(words: readonly string[], stems: readonly string[]): boolean {
  return words.some((word) => stems.some((stem) => word.startsWith(stem)));
}

/** The kinds of help some words ask for ("advogado de emigração" → lawyer and visa). */
export function kindsAsked(words: readonly string[]): HelpKind[] {
  return HELP_KIND_IDS.filter((kind) => stemsIn(words, HELP_KINDS[kind]));
}

export interface MatchableSpecialist {
  id: string;
  name: string;
  /** The directory's category keys ("lawyer", "visaSpecialist"…), the legacy single one included. */
  categories: string[];
  /** The specialist's own address as listed ("Lisboa, Portugal"), or null. */
  address: string | null;
  verified: boolean;
}

export interface SpecialistService {
  id: string;
  business_id: string;
  title: string;
}

export interface SpecialistMatchProfile {
  /** The member's destination, ISO; null when unknown. */
  destinationCode: string | null;
  /** Folded words of the city asked for, if any. */
  cityWords: readonly string[];
  /** The kinds of help asked for; none means "a specialist for my destination". */
  kinds: readonly HelpKind[];
}

export type SpecialistMatchReason = "exact_match" | "kind_match" | "in_destination" | "in_city" | "verified";

export interface SpecialistMatch {
  specialist: MatchableSpecialist;
  /** Every kind of help the specialist offers, by its categories, name and services. */
  kinds: HelpKind[];
  /** Up to three of the specialist's listed services. */
  services: string[];
  /** The country the address names, ISO, or null. */
  country: string | null;
  score: number;
  reasons: SpecialistMatchReason[];
  /** Offers every kind of help that was asked for. */
  exact: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SERVICES_SHOWN = 3;

/** Trimmed and at most `max` long, cut between words: half an address or a number left at the cut would still read as one. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const atWord = cut.replace(/\s+\S*$/u, "");
  return atWord !== cut ? atWord : text.slice(0, max);
}

/** A cached business_profiles row → the shape the ranking reads; null when it is not a specialist. */
export function toMatchableSpecialist(row: Record<string, unknown>): MatchableSpecialist | null {
  if (typeof row.id !== "string" || !UUID.test(row.id)) return null;
  const name = cleanText(row.business_name, 120);
  if (!name) return null;
  const listed = Array.isArray(row.categories) ? row.categories.filter((value): value is string => typeof value === "string") : [];
  const legacy = cleanText(row.category, 40);
  const categories = [...new Set([...listed, ...(legacy ? [legacy] : [])].map((value) => value.trim()).filter(Boolean))].slice(0, 20);
  return { id: row.id, name, categories, address: cleanText(row.address, 160), verified: row.is_verified === true };
}

/** A cached services row → one listed service of a specialist; null when it is not one. */
export function toSpecialistService(row: Record<string, unknown>): SpecialistService | null {
  if (typeof row.id !== "string" || !UUID.test(row.id) || typeof row.business_id !== "string") return null;
  const title = cleanText(row.title, 120) ?? cleanText(row.name, 120);
  return title ? { id: row.id, business_id: row.business_id, title } : null;
}

/** The country an address names ("Lisboa, Portugal" → PT; "Rua Augusta 10" → null). */
export function addressCountry(address: string | null): string | null {
  if (!address) return null;
  const parts = [address, ...address.split(/[,|;/\n–-]+/)].map((part) => part.trim()).filter(Boolean);
  for (const part of parts.reverse()) {
    const code = countryCodeFromText(part);
    if (code) return code;
  }
  return null;
}

/** Every kind of help a specialist offers, by what they listed. */
export function specialistKinds(specialist: MatchableSpecialist, services: readonly SpecialistService[]): HelpKind[] {
  const words = [
    ...foldWords(specialist.name),
    ...specialist.categories.flatMap((category) => foldWords(category)),
    ...services.flatMap((service) => foldWords(service.title)),
  ];
  return HELP_KIND_IDS.filter((kind) =>
    specialist.categories.some((category) => KIND_CATEGORIES[kind].includes(category)) || stemsIn(words, HELP_KINDS[kind]));
}

function scoreSpecialist(specialist: MatchableSpecialist, services: readonly SpecialistService[], profile: SpecialistMatchProfile): SpecialistMatch | null {
  const kinds = specialistKinds(specialist, services);
  const reasons: SpecialistMatchReason[] = [];
  let score = 0;
  let exact = false;
  if (profile.kinds.length > 0) {
    const matched = profile.kinds.filter((kind) => kinds.includes(kind));
    // Not the kind of help that was asked for: not an answer, whatever else fits.
    if (matched.length === 0) return null;
    exact = matched.length === profile.kinds.length;
    if (exact) {
      reasons.push("exact_match");
      score += 100;
    } else {
      reasons.push("kind_match");
      score += 40 * matched.length;
    }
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
  // With nothing asked and nothing in common, a specialist is still one of the platform's: listed last.
  return { specialist, kinds, services: services.slice(0, SERVICES_SHOWN).map((service) => service.title), country, score, reasons, exact };
}

/** The specialists that fit, best first; one not of the kind asked for is left out. */
export function rankSpecialists(
  specialists: readonly MatchableSpecialist[],
  services: readonly SpecialistService[],
  profile: SpecialistMatchProfile,
  limit = 10,
): SpecialistMatch[] {
  const byBusiness = new Map<string, SpecialistService[]>();
  for (const service of services) {
    const list = byBusiness.get(service.business_id) ?? [];
    list.push(service);
    byBusiness.set(service.business_id, list);
  }
  return specialists
    .map((specialist) => scoreSpecialist(specialist, byBusiness.get(specialist.id) ?? [], profile))
    .filter((match): match is SpecialistMatch => match !== null)
    .sort((a, b) => b.score - a.score || Number(b.specialist.verified) - Number(a.specialist.verified) || a.specialist.name.localeCompare(b.specialist.name))
    .slice(0, Math.max(1, Math.min(limit, 50)));
}
