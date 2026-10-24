/**
 * The kind of case a member's emigration is — to work, to study, to join family, to invest or open a
 * business, to work remotely, to retire, or to visit — and what a HIMMIH video session must be about
 * to help with it. search_mentors uses it to put the video sessions (mentoring held in the platform's
 * own video call) that fit the member's case first.
 *
 * The case is read from the plan the member wrote, never guessed from who they are: the goal they
 * chose (journey_profiles.goal_type: "Estudo", "Trabalho", "Turismo", "Reagrupamento Familiar",
 * "Investimento", or the words of a plan Panfilo.ai registered), then the visa they named, then the
 * purpose they described. Portugal's national visa codes (D1…D8) are read in the visa field only.
 *
 * Every word table is stems (a prefix of a folded word, see foldWords) in the app's four languages;
 * every answer is a code. Pure: no I/O.
 */
import { foldWords } from "../jobs/matching";
import { stemsIn } from "./matching";

export type CaseKind = "work" | "study" | "family" | "business" | "nomad" | "retirement" | "tourism";

/**
 * Read in this order, so the more specific name wins: "trabalho remoto" is remote work, "estudo e
 * trabalho" is study, "visto de trabalho" is work.
 */
export const CASE_KINDS: readonly CaseKind[] = ["nomad", "family", "study", "business", "retirement", "tourism", "work"];

/** What each case is called in a goal, a visa or a purpose. */
const CASE_NAMES: Readonly<Record<CaseKind, readonly string[]>> = {
  nomad: ["nomad", "remot", "teletrab", "teletravail", "freelanc"],
  family: ["reagrup", "reunific", "regroup", "famil", "conjug", "spouse", "espos", "casament", "marriag", "mariage", "matrimon"],
  study: ["estud", "study", "studi", "etud", "universid", "universit", "faculdad", "mestrad", "master", "licenciat", "doutorament", "doctorad", "phd", "bolsa", "scholar", "beca", "bourse", "student", "aluno", "alumno"],
  business: ["invest", "inversi", "empreend", "emprend", "entrepren", "negoci", "business", "affaires", "empresa", "startup", "golden"],
  retirement: ["reform", "aposent", "retire", "retraite", "jubil", "pension", "passiv"],
  tourism: ["turism", "touris", "ferias", "vacation", "vacanc", "holiday", "lazer"],
  work: ["trabalh", "trabaj", "travail", "work", "emprego", "empleo", "emploi", "job", "laboral", "profission", "carreir", "career", "carrier"],
};

/** Portugal's national (D) visas, by number: D1 and D3 work, D2 own business, D4 and D5 study, D6 family, D7 own income, D8 remote work. */
const PT_VISA_CODES: Readonly<Record<string, CaseKind>> = {
  "1": "work", "2": "business", "3": "work", "4": "study", "5": "study", "6": "family", "7": "retirement", "8": "nomad",
};

/** What a video session must be about to help each case: words of its title and description, and the specialist's directory categories. */
const CASE_TOPICS: Readonly<Record<CaseKind, { stems: readonly string[]; categories: readonly string[] }>> = {
  work: {
    stems: ["trabalh", "trabaj", "travail", "emprego", "empleo", "emploi", "job", "carreir", "career", "carrier", "curricul", "resume", "entrevist", "interview", "entretien", "linkedin", "recrut", "recruit", "reclut", "reconhec", "equivalenc", "homolog", "contrat", "profission"],
    categories: ["internationalCareer", "localEmployability", "recruitment", "networking"],
  },
  study: {
    stems: ["estud", "study", "studi", "etud", "universid", "universit", "faculdad", "mestrad", "master", "licenciat", "doutorament", "doctorad", "phd", "bolsa", "scholar", "beca", "bourse", "candidatur", "admiss", "matricul", "motivac", "motivat", "idioma", "lingua", "language", "langue", "ielts", "toefl", "delf"],
    categories: ["education", "internationalSchools"],
  },
  family: {
    stems: ["reagrup", "reunific", "regroup", "famil", "conjug", "spouse", "espos", "casament", "marriag", "mariage", "matrimon", "filh", "child", "enfant", "hijo", "crianc", "escola", "school"],
    categories: ["spouseSupport", "childcare", "internationalSchools"],
  },
  business: {
    stems: ["invest", "inversi", "empreend", "emprend", "entrepren", "negoci", "business", "affaires", "empresa", "startup", "golden", "fiscal", "tribut", "impost", "taxat", "taxes", "contabil", "accounting"],
    categories: ["investments", "goldenVisa", "internationalBusiness", "accounting", "taxAdvisor", "internationalTaxation", "doubleTaxation"],
  },
  nomad: {
    stems: ["nomad", "remot", "teletrab", "teletravail", "freelanc", "coworking", "digital"],
    categories: ["digitalNomads", "remoteWork", "coworking"],
  },
  retirement: {
    stems: ["reform", "aposent", "retire", "retraite", "jubil", "pension", "passiv", "rendiment", "saude", "health", "sante", "salud", "seguro", "insuranc"],
    categories: ["expatFinances", "healthSystems", "internationalInsurance", "lifestylePlanning"],
  },
  tourism: {
    stems: ["turism", "touris", "ferias", "vacation", "vacanc", "holiday", "roteir", "itinerar", "schengen", "viage", "viaje", "voyage", "travel"],
    categories: ["travelAgency", "lifestylePlanning"],
  },
};

/** What helps any emigration, whatever its case: the visa and residence, the documents, the consulate, settling in. */
const IMMIGRATION_TOPICS = {
  stems: ["visto", "visa", "imigrac", "emigrac", "inmigrac", "immigrat", "residenc", "legaliz", "document", "consulad", "consular", "consulat", "entrevist", "interview", "nacionalid", "cidadan", "aima", "integrac", "integrat", "relocal", "mudanc"],
  categories: ["visaSpecialist", "lawyer", "legalAdvisory", "citizenship", "relocation", "consultant", "expatCoaching", "culturalIntegration", "mentorshipCategory", "immigrationAutomation"],
} as const;

export type CaseSource = "asked" | "goal" | "visa" | "purpose";

export interface MemberCase {
  kind: CaseKind;
  /** Where it was read: what the member or Panfilo.ai asked for, or the plan's goal, visa or purpose. */
  source: CaseSource;
}

export function isCaseKind(value: unknown): value is CaseKind {
  return typeof value === "string" && (CASE_KINDS as readonly string[]).includes(value);
}

/** The case some words name, or null. */
export function caseNamedIn(text: unknown): CaseKind | null {
  const words = foldWords(text);
  if (words.length === 0) return null;
  return CASE_KINDS.find((kind) => stemsIn(words, CASE_NAMES[kind])) ?? null;
}

/** The case a visa names: its words first, then a Portuguese D-visa code ("D7", "Visto D 4"). */
export function caseOfVisa(visa: unknown): CaseKind | null {
  const named = caseNamedIn(visa);
  if (named) return named;
  if (typeof visa !== "string") return null;
  const code = /(?:^|[^a-z0-9])d\s?-?([1-8])(?![0-9])/i.exec(visa);
  return code ? PT_VISA_CODES[code[1]] ?? null : null;
}

/** The member's case, as their plan says it: the goal, then the visa, then the purpose. Null when the plan does not say. */
export function caseOfPlan(plan: { goal_type?: unknown; visa_type?: unknown; purpose?: unknown } | null | undefined): MemberCase | null {
  if (!plan) return null;
  const goal = caseNamedIn(plan.goal_type);
  if (goal) return { kind: goal, source: "goal" };
  const visa = caseOfVisa(plan.visa_type);
  if (visa) return { kind: visa, source: "visa" };
  const purpose = caseNamedIn(plan.purpose);
  return purpose ? { kind: purpose, source: "purpose" } : null;
}

export type SessionFit = "case" | "immigration";

/**
 * What a session is about for this case: "case" when its title or description names the case's
 * topics, "immigration" when they name what helps any emigration. A session whose words say neither
 * ("Sessão de mentoria") is about the specialist's own area: the case's, or emigration's, or nothing
 * this member asked for (null).
 */
export function sessionFit(words: readonly string[], kind: CaseKind | null, categories: readonly string[] = []): SessionFit | null {
  if (kind && stemsIn(words, CASE_TOPICS[kind].stems)) return "case";
  if (stemsIn(words, IMMIGRATION_TOPICS.stems)) return "immigration";
  if (categoriesFitCase(categories, kind)) return "case";
  return categoriesFitImmigration(categories) ? "immigration" : null;
}

/** Whether a specialist's directory categories are the area of this case. */
export function categoriesFitCase(categories: readonly string[], kind: CaseKind | null): boolean {
  return kind !== null && categories.some((category) => CASE_TOPICS[kind].categories.includes(category));
}

/** Whether a specialist's directory categories are about emigration in general. */
export function categoriesFitImmigration(categories: readonly string[]): boolean {
  return categories.some((category) => (IMMIGRATION_TOPICS.categories as readonly string[]).includes(category));
}
