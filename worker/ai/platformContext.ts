/**
 * What the platform has for what the user said — the items Panfilo may point to in its next
 * answer (src/lib/panfiloPlatform.ts formats them for the prompt and holds the rules).
 *
 * THE OWNER'S RULE: it depends on the conversation, and on the interest the user shows in it —
 * never on the destination, origin or purpose saved in their profile, and never only after the
 * opening check. So nothing here reads the profile:
 *   - WHAT to look for comes from the message being answered ("tem empregos?", "preciso de um
 *     advogado"); a short follow-up ("e em Lisboa?") carries the need of the message before it;
 *   - WHERE comes from the user's own words: the countries and cities in the message being
 *     answered, or else in their latest message that named one ("quero trabalhar em Paris", then
 *     "e alojamento?" looks for a place in Paris).
 * When the user named a place and nothing there fits, nothing is offered: Panfilo says so instead
 * of showing something elsewhere. When they named none, the few items shown come from every place
 * there is, and Panfilo is told how many there are where (PlatformSpread) — "tem empregos?" is
 * answered with what the platform has, never with what fits the destination saved in the profile.
 *
 * Each need is one bounded query, all in parallel, then ONE hydration through the platform search
 * (search_hydrate_v1) — the call the search page makes — so blocked authors, unpublished items and
 * closed jobs never come back, and every link is the one the platform builds itself. Any failure,
 * or taking longer than PLATFORM_BUDGET_MS, means no items: never a failed or slow turn.
 */

import { countriesInText, countryCodeFromText } from "../../src/lib/ads/geoNames";
import {
  cleanItemText,
  EMPTY_PLATFORM_FINDING,
  isPlatformItemLink,
  type PlatformFinding,
  type PlatformItem,
  type PlatformItemKind,
  type PlatformNeed,
  type PlatformSpread,
} from "../../src/lib/panfiloPlatform";
import { callUserRpc, callUserSelect, type SupabaseRpcEnv } from "../supabaseRpc";

/** The longest a turn waits for the platform before answering without it. */
export const PLATFORM_BUDGET_MS = 2_500;

// ---------------------------------------------------------------------------------------
// Reading the conversation
// ---------------------------------------------------------------------------------------

/** Lowercase, accents removed, anything not a letter or digit as one space. */
export function foldText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const MAX_MESSAGE = 2_000;

interface Lexicon {
  /** Whole words, folded. */
  words: readonly string[];
  /** Phrases, folded, matched on word boundaries. */
  phrases: readonly string[];
}

/** pt · en · es · fr. Precise rather than eager: a need found by mistake costs the user a list they did not ask for. */
const NEEDS: Readonly<Record<PlatformNeed, Lexicon>> = {
  jobs: {
    words: [
      "emprego", "empregos", "vaga", "vagas", "job", "jobs", "vacancy", "vacancies", "hiring", "empleo", "empleos",
      "vacante", "vacantes", "emploi", "emplois", "cv", "curriculo", "curriculum", "resume",
    ],
    phrases: [
      "quero trabalhar", "vou trabalhar", "procuro trabalho", "procurar trabalho", "arranjar trabalho", "encontrar trabalho",
      "arranjar emprego", "trabalhar em", "trabalhar no", "trabalhar na", "trabalhar nos", "trabalhar nas",
      "oportunidade de trabalho", "oportunidades de trabalho", "oferta de trabalho", "ofertas de trabalho",
      "want to work", "looking for work", "find work", "find a job", "work in", "working in",
      "quiero trabajar", "busco trabajo", "buscar trabajo", "trabajar en",
      "je veux travailler", "chercher du travail", "trouver du travail", "travailler en", "travailler a", "travailler au",
    ],
  },
  housing: {
    words: [
      "alojamento", "alojamentos", "quarto", "quartos", "apartamento", "apartamentos", "moradia", "arrendar", "arrendamento",
      "alugar", "aluguer", "aluguel", "hostel", "hotel", "accommodation", "housing", "rent", "renting", "room", "rooms",
      "flat", "apartment", "apartments", "studio", "lodging", "alojamiento", "alquiler", "alquilar", "habitacion",
      "vivienda", "logement", "loyer", "louer", "chambre", "appartement", "hebergement",
    ],
    phrases: [
      "procuro casa", "encontrar casa", "arranjar casa", "alugar casa", "arrendar casa", "casa para", "onde morar",
      "onde vou morar", "onde ficar", "onde vou ficar", "onde dormir", "where to stay", "where to live", "place to stay",
      "donde vivir", "donde quedarme", "ou loger", "ou habiter",
    ],
  },
  community: {
    words: [
      "comunidade", "comunidades", "grupo", "grupos", "community", "communities", "group", "groups", "comunidad",
      "communaute", "communautes", "groupe", "groupes", "diaspora", "compatriotas", "compatriots", "compatriotes",
      "expatriados", "expats", "expat",
    ],
    phrases: [
      "conhecer pessoas", "fazer amigos", "conhecer gente", "meet people", "make friends", "conocer gente", "hacer amigos",
      "rencontrer des gens", "se faire des amis",
    ],
  },
  specialists: {
    words: [
      "advogado", "advogada", "advogados", "advocacia", "abogado", "abogada", "abogados", "avocat", "avocate", "avocats",
      "lawyer", "lawyers", "attorney", "solicitador", "consultor", "consultora", "consultoria", "consultant", "consultants",
      "tradutor", "tradutora", "tradutores", "traducao", "traducoes", "translator", "translation", "traductor",
      "traduccion", "traducteur", "traduction", "apostila", "apostilha", "apostille", "apostilla", "legalizacao",
      "legalization", "legalisation", "legalizacion", "notario", "notary", "notaire", "especialista", "especialistas",
      "specialist", "specialists", "specialiste", "agencia", "agencias", "agency", "agence", "despachante", "mentoria",
      "mentor", "gestoria",
    ],
    phrases: ["ajuda profissional", "professional help", "ayuda profesional", "aide professionnelle"],
  },
  articles: {
    words: [
      "artigo", "artigos", "noticia", "noticias", "guia", "guias", "article", "articles", "news", "guide", "guides",
      "articulo", "articulos", "actualite", "actualites",
    ],
    phrases: [],
  },
  education: {
    words: [
      "scholarship", "scholarships", "beca", "becas", "bourse", "bourses", "universidade", "universidades", "university",
      "universities", "universidad", "universite", "faculdade", "mestrado", "master", "masters", "licenciatura",
      "doutoramento", "doutorado", "phd", "propinas", "tuition",
    ],
    phrases: [
      "bolsa de estudo", "bolsas de estudo", "bolsa de estudos", "bolsas de estudos", "quero estudar", "vou estudar",
      "estudar em", "estudar no", "estudar na", "want to study", "study in", "quiero estudiar", "estudiar en",
      "je veux etudier", "etudier en", "etudier a",
    ],
  },
  events: {
    // Never "encontro" (also "I find"), "feira" (also "segunda-feira"), "festa" or "jantar".
    words: [
      "evento", "eventos", "event", "events", "evenement", "evenements", "meetup", "meetups", "convivio", "convivios",
      "workshop", "workshops", "palestra", "palestras", "conferencia", "conferencias",
    ],
    phrases: [],
  },
  destination: {
    words: [],
    phrases: [
      "viver em", "viver no", "viver na", "morar em", "morar no", "morar na", "custo de vida", "como e viver", "clima em",
      "clima no", "clima na", "living in", "live in", "cost of living", "vivir en", "costo de vida", "coste de vida",
      "vivre en", "vivre au", "vivre a", "cout de la vie",
    ],
  },
};

/** A work visa is a question about a visa, not a job hunt: removed before the needs are read. */
const VISA_PHRASES = [
  "visto de trabalho", "vistos de trabalho", "autorizacao de trabalho", "autorizacao de residencia", "titulo de residencia",
  "work visa", "work permit", "residence permit", "visa de trabajo", "permiso de trabajo", "visa de travail", "permis de travail",
];

/** Procedures the platform's specialists offer as services: the user naming one may want them. */
const PROCEDURE_TERMS = ["vfs", "nif", "niss", "nie", "aima", "cplp", "equivalencia", "reagrupamento"];

/** Topics an article may cover; the most specific one present is the one looked up. */
const ARTICLE_TOPICS = [
  "reagrupamento familiar", "manifestacao de interesse", "autorizacao de residencia", "carta de conducao", "conta bancaria",
  "custo de vida", "seguro de saude", "equivalencia", "nacionalidade", "cidadania", "reagrupamento", "residencia", "aima",
  "sef", "niss", "nif", "irs", "impostos", "visto", "vistos", "visa", "citizenship", "residency", "taxes", "insurance",
];

const QUESTION_WORDS = ["como", "qual", "quais", "quanto", "quantos", "onde", "quando", "porque", "how", "what", "which",
  "where", "when", "why", "cuanto", "donde", "cuando", "comment", "quel", "quelle", "quels", "combien", "ou", "pourquoi"];

function haystackOf(text: string): string {
  return ` ${foldText(text.slice(0, MAX_MESSAGE))} `;
}

function hasPhrase(haystack: string, phrase: string): boolean {
  return haystack.includes(` ${phrase} `);
}

function needsIn(text: string): PlatformNeed[] {
  let haystack = haystackOf(text);
  for (const phrase of VISA_PHRASES) haystack = haystack.split(` ${phrase} `).join(" ");
  const found: PlatformNeed[] = [];
  for (const [need, lexicon] of Object.entries(NEEDS) as [PlatformNeed, Lexicon][]) {
    if (lexicon.words.some((word) => hasPhrase(haystack, word)) || lexicon.phrases.some((phrase) => hasPhrase(haystack, phrase))) {
      found.push(need);
    }
  }
  if (!found.includes("specialists") && PROCEDURE_TERMS.some((term) => hasPhrase(haystack, term))) found.push("specialists");
  if (!found.includes("articles") && articleTopicIn(text) && isQuestion(text)) found.push("articles");
  return found;
}

function articleTopicIn(text: string): string | null {
  const haystack = haystackOf(text);
  return ARTICLE_TOPICS.find((topic) => hasPhrase(haystack, topic)) ?? null;
}

function isQuestion(text: string): boolean {
  if (text.includes("?")) return true;
  const words = foldText(text).split(" ");
  return words.length > 0 && QUESTION_WORDS.includes(words[0]);
}

/**
 * Cities people emigrate to and from, with their country — so "Paris" also means France (its
 * groups, its country page) and a lowercase "paris" is still a place. Never a city that is also a
 * common word in one of the four languages ("Praia" is a beach, "Chaves" are keys, "Nice" is nice).
 */
const CITIES: Readonly<Record<string, string>> = {
  lisboa: "PT", lisbon: "PT", lisbonne: "PT", porto: "PT", oporto: "PT", braga: "PT", coimbra: "PT", faro: "PT",
  aveiro: "PT", setubal: "PT", funchal: "PT", evora: "PT", leiria: "PT", viseu: "PT",
  paris: "FR", lyon: "FR", marselha: "FR", marseille: "FR", toulouse: "FR", bordeus: "FR", bordeaux: "FR", lille: "FR",
  nantes: "FR", estrasburgo: "FR", strasbourg: "FR",
  madrid: "ES", barcelona: "ES", sevilha: "ES", sevilla: "ES", malaga: "ES", bilbau: "ES", bilbao: "ES",
  londres: "GB", london: "GB", manchester: "GB", birmingham: "GB", liverpool: "GB", edimburgo: "GB", edinburgh: "GB",
  berlim: "DE", berlin: "DE", munique: "DE", munich: "DE", munchen: "DE", hamburgo: "DE", hamburg: "DE", frankfurt: "DE",
  bruxelas: "BE", bruxelles: "BE", brussels: "BE", antuerpia: "BE", antwerp: "BE", anvers: "BE",
  amesterdao: "NL", amsterdam: "NL", roterdao: "NL", rotterdam: "NL",
  genebra: "CH", geneve: "CH", geneva: "CH", zurique: "CH", zurich: "CH", lausana: "CH", lausanne: "CH",
  roma: "IT", rome: "IT", milao: "IT", milano: "IT", milan: "IT", dublin: "IE",
  toronto: "CA", montreal: "CA", vancouver: "CA", calgary: "CA", ottawa: "CA", otava: "CA",
  "nova iorque": "US", "nova york": "US", "new york": "US", "nueva york": "US", boston: "US", miami: "US", newark: "US",
  "los angeles": "US", chicago: "US", houston: "US",
  "sao paulo": "BR", "rio de janeiro": "BR", brasilia: "BR", "belo horizonte": "BR", curitiba: "BR", recife: "BR",
  fortaleza: "BR", luanda: "AO", cabinda: "AO", benguela: "AO", huambo: "AO", lobito: "AO", lubango: "AO",
  maputo: "MZ", nampula: "MZ", mindelo: "CV", bissau: "GW", dubai: "AE", "abu dhabi": "AE", doha: "QA",
  sydney: "AU", melbourne: "AU",
};

const MONTHS_AND_DAYS = new Set([
  "janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
  "enero", "febrero", "marzo", "mayo", "junio", "julio", "septiembre", "octubre", "noviembre", "diciembre",
  "janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre",
  "segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo", "monday", "tuesday", "wednesday", "thursday",
  "friday", "saturday", "sunday", "lunes", "martes", "miercoles", "jueves", "viernes", "lundi", "mardi", "mercredi",
  "jeudi", "vendredi", "samedi", "dimanche", "ingles", "frances", "portugues", "espanhol", "english", "french",
]);

/** "em Chaves", "in Leeds", "à Lyon": a capitalised name after a place preposition. */
const NAMED_PLACE = /(?:^|[\s,(])(?:em|no|na|nos|nas|para|in|to|at|en|a|à|au|aux|dans)\s+(\p{Lu}[\p{L}'’-]+(?:\s+(?:de|do|da|del|du)\s+\p{Lu}[\p{L}'’-]+|\s+\p{Lu}[\p{L}'’-]+)?)/gu;

/** Where the user is talking about: where they are going, and where they come from. */
export interface PlatformPlaces {
  /** Countries (ISO) the user is going to or asking about — where items must be. */
  countries: string[];
  /** Folded names that may be a city in an item ("paris", "chaves"). */
  names: string[];
  /** A place the platform knows for certain (a country, or a city in CITIES): an item must be there. */
  certain: boolean;
  /** Countries (ISO) the user said they come from or live in now ("sou de Angola"): for their groups, never for jobs or homes. */
  origins: string[];
  /** The place as the user wrote it, with its country — "Lisboa (Portugal)", "França" — or ''. */
  label: string;
}

/** "Sou de Angola", "vivo em Luanda", "I am from Brazil": where the user is, not where they are going. */
const ORIGIN_PHRASE = new RegExp(
  ` (?:${[
    "sou de", "sou do", "sou da", "venho de", "venho do", "venho da", "nasci em", "nasci no", "nasci na", "natural de",
    "natural do", "natural da", "vivo em", "vivo no", "vivo na", "moro em", "moro no", "moro na",
    "i am from", "i m from", "i come from", "i live in", "i was born in",
    "soy de", "vengo de", "naci en", "vivo en",
    "je suis de", "je viens de", "je viens du", "je suis ne a", "je suis nee a", "je suis ne en", "je suis nee en",
    "j habite a", "j habite en", "je vis a", "je vis en",
  ].join("|")}) ((?:[a-z]+ ?){1,4})`,
  "g",
);

function originsIn(haystack: string): { countries: string[]; cities: string[] } {
  const countries: string[] = [];
  const cities: string[] = [];
  for (const match of haystack.matchAll(ORIGIN_PHRASE)) {
    const words = ` ${match[1].trim()} `;
    const city = Object.keys(CITIES).find((name) => words.startsWith(` ${name} `));
    const code = city ? CITIES[city] : countriesInText(words)[0];
    if (city && !cities.includes(city)) cities.push(city);
    if (code && !countries.includes(code)) countries.push(code);
  }
  return { countries, cities };
}

function placesIn(text: string): PlatformPlaces {
  const bounded = text.slice(0, MAX_MESSAGE);
  const haystack = haystackOf(bounded);
  const origin = originsIn(haystack);
  const countries: string[] = [];
  const names: string[] = [];
  let certain = false;
  for (const code of countriesInText(bounded)) {
    if (origin.countries.includes(code)) continue;
    countries.push(code);
    certain = true;
  }
  for (const [city, country] of Object.entries(CITIES)) {
    if (!hasPhrase(haystack, city) || origin.cities.includes(city)) continue;
    names.push(city);
    if (!countries.includes(country)) countries.push(country);
    certain = true;
  }
  for (const match of bounded.matchAll(NAMED_PLACE)) {
    const name = foldText(match[1]);
    if (!name || MONTHS_AND_DAYS.has(name.split(" ")[0]) || names.includes(name) || origin.cities.includes(name)) continue;
    names.push(name);
  }
  return { countries, names, certain, origins: origin.countries, label: placeLabel(bounded, names, countries) };
}

/** The words of a message a folded name came from, as the user wrote them ("São Paulo"). */
function writtenAs(text: string, folded: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  const size = folded.split(" ").length;
  for (let index = 0; index + size <= words.length; index += 1) {
    const written = words.slice(index, index + size).join(" ");
    if (foldText(written) === folded) return written.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
  }
  return folded;
}

/** "Lisboa (Portugal)", "França", "Paris (França), Portugal": what Panfilo is told the user named. */
function placeLabel(text: string, names: readonly string[], countries: readonly string[]): string {
  const parts: string[] = [];
  const add = (part: string) => {
    if (part && !parts.some((known) => foldText(known) === foldText(part))) parts.push(part);
  };
  for (const name of names) {
    const country = CITIES[name];
    add(country ? `${writtenAs(text, name)} (${countryNamePt(country)})` : writtenAs(text, name));
  }
  for (const code of countries) {
    const named = countryNamePt(code);
    if (!names.some((name) => CITIES[name] === code || foldText(named) === name)) add(named);
  }
  return cleanItemText(parts.join(", "), 80);
}

/** What to look for, and where — read from the user's own messages (oldest first, the one being answered last). */
export interface PlatformQuery {
  needs: PlatformNeed[];
  places: PlatformPlaces;
  /** Folded words (5+ letters) of the user's latest messages, for matching titles ("pedreiro", "angolanos"). */
  words: string[];
  /** Every folded word (3+ letters) of the last two messages, for the kind of help asked ("nif", "vfs", "advogado"). */
  terms: string[];
  /** The topic an article search uses, when the user asked about one. */
  articleTopic: string | null;
}

const WORD_STOPLIST = new Set([
  "para", "como", "quero", "queria", "estou", "tenho", "posso", "pode", "sobre", "aqui", "plataforma", "himmih", "voce",
  "voces", "isso", "esse", "essa", "este", "esta", "onde", "quais", "qual", "muito", "mais", "obrigado", "obrigada",
  "with", "that", "this", "have", "want", "where", "what", "there", "about", "would", "could", "please", "thanks",
  "quiero", "tengo", "donde", "gracias", "avec", "pour", "dans", "merci", "trabalhar", "trabalho", "emprego", "empregos",
]);

export function readPlatformQuery(userMessages: readonly string[]): PlatformQuery {
  const recent = userMessages.slice(-4).map((message) => message.slice(0, MAX_MESSAGE));
  const current = recent[recent.length - 1] ?? "";
  let needs = needsIn(current);
  // A short follow-up ("e em Lisboa?", "and rooms?") continues the request before it.
  if (needs.length === 0 && recent.length >= 2 && foldText(current).split(" ").length <= 8) {
    needs = needsIn(recent[recent.length - 2]);
  }
  // Where: the message being answered, or else the latest one that named a place. Where the user
  // comes from is gathered from all their latest messages — only their groups use it.
  const read = recent.map(placesIn);
  let places: PlatformPlaces = { countries: [], names: [], certain: false, origins: [], label: "" };
  for (let index = read.length - 1; index >= 0; index -= 1) {
    if (read[index].countries.length > 0 || read[index].names.length > 0) {
      places = { ...read[index] };
      break;
    }
  }
  places.origins = [...new Set(read.flatMap((found) => found.origins))];
  // Groups are "<people> em <country>" and a country page is one country: without a country from
  // the conversation neither can be chosen, and Panfilo points to the section instead of saying
  // that nothing exists.
  if (places.countries.length === 0 && places.origins.length === 0) needs = needs.filter((need) => need !== "community");
  if (places.countries.length === 0) needs = needs.filter((need) => need !== "destination");
  const words = [...new Set(recent.slice(-3).flatMap((message) => foldText(message).split(" ")))]
    .filter((word) => word.length >= 5 && !WORD_STOPLIST.has(word));
  const terms = [...new Set(recent.slice(-2).flatMap((message) => foldText(message).split(" ")))].filter((word) => word.length >= 3);
  const topicSource = [...recent].reverse().find((message) => articleTopicIn(message)) ?? "";
  return {
    needs: needs.slice(0, 3),
    places,
    words,
    terms,
    articleTopic: needs.includes("articles") ? articleTopicIn(current) ?? articleTopicIn(topicSource) : null,
  };
}

// ---------------------------------------------------------------------------------------
// Looking it up
// ---------------------------------------------------------------------------------------

/** The search index's names for the item types Panfilo uses (worker/search/registry.ts). */
type SearchType = "job" | "accommodation" | "community_group" | "business" | "service" | "scholarship" | "event" | "blog_post" | "country";

export interface SearchCandidate {
  t: SearchType;
  id: string;
  s: number;
}

/** What search_hydrate_v1 returns for one candidate (only the fields used here). */
export interface HydratedRow {
  type: string;
  id: string;
  title: string | null;
  link: string;
  location: string | null;
  category: string | null;
  meta: Record<string, unknown> | null;
}

/** Every read the lookup makes, as the user. Injected, so the rules are tested without a database. */
export interface PlatformSources {
  /** talent_list_open_jobs (newest first). Null on failure. */
  openJobs(country: string | null): Promise<Record<string, unknown>[] | null>;
  /** A PostgREST read (everything after /rest/v1/). Null on failure. */
  select(query: string): Promise<Record<string, unknown>[] | null>;
  /** search_candidates_v1 — the platform search's candidate step (blocked owners already out). */
  searchCandidates(query: string, types: readonly SearchType[], limit: number): Promise<SearchCandidate[] | null>;
  /** search_hydrate_v1 — authorization, moderation and the canonical link. Null on failure. */
  hydrate(candidates: readonly SearchCandidate[]): Promise<HydratedRow[] | null>;
}

interface Candidate extends SearchCandidate {
  kind: PlatformItemKind;
  need: PlatformNeed;
  facts: string[];
}

/** What one need's lookup found: the candidates, and — when no place narrowed it — what there is where. */
interface Lookup {
  candidates: Candidate[];
  spread?: PlatformSpread;
}

const PER_NEED: Readonly<Record<PlatformNeed, number>> = {
  jobs: 5, housing: 5, community: 3, specialists: 3, articles: 2, education: 3, events: 3, destination: 1,
};
const MAX_ITEMS = 12;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** Built once: constructing it is the slow part. Null when the runtime has no region names. */
let regionNamesPt: Intl.DisplayNames | null | undefined;

function countryNamePt(code: string): string {
  if (regionNamesPt === undefined) {
    try {
      regionNamesPt = new Intl.DisplayNames(["pt-PT"], { type: "region" });
    } catch {
      regionNamesPt = null;
    }
  }
  try {
    return regionNamesPt?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** How a place in an item compares with the places the user named. 0: unrelated. */
function placeScore(places: PlatformPlaces, city: string, countryCode: string | null): number {
  let score = 0;
  const folded = foldText(city);
  if (folded && places.names.some((name) => name === folded || ` ${folded} `.includes(` ${name} `))) score += 3;
  if (countryCode && places.countries.includes(countryCode)) score += 2;
  return score;
}

/** Folded word stems the user used, for matching a title ("pedreir" matches "Pedreiro"). */
function wordScore(words: readonly string[], title: string): number {
  const titleWords = foldText(title).split(" ").filter((word) => word.length >= 5);
  let score = 0;
  for (const word of words) {
    const stem = word.slice(0, 6);
    if (titleWords.some((candidate) => candidate.slice(0, 6) === stem)) score += 1;
  }
  return score;
}

/** Location-bound items: when the user named a place for certain, only items there are offered. */
function placeFilter<T extends { place: number }>(rows: T[], places: PlatformPlaces): T[] {
  if (places.certain) return rows.filter((row) => row.place > 0);
  if (places.names.length > 0 && rows.some((row) => row.place > 0)) return rows.filter((row) => row.place > 0);
  return rows;
}

function rank<T extends { score: number }>(rows: T[]): T[] {
  return rows.map((row, index) => ({ row, index })).sort((a, b) => b.row.score - a.row.score || a.index - b.index).map(({ row }) => row);
}

/** A row of a lookup bound to a place: how it scores, and where it is ("Paris, França"; '' unknown). */
interface PlacedRow {
  id: string;
  place: number;
  score: number;
  where: string;
  facts: string[];
}

/**
 * The rank order, but among rows that score the same one place at a time — the newest of each in
 * turn — so a short list for "tem empregos?" is not five from the city that posted last.
 */
function acrossPlaces<T extends { score: number; where: string }>(ranked: readonly T[]): T[] {
  const out: T[] = [];
  let start = 0;
  while (start < ranked.length) {
    let end = start + 1;
    while (end < ranked.length && ranked[end].score === ranked[start].score) end += 1;
    const queues = new Map<string, T[]>();
    for (const row of ranked.slice(start, end)) {
      const queue = queues.get(row.where);
      if (queue) queue.push(row);
      else queues.set(row.where, [row]);
    }
    while (out.length < end) {
      for (const queue of queues.values()) {
        const next = queue.shift();
        if (next) out.push(next);
      }
    }
    start = end;
  }
  return out;
}

function spreadOf(need: PlatformNeed, rows: readonly PlacedRow[], capped: boolean): PlatformSpread {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const where = row.where || "sem lugar indicado";
    counts.set(where, (counts.get(where) ?? 0) + 1);
  }
  const places = [...counts]
    .map(([where, count]) => ({ where, count }))
    .sort((a, b) => b.count - a.count || (a.where < b.where ? -1 : a.where > b.where ? 1 : 0));
  return { need, total: rows.length, capped, places };
}

/**
 * The candidates of a lookup bound to a place. When the user named one, only what is there
 * (placeFilter). When no place they named narrowed the list, the few shown come from every place
 * there is, and the spread says how many there are where — the whole answer to "tem empregos?".
 * `capped`: the lookup read as many rows as it may, so there are at least that many.
 */
function placedLookup(
  rows: PlacedRow[],
  query: PlatformQuery,
  need: PlatformNeed,
  kind: PlatformItemKind,
  t: SearchType,
  capped: boolean,
): Lookup {
  const narrowed = placeFilter(rows, query.places);
  const unplaced = !query.places.certain && narrowed.length > 0 && narrowed.every((row) => row.place === 0);
  const ranked = unplaced ? acrossPlaces(rank(narrowed)) : rank(narrowed);
  return {
    candidates: ranked.slice(0, PER_NEED[need]).map((row, index) => ({
      t, id: row.id, s: 100 - index, kind, need, facts: row.facts,
    })),
    ...(unplaced ? { spread: spreadOf(need, narrowed, capped) } : {}),
  };
}

const JOBS_READ = 50;
const HOMES_READ = 50;
const SCHOLARSHIPS_READ = 40;
const EVENTS_READ = 30;

async function jobCandidates(query: PlatformQuery, sources: PlatformSources): Promise<Lookup | null> {
  const country = query.places.countries.length === 1 ? query.places.countries[0] : null;
  const jobs = await sources.openJobs(country);
  if (!jobs) return null;
  const rows = jobs.filter((job) => isId(job.id)).map((job): PlacedRow => {
    const countryCode = text(job.country_code).toUpperCase() || null;
    const place = placeScore(query.places, text(job.city), countryCode);
    const title = text(job.title);
    const organization: Record<string, unknown> = job.organization && typeof job.organization === "object" ? job.organization as Record<string, unknown> : {};
    const where = [cleanItemText(job.city, 40), countryCode ? countryNamePt(countryCode) : ""].filter(Boolean).join(", ");
    const facts = [
      where,
      organization.name ? `${cleanItemText(organization.name, 50)}${organization.verified === true ? " (verificada)" : ""}` : "",
      job.accepts_foreign_candidates === true ? "aceita candidatos estrangeiros" : "",
      job.visa_sponsorship === true ? "apoio com o visto" : "",
      job.relocation_support === true ? "apoio à mudança" : "",
    ].filter(Boolean);
    return { id: job.id as string, place, score: place * 2 + wordScore(query.words, title) * 2, where, facts };
  });
  return placedLookup(rows, query, "jobs", "job", "job", jobs.length >= JOBS_READ);
}

async function housingCandidates(query: PlatformQuery, sources: PlatformSources): Promise<Lookup | null> {
  const rows = await sources.select(
    `accommodations?select=id,title,location_city,location_country,price,currency,property_type&status=eq.active&order=created_at.desc&limit=${HOMES_READ}`,
  );
  if (!rows) return null;
  const placed = rows.filter((row) => isId(row.id)).map((row): PlacedRow => {
    const countryCode = countryCodeFromText(text(row.location_country));
    const place = placeScore(query.places, text(row.location_city), countryCode);
    const price = typeof row.price === "number" && row.price > 0 ? `${row.price} ${cleanItemText(row.currency, 5)}`.trim() : "";
    const where = [cleanItemText(row.location_city, 40), cleanItemText(row.location_country, 40)].filter(Boolean).join(", ");
    return { id: row.id as string, place, score: place, where, facts: [where, price].filter(Boolean) };
  });
  return placedLookup(placed, query, "housing", "accommodation", "accommodation", rows.length >= HOMES_READ);
}

/** How community group names spell a country ("Angolanos em EUA"). */
const GROUP_COUNTRY_NAMES: Readonly<Record<string, readonly string[]>> = {
  US: ["EUA", "Estados Unidos"], GB: ["Reino Unido", "Inglaterra"], NL: ["Países Baixos", "Holanda"],
  AE: ["Emirados", "Dubai"], CZ: ["Chéquia", "República Checa"],
};

function groupCountryNames(code: string): readonly string[] {
  return GROUP_COUNTRY_NAMES[code] ?? [countryNamePt(code)];
}

async function communityCandidates(query: PlatformQuery, sources: PlatformSources): Promise<Lookup | null> {
  // Groups are "<people> em <country>": the country the user is going to, and the one they come
  // from. Without either from the conversation there is no way to know which ones fit, and the
  // section link is the honest answer.
  const destinations = query.places.countries.slice(0, 3);
  const origins = query.places.origins.slice(0, 2);
  const codes = [...new Set([...destinations, ...origins])];
  if (codes.length === 0) return { candidates: [] };
  const names = codes.flatMap((code) => groupCountryNames(code)).filter((name) => !/["\\,()]/.test(name));
  const filter = names.map((name) => `name.ilike."*${name}*"`).join(",");
  const rows = await sources.select(
    `community_groups?select=id,name,country_code,members_count,member_count&or=${encodeURIComponent(`(${filter})`)}`
      + "&order=members_count.desc.nullslast&limit=40",
  );
  if (!rows) return null;
  const ranked = rows.filter((row) => isId(row.id)).map((row) => {
    const name = text(row.name);
    // "Angolanos em Portugal": the people, then where they live.
    const [peoplePart, destinationPart = ""] = name.split(/\s+(?:em|no|na|nos|nas)\s+/i);
    const people = foldText(peoplePart ?? "").replace(/ /g, "");
    const destination = countryCodeFromText(destinationPart);
    const origin = text(row.country_code).toUpperCase();
    const members = Number(row.members_count ?? row.member_count ?? 0) || 0;
    const inDestination = destination !== null && destinations.includes(destination);
    let score = inDestination ? 2 : 0;
    // The user's own words name the people ("sou angolano") or their country ("sou de Angola").
    if (people.length >= 5 && query.words.some((word) => word.slice(0, 6) === people.slice(0, 6))) score += 3;
    else if (origin && origin !== destination && origins.includes(origin)) score += 3;
    score += Math.log10(1 + members) / 2;
    return {
      id: row.id as string,
      score,
      inDestination,
      facts: members > 0 ? [`${members} ${members === 1 ? "membro" : "membros"}`] : [],
    };
  });
  // Groups in a country the user named come first, and only they when there are any.
  const inPlace = ranked.filter((row) => row.inDestination);
  return {
    candidates: rank(inPlace.length > 0 ? inPlace : ranked).slice(0, PER_NEED.community).map((row, index) => ({
      t: "community_group", id: row.id, s: 100 - index, kind: "community_group", need: "community", facts: row.facts,
    })),
  };
}

/** What each kind of help is called, as stems (prefix of a folded word). */
const PROFESSIONS: Readonly<Record<string, readonly string[]>> = {
  lawyer: ["advogad", "advocac", "abogad", "avocat", "lawyer", "attorne", "juridic", "solicitad"],
  translator: ["tradut", "traduc", "translat", "traduct", "apostil", "juramentad", "sworn"],
  consultant: ["consult", "assesso", "asesor", "conseill", "mentor"],
  agency: ["agenci", "agency", "agence", "despach"],
  language: ["idioma", "lingua", "language", "langue", "ielts", "toefl", "delf"],
  visa: ["visto", "visa", "imigrac", "emigrac", "inmigrac", "immigrat", "residenc", "cidadan", "nacionalid", "legaliz",
    "reagrup", "cplp", "vfs", "nif", "niss", "aima", "agendament"],
  banking: ["bancari", "banco", "bank"],
};

function stemsIn(words: readonly string[], stems: readonly string[]): boolean {
  return words.some((word) => stems.some((stem) => word.startsWith(stem)));
}

async function specialistCandidates(query: PlatformQuery, sources: PlatformSources): Promise<Lookup | null> {
  const asked = Object.entries(PROFESSIONS).filter(([, stems]) => stemsIn(query.terms, stems)).map(([kind]) => kind);
  const [businesses, services] = await Promise.all([
    sources.select("business_profiles?select=id,business_name,category,categories,address,is_verified&status=eq.active&limit=200"),
    asked.length > 0 ? sources.select("services?select=id,title,name,business_id&status=eq.active&limit=200") : Promise.resolve([]),
  ]);
  if (!businesses) return null;
  // "Preciso de um especialista" names no kind of help: the verified ones come first.
  const score = (fields: string, verified: boolean): number => {
    if (asked.length === 0) return verified ? 1 : 0;
    const words = foldText(fields).split(" ");
    return asked.reduce((sum, kind) => sum + (stemsIn(words, PROFESSIONS[kind]) ? (kind === "visa" ? 1 : 2) : 0), 0);
  };
  const rows = [
    ...businesses.filter((row) => isId(row.id)).map((row) => {
      const categories = Array.isArray(row.categories) ? row.categories.map(String).join(" ") : "";
      const category = cleanItemText(row.category, 40);
      const verified = row.is_verified === true;
      const relevance = score(`${text(row.business_name)} ${text(row.category)} ${categories}`, verified);
      return {
        t: "business" as const, kind: "specialist" as const, id: row.id as string, relevance,
        score: relevance + placeScore(query.places, text(row.address), null) * 0.5,
        facts: [category, verified ? "verificado" : ""].filter(Boolean),
      };
    }),
    ...(services ?? []).filter((row) => isId(row.id)).map((row) => {
      const relevance = score(`${text(row.title)} ${text(row.name)}`, false);
      return {
        t: "service" as const, kind: "service" as const, id: row.id as string, relevance,
        score: relevance + placeScore(query.places, `${text(row.title)} ${text(row.name)}`, null) * 0.5,
        facts: [] as string[],
      };
    }),
  ].filter((row) => row.relevance >= 1);
  return {
    candidates: rank(rows).slice(0, PER_NEED.specialists).map((row, index) => ({
      t: row.t, id: row.id, s: 100 - index, kind: row.kind, need: "specialists", facts: row.facts,
    })),
  };
}

async function articleCandidates(query: PlatformQuery, sources: PlatformSources): Promise<Lookup | null> {
  if (!query.articleTopic) return { candidates: [] };
  const found = await sources.searchCandidates(query.articleTopic, ["blog_post"], 8);
  if (!found) return null;
  return {
    candidates: found.filter((candidate) => candidate.t === "blog_post" && isId(candidate.id)).slice(0, 6).map((candidate) => ({
      t: "blog_post", id: candidate.id, s: candidate.s, kind: "article", need: "articles", facts: [],
    })),
  };
}

async function scholarshipCandidates(query: PlatformQuery, sources: PlatformSources, today: string): Promise<Lookup | null> {
  const rows = await sources.select(`scholarships?select=id,title,country,education_level,deadline&order=created_at.desc&limit=${SCHOLARSHIPS_READ}`);
  if (!rows) return null;
  const placed = rows
    .filter((row) => isId(row.id) && (!text(row.deadline) || text(row.deadline) >= today))
    .map((row): PlacedRow => {
      const place = placeScore(query.places, "", countryCodeFromText(text(row.country)));
      const where = cleanItemText(row.country, 40);
      const facts = [where, cleanItemText(row.education_level, 30), text(row.deadline) ? `prazo ${text(row.deadline)}` : ""].filter(Boolean);
      return { id: row.id as string, place, score: place, where, facts };
    });
  return placedLookup(placed, query, "education", "scholarship", "scholarship", rows.length >= SCHOLARSHIPS_READ);
}

/** The countries table (id, Portuguese name) — the same for every user, kept for an hour. */
let countriesCache: { at: number; byCode: Map<string, string>; byId: Map<string, string> } | null = null;
const COUNTRIES_TTL_MS = 60 * 60 * 1000;

async function countriesTable(sources: PlatformSources, now: number): Promise<{ byCode: Map<string, string>; byId: Map<string, string> } | null> {
  if (countriesCache && now - countriesCache.at < COUNTRIES_TTL_MS) return countriesCache;
  const rows = await sources.select("countries?select=id,name&limit=400");
  if (!rows) return null;
  const byCode = new Map<string, string>();
  const byId = new Map<string, string>();
  for (const row of rows) {
    if (!isId(row.id)) continue;
    const code = countryCodeFromText(text(row.name));
    if (!code) continue;
    byId.set(row.id as string, code);
    if (!byCode.has(code)) byCode.set(code, row.id as string);
  }
  countriesCache = { at: now, byCode, byId };
  return countriesCache;
}

/** Tests only. */
export function resetPlatformCaches(): void {
  countriesCache = null;
}

async function eventCandidates(query: PlatformQuery, sources: PlatformSources, today: string, now: number): Promise<Lookup | null> {
  const [rows, countries] = await Promise.all([
    sources.select(`events?select=id,title,city,event_date,country_id&event_date=gte.${today}&order=event_date.asc&limit=${EVENTS_READ}`),
    countriesTable(sources, now),
  ]);
  if (!rows) return null;
  const placed = rows.filter((row) => isId(row.id)).map((row): PlacedRow => {
    const countryCode = countries?.byId.get(text(row.country_id)) ?? null;
    const place = placeScore(query.places, text(row.city), countryCode);
    const where = [cleanItemText(row.city, 40), countryCode ? countryNamePt(countryCode) : ""].filter(Boolean).join(", ");
    const facts = [cleanItemText(row.city, 40), text(row.event_date)].filter(Boolean);
    return { id: row.id as string, place, score: place, where, facts };
  });
  return placedLookup(placed, query, "events", "event", "event", rows.length >= EVENTS_READ);
}

async function destinationCandidates(query: PlatformQuery, sources: PlatformSources, now: number): Promise<Lookup | null> {
  const code = query.places.countries[0];
  if (!code) return { candidates: [] };
  const countries = await countriesTable(sources, now);
  if (!countries) return null;
  const id = countries.byCode.get(code);
  return { candidates: id ? [{ t: "country", id, s: 100, kind: "country", need: "destination", facts: [] }] : [] };
}

/** Never offered whatever it matched: a name no recommendation of Panfilo's may carry. */
const UNSAFE_TITLE = /\bnigg/i;

const KIND_OF_TYPE: Readonly<Record<string, PlatformItemKind>> = {
  job: "job", accommodation: "accommodation", community_group: "community_group", business: "specialist",
  service: "service", scholarship: "scholarship", event: "event", blog_post: "article", country: "country",
};

/** The items for one query: every need looked up in parallel, then one hydration. */
export async function findPlatformItems(query: PlatformQuery, sources: PlatformSources, now: number = Date.now()): Promise<PlatformFinding> {
  if (query.needs.length === 0) return EMPTY_PLATFORM_FINDING;
  const today = new Date(now).toISOString().slice(0, 10);
  const lookups: Record<PlatformNeed, () => Promise<Lookup | null>> = {
    jobs: () => jobCandidates(query, sources),
    housing: () => housingCandidates(query, sources),
    community: () => communityCandidates(query, sources),
    specialists: () => specialistCandidates(query, sources),
    articles: () => articleCandidates(query, sources),
    education: () => scholarshipCandidates(query, sources, today),
    events: () => eventCandidates(query, sources, today, now),
    destination: () => destinationCandidates(query, sources, now),
  };
  const perNeed = await Promise.all(query.needs.map((need) => lookups[need]().catch(() => null)));
  // A lookup that failed is not a lookup that found nothing: Panfilo is told only what was seen.
  const needs = query.needs.filter((_, index) => perNeed[index] !== null);
  if (needs.length === 0) return EMPTY_PLATFORM_FINDING;
  const candidates = perNeed.flatMap((found) => found?.candidates ?? []);
  const spread = perNeed.flatMap((found) => (found?.spread ? [found.spread] : []));
  // Said with "nothing there", so the model gives the real reason — the place, never the profile.
  const where = query.places.certain ? query.places.label : "";
  const finding = (items: PlatformItem[]): PlatformFinding => ({
    needs,
    items,
    ...(spread.length > 0 ? { spread } : {}),
    ...(where ? { where } : {}),
  });
  if (candidates.length === 0) return finding([]);

  const hydrated = await sources.hydrate(candidates.map(({ t, id, s }) => ({ t, id, s })));
  // Not knowing what is still there is not the same as knowing nothing fits: say nothing.
  if (!hydrated) return EMPTY_PLATFORM_FINDING;
  const byKey = new Map(hydrated.map((row) => [`${row.type}:${row.id}`, row]));

  const items: PlatformItem[] = [];
  for (const candidate of candidates) {
    const row = byKey.get(`${candidate.t}:${candidate.id}`);
    if (!row || KIND_OF_TYPE[row.type] !== candidate.kind || !isPlatformItemLink(row.link)) continue;
    const title = cleanItemText(row.title);
    if (!title || UNSAFE_TITLE.test(title)) continue;
    // An article is offered only when its own title is about the topic asked.
    if (candidate.kind === "article" && query.articleTopic && !haystackOf(title).includes(` ${query.articleTopic} `)) continue;
    const facts = candidate.facts.length > 0
      ? candidate.facts
      : [cleanItemText(row.location, 50), cleanItemText(row.category, 40)].filter(Boolean);
    items.push({ kind: candidate.kind, title, link: row.link, facts: facts.slice(0, 4) });
    if (items.length >= MAX_ITEMS) break;
  }
  return finding(items);
}

/** The lookup with its time budget: a slow platform never holds an answer back. */
export async function findPlatformItemsWithin(
  query: PlatformQuery,
  sources: PlatformSources,
  budgetMs: number = PLATFORM_BUDGET_MS,
): Promise<PlatformFinding> {
  if (query.needs.length === 0) return EMPTY_PLATFORM_FINDING;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<PlatformFinding>((resolve) => {
    timer = setTimeout(() => {
      console.warn(JSON.stringify({ event: "ai_platform_lookup_slow", needs: query.needs }));
      resolve(EMPTY_PLATFORM_FINDING);
    }, budgetMs);
  });
  try {
    return await Promise.race([findPlatformItems(query, sources).catch(() => EMPTY_PLATFORM_FINDING), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const rowsOf = (data: unknown): Record<string, unknown>[] =>
  Array.isArray(data) ? data.filter((row) => row && typeof row === "object") as Record<string, unknown>[] : [];

/** The real sources: PostgREST and the platform search, always as the user (their JWT). */
export function platformSources(token: string, env: SupabaseRpcEnv): PlatformSources {
  return {
    async openJobs(country) {
      const result = await callUserRpc("talent_list_open_jobs", { p_country: country, p_limit: 50 }, token, env);
      if (!result.ok || !result.data || typeof result.data !== "object") return null;
      return rowsOf((result.data as { jobs?: unknown }).jobs);
    },
    async select(query) {
      const result = await callUserSelect(query, token, env);
      return result.ok && Array.isArray(result.data) ? rowsOf(result.data) : null;
    },
    async searchCandidates(query, types, limit) {
      const result = await callUserRpc("search_candidates_v1", { p_query: query, p_types: types, p_limit: limit }, token, env);
      if (!result.ok || !Array.isArray(result.data)) return null;
      return rowsOf(result.data).flatMap((row) => (
        typeof row.t === "string" && isId(row.id) ? [{ t: row.t as SearchType, id: row.id, s: Number(row.s) || 0 }] : []
      ));
    },
    async hydrate(candidates) {
      const result = await callUserRpc("search_hydrate_v1", { p_candidates: candidates }, token, env);
      if (!result.ok || !Array.isArray(result.data)) return null;
      return rowsOf(result.data).flatMap((row) => (
        typeof row.type === "string" && typeof row.id === "string" && typeof row.link === "string"
          ? [{
              type: row.type,
              id: row.id,
              title: typeof row.title === "string" ? row.title : null,
              link: row.link,
              location: typeof row.location === "string" ? row.location : null,
              category: typeof row.category === "string" ? row.category : null,
              meta: row.meta && typeof row.meta === "object" ? row.meta as Record<string, unknown> : null,
            }]
          : []
      ));
    },
  };
}
