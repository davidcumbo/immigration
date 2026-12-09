import { countryCodeFromText } from "../../../src/lib/ads/geoNames";
import { addLocalDays, fillCopy, groupByLocalDay, localDayOf, localMidnightIso } from "../../../src/lib/bookingTime";
import { isPanfiloLanguage, type PanfiloLanguage } from "../../../src/lib/panfiloDiscovery";
import { PROPOSALS_PATH, RESERVATIONS_PATH, cleanItemText } from "../../../src/lib/panfiloPlatform";
import {
  PANFILO_CASE_TYPES, PANFILO_MODES_WANTED, PANFILO_REQUEST_REF, PANFILO_TIME_WINDOWS,
  activeQuotes, compareQuotes, parsePanfiloRequestsPayload, requestProgress,
  type PanfiloQuote, type PanfiloRecipient, type PanfiloRequest, type PanfiloRequestsPayload,
} from "../../../src/lib/panfiloQuotes";
import { DISCOVERY_BLOCK_MARKERS } from "../../../src/lib/panfiloText";
import { SESSION_MINUTE_OPTIONS } from "../../../src/lib/serviceTerms";
import { containsContactDetails, containsWebAddress, stripContactDetails } from "../../../src/lib/textSecurity";
import { VISA_PROCESS_STAGES } from "../../../src/lib/visaProcessStages";
import type { SlotsAnswer } from "../../bookings/api";
import type { PanfiloList } from "../../cache/keys";
import type { RpcResult } from "../../supabaseRpc";
import { rankGroups, toMatchableGroup, type MatchableGroup } from "../../groups/matching";
import { foldWords, rankJobs, type MatchProfile, type MatchableJob } from "../../jobs/matching";
import { HELP_KIND_IDS, kindsAsked, rankSpecialists, toMatchableSpecialist, toSpecialistService, type HelpKind, type MatchableSpecialist, type SpecialistService } from "../../specialists/matching";
import { rankMentors, toMentoringService, type MentoringService } from "../../specialists/mentoring";
import { CASE_KINDS, caseOfPlan, isCaseKind, type MemberCase } from "../../specialists/caseKinds";
import { rankCandidates, toCandidateFacts, type CandidateFacts, type RankedCandidate } from "../../specialists/qualification";
import { rankProducts, toMatchableProduct, type MatchableProduct } from "../../products/matching";
import { EDUCATION_CATEGORIES, loadEducationIndex, rankInstitutions, type EducationCategory } from "../../education/directory";
import { TRAVEL_PENDING_MESSAGE, type TravelKind, type TravelProvider } from "../../travel/providers";
import { SourceUnavailable } from "../../travel/apify";
import { sha256Hex } from "../documentReview";
import { requestTranslations, type RequestText } from "../panfiloTranslate";
import { canonicalJson, type ObjectSchema } from "./schema";
import { ToolError } from "./toolError";
import { MEMBER_OPS_TOOLS } from "./memberOps";
import { APIFY_SOURCE_TOOLS } from "./apifySources";
import { TRIP_CASE_TOOLS } from "./tripCase";
import { TALENT_PROFILE_TOOLS } from "./talentProfile";

export { ToolError };

/**
 * Panfilo.ai's typed tools — what the assistant (and the dashboard's own buttons) may read and
 * change, each with a schema the Worker enforces, a kind, and whether it needs the member's
 * explicit confirmation.
 *
 * EVERY TOOL RUNS AS THE MEMBER: the deps carry the member's own JWT, so RLS and the SECURITY
 * DEFINER functions decide what is readable and writable exactly as for a direct call — a tool
 * cannot reach another account's rows whatever the model asks. Reads come from the platform
 * (journey tables, official sources, HIMMIH Talent's open jobs, published accommodation); writes
 * go through the validated, audited RPCs of the foundation migration. Nothing here calls a model.
 *
 * What a tool answers is data for the model and for the page, never prose a model wrote: job
 * match reasons are codes the page translates, counts are counted, a travel search with no
 * contracted provider says "pending" instead of showing something that does not exist.
 */

export type ToolKind = "read" | "write";

export interface ToolDeps {
  userId: string;
  language: string;
  now(): number;
  /** A PostgREST read as the member (RLS applies). `query` is everything after /rest/v1/. */
  select(query: string): Promise<RpcResult>;
  /** A database function call as the member. */
  rpc(fn: string, args: Record<string, unknown>): Promise<RpcResult>;
  /** HIMMIH Talent's open jobs (platform cache), everywhere or in one ISO country. */
  openJobs(country: string | null): Promise<Array<Record<string, unknown>> | null>;
  /** One platform list from the cache (published accommodation…). */
  list(name: PanfiloList): Promise<Array<Record<string, unknown>> | null>;
  /** Live travel providers. None are registered: a conversation does not start a scrape. */
  travelProviders(): TravelProvider[];
  /** Whether HIMMIH video sessions (mentoring) can be booked right now (worker/mentoring/config.ts). */
  mentoringVideoOpen(): boolean;
  /** The member's own video sessions, three hours back and three days ahead, as the member (mentoring_upcoming). */
  mentoringUpcoming(): Promise<MentoringUpcoming>;
  /** The member's IANA time zone as their browser reported it, or null: the times Panfilo.ai shows are read in it. */
  timeZone: string | null;
  /** A service's free times in [from, to) (epoch ms) from the platform's shared weekly cache; null when a week cannot be read. */
  bookingSlots(serviceId: string, from: number, to: number): Promise<SlotsAnswer | null>;
  /** A request's title and brief in another language (worker/ai/panfiloTranslate.ts); null when it could not be written. */
  translate?(text: RequestText, from: PanfiloLanguage, to: PanfiloLanguage): Promise<RequestText | null>;
}

export interface MentoringUpcoming {
  /** False while video sessions are off for everyone: nothing to list. */
  enabled: boolean;
  /** False when the list could not be read right now (never "none", then). */
  available: boolean;
  sessions: Array<{
    booking_id: string;
    role: "mentor" | "client";
    starts_at: string;
    ends_at: string;
    join_opens_at: string;
    status: string | null;
    counterpart: string;
  }>;
}

/**
 * What a booking would be, read from the platform for the exact arguments: the facts the
 * confirmation card shows so the member agrees to the real thing — and that the confirmation
 * token signs, so a price or a service that changed in between voids it (confirm.ts).
 */
export interface BookingPreview {
  kind: "booking";
  serviceId: string;
  serviceTitle: string;
  businessName: string | null;
  startsAt: string;
  endsAt: string;
  /** The specialist's time zone: the card reads the time in the member's and says the specialist's too. */
  timeZone: string;
  minutes: number;
  price: number | null;
  currency: string | null;
  confirmation: "auto" | "manual";
  mode: "standard" | "video";
  note: string | null;
}

/** One specialist on the request card: who, whether the platform verified them, and why Panfilo ranked them. */
export interface QuoteRequestCandidate {
  id: string;
  /**
   * The page's name as the model may read it too (modelName): nothing in it reaches anyone. Null when
   * the name was nothing but a way to reach the page: the card then says "a specialist".
   */
  name: string | null;
  verified: boolean;
  /** Reason codes the page translates (worker/specialists/qualification.ts). */
  reasons: string[];
}

/**
 * What a request for quotes would send, read from the platform for the exact arguments: the
 * specialists it reaches (eligible right now, by the database's gate), the alternatives the card's
 * 1-or-3 control may swap in, and the EXACT text — so the member approves what the specialists read.
 */
export interface QuoteRequestPreview {
  kind: "quote_request";
  recipients: QuoteRequestCandidate[];
  alternatives: QuoteRequestCandidate[];
  /** The one ranked first of all, one of the recipients or the first alternative: the card's "only the most qualified". */
  mostQualifiedId: string;
  title: string;
  brief: string;
  caseType: string;
  helpKind: string;
  /** The case's country, ISO. */
  country: string;
  language: string;
  mode: string;
  window: string;
  sensitive: boolean;
  /** How long each specialist has to answer. */
  answerHours: number;
}

/** A quote the member is about to accept, as the database states its terms (panfilo_quote_terms): the booking that will be made. */
export interface QuoteAcceptPreview {
  kind: "quote_accept";
  quoteId: string;
  requestId: string;
  requestRef: string;
  title: string | null;
  specialist: string | null;
  startsAt: string;
  endsAt: string;
  /** The specialist's time zone: the card reads the time in the member's and says the specialist's too. */
  timeZone: string;
  minutes: number;
  price: number;
  currency: string | null;
  includesTaxes: boolean;
  mode: "standard" | "video";
  confirmation: "auto" | "manual";
  validUntil: string;
  version: number;
}

/** What the member asks one specialist to change in a quote: a target, never free text. */
export interface QuoteAdjustPreview {
  kind: "quote_adjust";
  quoteId: string;
  requestRef: string;
  specialist: string | null;
  /** The quote's currency — the target price is in it, never converted. */
  currency: string | null;
  targetPrice: number | null;
  targetMinutes: number | null;
  otherTimes: boolean;
}

export type ToolPreview = BookingPreview | QuoteRequestPreview | QuoteAcceptPreview | QuoteAdjustPreview;

/** What a consequential tool shows before it runs. */
export interface ToolConfirmation {
  summary: string;
  /** The arguments in the form the token is minted for (a time normalised to a UTC instant, a default made explicit). */
  args?: Record<string, unknown>;
  preview?: ToolPreview;
}

export interface ToolDefinition {
  name: string;
  description: string;
  input: ObjectSchema;
  kind: ToolKind;
  /** A write that changes the member's plan: runs only with the member's explicit confirmation. */
  consequential: boolean;
  /** The entitlement feature that must be on for this tool (immitrip_entitlements().features). */
  feature?: "job_matching" | "dashboard_assistant" | "ai_briefing";
  /**
   * What a change acts on (one task, the plan, one service's booking): a turn shows the member one card
   * per target, whatever else the model varied when it asked again. Without it, only the exact same
   * arguments are the same card.
   */
  target?(args: Record<string, unknown>): string;
  /**
   * Read from the platform what the arguments would really do — and refuse (ToolError) what could
   * never work, before the member is asked to confirm it. Run again when the member confirms, so what
   * they agreed to is what is booked. Every consequential tool has one: its summary is the card's headline.
   */
  prepare?(args: Record<string, unknown>, deps: ToolDeps): Promise<ToolConfirmation>;
  /**
   * A confirm already carried out — its answer lost, the button tapped twice: what it made, read back for
   * the signed arguments, or null when nothing was made and the confirm runs as any other. Read-only (an
   * acceptance asks the database for the booking it already made); the executor calls it for a verified
   * token only, before prepare — whose re-read no longer finds possible what the first confirm made.
   */
  replayed?(args: Record<string, unknown>, deps: ToolDeps): Promise<Record<string, unknown> | null>;
  run(args: Record<string, unknown>, deps: ToolDeps): Promise<unknown>;
  /**
   * What the MODEL reads of the result, when that is less than the result: the page (/api/ai/tools/run)
   * keeps the whole answer, the model gets this projection — typed facts, never a third party's words
   * (a specialist's note is shown to the member and to nobody else).
   */
  forModel?(result: unknown): unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = "\\d{4}-\\d{2}-\\d{2}";
const STAGES = VISA_PROCESS_STAGES.map((stage) => stage.id);
const TASK_STATUSES = ["todo", "in_progress", "blocked", "done"] as const;
const TASK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
const TASK_CATEGORIES = ["documents", "legal", "finance", "housing", "work", "study", "health", "travel", "family", "integration", "other"] as const;
const SOURCE_TOPICS = ["immigration_authority", "visa", "residence", "work", "study", "family", "citizenship", "consular", "recognition", "general"] as const;
const TRAVEL_KINDS: readonly TravelKind[] = ["flight", "lodging", "insurance", "ground"];

const PROFILE_FIELDS = [
  "full_name", "nationality", "origin_country", "destination_country", "current_country", "current_city", "purpose", "goal_type",
  "visa_type", "current_stage", "planning_stage", "timeline", "travel_date", "initial_budget", "budget_currency", "education_level",
  "field_of_study", "professional_field", "current_job_title", "years_of_experience", "marital_status", "number_of_dependents",
  "legal_status", "has_job_offer_in_destination", "has_sponsor", "has_valid_visa", "updated_at",
] as const;

function rows(result: RpcResult): Array<Record<string, unknown>> {
  return result.ok && Array.isArray(result.data) ? result.data.filter((row) => row && typeof row === "object") : [];
}

function requireOk(result: RpcResult, what: string): void {
  if (!result.ok) throw new ToolError("unavailable", `${what} is unavailable right now.`);
}

/** The target of a change to one of the member's rows: the row by its id, or a new row by its name. */
const rowTarget = (name: string) => (args: Record<string, unknown>): string =>
  typeof args.id === "string" ? args.id.toLowerCase() : `new:${String(args[name] ?? "").trim().toLowerCase()}`;

/** A YYYY-MM-DD that is a day of the calendar: 2026-02-30 passes the schema's pattern, and the database refuses it. */
function calendarDay(value: string): boolean {
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

/** Refuses before any card a date the database would refuse when the member confirms. */
function requireCalendarDays(args: Record<string, unknown>, keys: readonly string[]): void {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string" && !calendarDay(value)) throw new ToolError("invalid", `${key}: ${value} is not a day of the calendar.`);
  }
}

/** What a card says about one kind of the member's rows, in the member's words: [pt, en]. */
interface RowCard {
  /** Read as the member: journey_tasks, journey_milestones or journey_budget_items. */
  table: string;
  /** What is unavailable when that read fails. */
  what: string;
  /** The column that names a row, and how long a name is. */
  name: "title" | "label";
  max: number;
  /** What a new row needs: without it the model is told why, and there is no card. */
  needs: { keys: readonly string[]; message: string };
  dates: readonly string[];
  create: readonly [string, string];
  update: readonly [string, string];
  /** A task's own: completing it. */
  done?: readonly [string, string];
  /** Read by the member too, when the row went between the card and Confirm. */
  gone: readonly [string, string];
}

/**
 * The card of a change to one of the member's rows names the row — "Atualizar a tarefa", three times
 * over, told the member nothing (2026-10-25) — and a change that could never be made gets no card: an
 * id that is none of the member's rows, a new row without what it needs, a day that is not on the
 * calendar. What each field becomes is on the card too (src/components/ai/proposalFields.ts), read
 * from the arguments the token signs.
 */
function rowCard(card: RowCard): NonNullable<ToolDefinition["prepare"]> {
  return async (args, deps) => {
    const say = ([pt, en]: readonly [string, string]) => (deps.language === "pt" ? pt : en);
    requireCalendarDays(args, card.dates);
    if (!args.id) {
      if (card.needs.keys.some((key) => args[key] === undefined)) throw new ToolError("invalid", card.needs.message);
      return { summary: `${say(card.create)} "${cleanItemText(args[card.name], card.max)}"` };
    }
    const result = await deps.select(`${card.table}?select=${card.name}&id=eq.${encodeURIComponent(String(args.id))}&user_id=eq.${encodeURIComponent(deps.userId)}&limit=1`);
    requireOk(result, card.what);
    const row = rows(result)[0];
    if (!row) throw new ToolError("not_found", say(card.gone));
    const name = cleanItemText(row[card.name], card.max);
    const written = args[card.name];
    // A rename is any change the database writes (it only trims) — also one in a '*' or '#' the cleaned names drop.
    const rename = typeof written === "string" && written.trim() !== String(row[card.name] ?? "").trim() ? ` → "${cleanItemText(written, card.max)}"` : "";
    return { summary: `${say(card.done && args.status === "done" ? card.done : card.update)} "${name}"${rename}` };
  };
}

function text(value: unknown, max = 200): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

function number(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** A country as the member typed it or an ISO code → ISO code, or a ToolError when uncertain. */
function countryCode(value: unknown, what: string): string {
  const code = countryCodeFromText(value);
  if (!code) throw new ToolError("invalid", `${what}: unknown country "${String(value).slice(0, 40)}".`);
  return code;
}

function stageIndex(stage: unknown): number | null {
  const index = STAGES.indexOf(String(stage ?? ""));
  return index === -1 ? null : index;
}

async function loadJourneyProfile(deps: ToolDeps): Promise<Record<string, unknown> | null> {
  const result = await deps.select(`journey_profiles?select=${PROFILE_FIELDS.join(",")}&id=eq.${encodeURIComponent(deps.userId)}&limit=1`);
  requireOk(result, "The profile");
  return rows(result)[0] ?? null;
}

async function loadAccountProfile(deps: ToolDeps): Promise<Record<string, unknown> | null> {
  const result = await deps.select(`profiles?select=full_name,country,current_city,profession,spoken_languages,interests,bio,origin_country,destination_country,birth_date&id=eq.${encodeURIComponent(deps.userId)}&limit=1`);
  return rows(result)[0] ?? null;
}

function matchProfileOf(journey: Record<string, unknown> | null, account: Record<string, unknown> | null, query: string | null): MatchProfile {
  const languages = Array.isArray(account?.spoken_languages) ? account!.spoken_languages.map(String) : [];
  return {
    destinationCode: countryCodeFromText(journey?.destination_country),
    originCode: countryCodeFromText(journey?.nationality) ?? countryCodeFromText(journey?.origin_country) ?? countryCodeFromText(account?.country),
    yearsOfExperience: number(journey?.years_of_experience),
    professionWords: [...foldWords(journey?.professional_field), ...foldWords(journey?.current_job_title), ...foldWords(journey?.field_of_study), ...foldWords(account?.profession)],
    spokenLanguages: languages,
    queryWords: query ? foldWords(query) : undefined,
  };
}

function toMatchableJob(row: Record<string, unknown>): MatchableJob | null {
  if (typeof row.id !== "string" || !UUID.test(row.id)) return null;
  const organization = row.organization && typeof row.organization === "object" ? row.organization as Record<string, unknown> : null;
  return {
    id: row.id,
    title: text(row.title, 160) ?? "",
    country_code: text(row.country_code, 2),
    city: text(row.city, 80),
    workplace: text(row.workplace, 20),
    employment_type: text(row.employment_type, 20),
    visa_sponsorship: typeof row.visa_sponsorship === "boolean" ? row.visa_sponsorship : null,
    relocation_support: typeof row.relocation_support === "boolean" ? row.relocation_support : null,
    accepts_foreign_candidates: typeof row.accepts_foreign_candidates === "boolean" ? row.accepts_foreign_candidates : null,
    origin_country_codes: Array.isArray(row.origin_country_codes) ? row.origin_country_codes.map(String) : null,
    min_experience_years: number(row.min_experience_years),
    min_education: text(row.min_education, 40),
    required_languages: Array.isArray(row.required_languages) ? row.required_languages as MatchableJob["required_languages"] : null,
    skills: Array.isArray(row.skills) ? row.skills.map(String).slice(0, 20) : null,
    salary_min: number(row.salary_min),
    salary_max: number(row.salary_max),
    salary_currency: text(row.salary_currency, 3),
    published_at: text(row.published_at, 40),
    closes_at: text(row.closes_at, 40),
    organization: organization ? { id: text(organization.id, 36) ?? undefined, name: text(organization.name, 120) ?? undefined, verified: organization.verified === true } : null,
  };
}


// ---------------------------------------------------------------------------------------
// Bookings. The tools use the database's own rules as the member — booking_menu to see what a
// specialist offers, the shared weekly cache for the free times, booking_create to book — so a
// booking made from the chat is exactly one made from the specialist's page.
// ---------------------------------------------------------------------------------------

const ID_PATTERN = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
/** An ISO 8601 instant that names its offset: the form get_service_slots returns. */
const INSTANT_PATTERN = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d{1,9})?)?(?:Z|[+-]\\d{2}:\\d{2})";
const SLOTS_WINDOW_MAX_DAYS = 14;
const SLOTS_DEFAULT = 8;

const BOOKING_MESSAGES = {
  pt: {
    notBookable: "De momento não é possível marcar com este especialista.",
    ownService: "Não podes marcar um serviço teu.",
    noSchedule: "Este especialista ainda não abriu horários para marcações.",
    notOffered: "Esse horário já não está disponível. Pede os horários livres outra vez.",
    slotTaken: "Esse horário acabou de ser reservado por outra pessoa. Escolhe outro.",
    mode: "Este serviço não está disponível nessa modalidade.",
    note: "A nota é demasiado longa ou tem caracteres não permitidos.",
    limitPending: "Já tens 3 pedidos à espera de resposta deste especialista.",
    limitOpen: "Já tens 10 marcações futuras com este especialista.",
    limitWithdrawn: "Retiraste demasiadas marcações deste especialista hoje; tenta amanhã.",
    limitVideo: "Já marcaste 3 sessões por vídeo hoje; tenta amanhã.",
    compliance: "Há um pedido de conformidade pendente na tua conta; resolve-o primeiro.",
    blocked: "Esta conta não pode fazer marcações.",
    timesDown: "Os horários não estão disponíveis neste momento.",
    notFound: "Esse serviço não existe ou não aceita marcações.",
    wrongSpecialist: "Esse serviço não é deste especialista.",
    past: "Esse horário já passou.",
    generic: "Não foi possível concluir a marcação. Tenta de novo.",
  },
  en: {
    notBookable: "This specialist cannot be booked right now.",
    ownService: "You cannot book your own service.",
    noSchedule: "This specialist has not opened any times for bookings yet.",
    notOffered: "That time is no longer available. Ask for the free times again.",
    slotTaken: "That time was just booked by someone else. Choose another.",
    mode: "This service is not offered in that way.",
    note: "The note is too long or has characters that are not allowed.",
    limitPending: "You already have 3 requests waiting for this specialist's answer.",
    limitOpen: "You already have 10 future bookings with this specialist.",
    limitWithdrawn: "You withdrew too many bookings with this specialist today; try tomorrow.",
    limitVideo: "You already booked 3 video sessions today; try tomorrow.",
    compliance: "A compliance request is pending on your account; resolve it first.",
    blocked: "This account cannot make bookings.",
    timesDown: "Booking times are unavailable right now.",
    notFound: "That service does not exist or takes no bookings.",
    wrongSpecialist: "That service does not belong to this specialist.",
    past: "That time has already passed.",
    generic: "The booking could not be completed. Try again.",
  },
  fr: {
    notBookable: "Il n'est pas possible de réserver avec ce spécialiste pour le moment.",
    ownService: "Vous ne pouvez pas réserver votre propre service.",
    noSchedule: "Ce spécialiste n'a pas encore ouvert d'horaires pour les réservations.",
    notOffered: "Cet horaire n'est plus disponible. Demandez à nouveau les horaires libres.",
    slotTaken: "Cet horaire vient d'être réservé par quelqu'un d'autre. Choisissez-en un autre.",
    mode: "Ce service n'est pas proposé de cette manière.",
    note: "La note est trop longue ou contient des caractères non autorisés.",
    limitPending: "Vous avez déjà 3 demandes en attente de réponse de ce spécialiste.",
    limitOpen: "Vous avez déjà 10 réservations à venir avec ce spécialiste.",
    limitWithdrawn: "Vous avez retiré trop de réservations avec ce spécialiste aujourd'hui ; réessayez demain.",
    limitVideo: "Vous avez déjà réservé 3 séances en visio aujourd'hui ; réessayez demain.",
    compliance: "Une demande de conformité est en attente sur votre compte ; traitez-la d'abord.",
    blocked: "Ce compte ne peut pas faire de réservations.",
    timesDown: "Les horaires ne sont pas disponibles pour le moment.",
    notFound: "Ce service n'existe pas ou n'accepte pas de réservations.",
    wrongSpecialist: "Ce service n'appartient pas à ce spécialiste.",
    past: "Cet horaire est déjà passé.",
    generic: "La réservation n'a pas pu être terminée. Réessayez.",
  },
  es: {
    notBookable: "Ahora mismo no es posible reservar con este especialista.",
    ownService: "No puedes reservar un servicio tuyo.",
    noSchedule: "Este especialista aún no ha abierto horarios para reservas.",
    notOffered: "Ese horario ya no está disponible. Pide de nuevo los horarios libres.",
    slotTaken: "Ese horario acaba de ser reservado por otra persona. Elige otro.",
    mode: "Este servicio no se ofrece de esa forma.",
    note: "La nota es demasiado larga o tiene caracteres no permitidos.",
    limitPending: "Ya tienes 3 solicitudes esperando respuesta de este especialista.",
    limitOpen: "Ya tienes 10 reservas futuras con este especialista.",
    limitWithdrawn: "Retiraste demasiadas reservas con este especialista hoy; prueba mañana.",
    limitVideo: "Ya reservaste 3 sesiones por vídeo hoy; prueba mañana.",
    compliance: "Hay una solicitud de cumplimiento pendiente en tu cuenta; resuélvela primero.",
    blocked: "Esta cuenta no puede hacer reservas.",
    timesDown: "Los horarios no están disponibles en este momento.",
    notFound: "Ese servicio no existe o no acepta reservas.",
    wrongSpecialist: "Ese servicio no es de este especialista.",
    past: "Ese horario ya pasó.",
    generic: "No se pudo completar la reserva. Inténtalo de nuevo.",
  },
} as const;

type BookingMessage = keyof (typeof BOOKING_MESSAGES)["pt"];

function bookingSay(language: string, key: BookingMessage): string {
  const table = (BOOKING_MESSAGES as Record<string, Record<BookingMessage, string>>)[language] ?? BOOKING_MESSAGES.pt;
  return table[key];
}

/** What the database refused, as the member reads it (the hint is the contract: supabase/migrations/…services_scheduling_v2.sql). */
function bookingFailure(result: RpcResult, language: string): ToolError {
  const hint = typeof result.data?.hint === "string" ? result.data.hint : "";
  const details = typeof result.data?.details === "string" ? result.data.details : "";
  switch (hint) {
    case "booking_own_service": return new ToolError("invalid", bookingSay(language, "ownService"));
    case "booking_unavailable": return new ToolError("not_found", bookingSay(language, "notBookable"));
    case "booking_slot_taken": return new ToolError("invalid", bookingSay(language, "slotTaken"));
    case "booking_slot_invalid": return new ToolError("invalid", bookingSay(language, "notOffered"));
    case "booking_mode_invalid": return new ToolError("invalid", bookingSay(language, "mode"));
    case "booking_note_invalid": return new ToolError("invalid", bookingSay(language, "note"));
    case "booking_limit_reached":
      return new ToolError("invalid", bookingSay(language, details === "pending" ? "limitPending" : details === "open" ? "limitOpen" : details === "withdrawn" ? "limitWithdrawn" : "limitVideo"));
    case "compliance_pending": return new ToolError("invalid", bookingSay(language, "compliance"));
    case "account_blocked": return new ToolError("invalid", bookingSay(language, "blocked"));
    default: return new ToolError("unavailable", bookingSay(language, "generic"));
  }
}

const LOCALES: Record<string, string> = { pt: "pt-PT", en: "en-GB", fr: "fr-FR", es: "es-ES", sw: "sw" };

/** The zone, when the runtime knows it. */
function knownZone(zone: unknown): string | null {
  if (typeof zone !== "string" || zone.length === 0 || zone.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

function clockIn(instant: number, zone: string, language: string): string {
  return new Intl.DateTimeFormat(LOCALES[language] ?? "pt-PT", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }).format(instant);
}

function dayIn(instant: number, zone: string, language: string): string {
  return new Intl.DateTimeFormat(LOCALES[language] ?? "pt-PT", { weekday: "long", day: "numeric", month: "long", timeZone: zone }).format(instant);
}

/** "terça-feira, 3 de novembro, 09:00–09:45 (Europe/Lisbon)": a booking's moment in the zone the member reads it in. */
function bookingWhen(startMs: number, endMs: number, zone: string, language: string): string {
  return `${dayIn(startMs, zone, language)}, ${clockIn(startMs, zone, language)}–${clockIn(endMs, zone, language)} (${zone})`;
}

/** The specialist's menu as the member sees it, or the refusal. */
async function loadBookingMenu(deps: ToolDeps, specialistId: string): Promise<Record<string, unknown>> {
  const result = await deps.rpc("booking_menu", { p_business_id: specialistId });
  if (!result.ok) throw bookingFailure(result, deps.language);
  if (!result.data || typeof result.data !== "object") throw new ToolError("unavailable", bookingSay(deps.language, "generic"));
  return result.data as Record<string, unknown>;
}

function menuServices(menu: Record<string, unknown>): Array<Record<string, unknown>> {
  return Array.isArray(menu.services) ? menu.services.filter((row): row is Record<string, unknown> => !!row && typeof row === "object") : [];
}

function menuBusiness(menu: Record<string, unknown>): Record<string, unknown> {
  return menu.business && typeof menu.business === "object" ? menu.business as Record<string, unknown> : {};
}

/** A booking the database just made (booking_items' item), as the tools answer it: the same shape from book_service and from an accepted quote. */
function bookingMade(data: unknown, language: string): Record<string, unknown> {
  const item = data && typeof data === "object" ? data as Record<string, unknown> : null;
  if (!item || typeof item.id !== "string") throw new ToolError("unavailable", bookingSay(language, "generic"));
  const service = item.service && typeof item.service === "object" ? item.service as Record<string, unknown> : null;
  const business = item.business && typeof item.business === "object" ? item.business as Record<string, unknown> : null;
  return {
    booking: {
      id: item.id,
      status: text(item.status, 20),
      mode: text(item.mode, 10),
      starts_at: text(item.starts_at, 40),
      ends_at: text(item.ends_at, 40),
      minutes: number(item.duration_minutes),
      price: number(item.price),
      currency: text(item.currency, 5),
      service: cleanItemText(service?.title, 120) || null,
      specialist: modelName(business?.name),
    },
    // Where the member sees it: the same page as a booking made on the specialist's own page.
    link: RESERVATIONS_PATH,
  };
}

// ---------------------------------------------------------------------------------------
// Modo PANFILO.ai. Panfilo asks specialists for quotes on the member's behalf — only for a case
// no listed service covers, a document a person must analyse, or a legal review — through the
// member's own RPCs (supabase/migrations/20261030100000_panfilo_negotiation.sql and
// 20261030101000_panfilo_accept.sql). Who may receive a request is the database's to say
// (panfilo_case_candidates, read live for the exact ids — the catalogue cache ranks, it never
// decides); every write waits for the member's card and is idempotent in the database (a replayed
// token makes nothing twice), and a confirm already carried out is read back, never refused
// (replayed); of what a specialist writes, the model reads only a page's name or a service's title,
// through modelName — forModel drops the rest.
// ---------------------------------------------------------------------------------------

/** The Modo PANFILO.ai tools: an answer written after one ran or was proposed is cleared of what a specialist's words could carry (worker/ai/panelTurn.ts). */
export const PANFILO_TOOL_NAMES: ReadonlySet<string> = new Set([
  "find_case_specialists", "request_specialist_quotes", "get_quote_requests", "withdraw_quote_request", "accept_specialist_quote", "ask_quote_adjustment",
]);

/** How many ids one gate read takes (panfilo_case_candidates refuses more). */
const CASE_CANDIDATES_MAX = 20;
/** How many specialists one request may reach — and how many alternatives the card's 1-or-3 control offers. */
const QUOTE_RECIPIENTS_MAX = 3;
const CASE_MATCHES_DEFAULT = 5;
const QUOTE_REQUESTS_DEFAULT = 20;
/** How long a specialist has to answer (the database's answer_due_at). */
const QUOTE_ANSWER_HOURS = 48;
/** The card the member confirms; recorded with the request's consent so a later card never passes for it. */
const QUOTE_REQUEST_CARD_VERSION = "quote_request@1";
/** A key of a refused field the database may name in `details`. */
const FIELD_NAME = /^[a-z_]{1,40}$/;

const PANFILO_MESSAGES = {
  pt: {
    closed: "Os pedidos de proposta a especialistas não estão disponíveis neste momento.",
    unavailable: "Os especialistas não estão disponíveis neste momento. Tenta daqui a instantes.",
    recipientUnavailable: "Um dos especialistas já não está disponível para este pedido. Pede ao Panfilo.ai outra lista.",
    limitOpen: "Já tens 2 pedidos em aberto. Espera pelas respostas ou retira um.",
    limitDaily: "Já fizeste 3 pedidos nas últimas 24 horas; tenta amanhã.",
    textContact: "O texto não pode levar contactos, links, IBAN nem o teu nome: tira-os e tenta de novo.",
    requestInvalid: "O pedido tem um campo inválido{field}.",
    requestCompliance: "Há um pedido de conformidade pendente na tua conta: resolve-o antes de pedires propostas a especialistas.",
    requestBlocked: "Esta conta não pode pedir propostas a especialistas.",
    requestClosed: "Este pedido já não está em aberto.",
    requestNotFound: "Esse pedido não existe ou não é teu.",
    quoteNotFound: "Essa proposta não existe ou não é de um pedido teu.",
    quoteExpired: "Essa proposta expirou: já não pode ser aceite nem ajustada. Podes pedir ao Panfilo.ai que faça um novo pedido de propostas.",
    quoteReplaced: "O especialista substituiu essa proposta: vê a nova.",
    quoteSpecialistUnavailable: "Essa proposta já não pode ser aceite: o especialista deixou de estar disponível.",
    quoteVideoClosed: "As sessões por vídeo deste especialista não estão abertas de momento: essa proposta não pode ser aceite.",
    specialist: "um especialista",
    slotInvalid: "Esse horário já não pode ser marcado (não é um dos propostos, já passou ou saiu da agenda do especialista): escolhe outro dos propostos ou pede outros horários.",
    adjustDone: "Já pediste um ajuste a este especialista; só há uma ronda.",
    adjustRevised: "Este especialista já reviu a proposta uma vez: podes aceitá-la, mas já não pedir um ajuste.",
    adjustInvalid: "O ajuste não é válido: um preço-alvo na moeda da proposta (não numa proposta gratuita), uma das durações possíveis ou outros horários.",
    nothingToChange: "Diz o que pedir: um preço-alvo, outra duração ou outros horários.",
    generic: "Não foi possível concluir o pedido. Tenta de novo.",
    cardRequest: "Pedir propostas a {n} especialistas: {names}",
    cardRequestOne: "Pedir proposta a {names}",
    cardWithdraw: "Retirar o pedido {ref}",
    cardAccept: "Aceitar a proposta de {name} e marcar: {when} · {price}",
    cardAdjust: "Pedir um ajuste a {name}: {targets}",
    free: "Gratuito",
    otherTimes: "outros horários",
  },
  en: {
    closed: "Requests for specialists' quotes are not available right now.",
    unavailable: "Specialists are unavailable right now. Try again in a moment.",
    recipientUnavailable: "One of the specialists is no longer available for this request. Ask Panfilo.ai for another list.",
    limitOpen: "You already have 2 open requests. Wait for the answers or withdraw one.",
    limitDaily: "You already made 3 requests in the last 24 hours; try tomorrow.",
    textContact: "The text cannot carry contacts, links, an IBAN or your name: remove them and try again.",
    requestInvalid: "The request has an invalid field{field}.",
    requestCompliance: "A compliance request is pending on your account: resolve it before asking specialists for quotes.",
    requestBlocked: "This account cannot ask specialists for quotes.",
    requestClosed: "This request is no longer open.",
    requestNotFound: "That request does not exist or is not yours.",
    quoteNotFound: "That quote does not exist or is not from one of your requests.",
    quoteExpired: "That quote has expired: it can no longer be accepted or adjusted. You can ask Panfilo.ai to make a new request for quotes.",
    quoteReplaced: "The specialist replaced that quote: see the new one.",
    quoteSpecialistUnavailable: "That quote can no longer be accepted: the specialist is no longer available.",
    quoteVideoClosed: "This specialist's video sessions are not open at the moment: that quote cannot be accepted.",
    specialist: "a specialist",
    slotInvalid: "That time can no longer be booked (not one of those proposed, past, or out of the specialist's schedule): choose another proposed time or ask for other times.",
    adjustDone: "You already asked this specialist for an adjustment; there is only one round.",
    adjustRevised: "This specialist already revised the proposal once: you can accept it, but no longer ask for an adjustment.",
    adjustInvalid: "The adjustment is not valid: a target price in the quote's currency (not on a free quote), one of the possible lengths, or other times.",
    nothingToChange: "Say what to ask for: a target price, another length or other times.",
    generic: "The request could not be completed. Try again.",
    cardRequest: "Ask {n} specialists for quotes: {names}",
    cardRequestOne: "Ask {names} for a quote",
    cardWithdraw: "Withdraw request {ref}",
    cardAccept: "Accept {name}'s quote and book: {when} · {price}",
    cardAdjust: "Ask {name} for an adjustment: {targets}",
    free: "Free",
    otherTimes: "other times",
  },
  fr: {
    closed: "Les demandes de propositions aux spécialistes ne sont pas disponibles pour le moment.",
    unavailable: "Les spécialistes ne sont pas disponibles pour le moment. Réessayez dans un instant.",
    recipientUnavailable: "L'un des spécialistes n'est plus disponible pour cette demande. Demandez une autre liste à Panfilo.ai.",
    limitOpen: "Vous avez déjà 2 demandes en cours. Attendez les réponses ou retirez-en une.",
    limitDaily: "Vous avez déjà fait 3 demandes ces dernières 24 heures ; réessayez demain.",
    textContact: "Le texte ne peut pas contenir de contacts, de liens, d'IBAN ni votre nom : retirez-les et réessayez.",
    requestInvalid: "La demande contient un champ invalide{field}.",
    requestCompliance: "Une demande de conformité est en attente sur votre compte : traitez-la avant de demander des propositions aux spécialistes.",
    requestBlocked: "Ce compte ne peut pas demander de propositions aux spécialistes.",
    requestClosed: "Cette demande n'est plus en cours.",
    requestNotFound: "Cette demande n'existe pas ou n'est pas la vôtre.",
    quoteNotFound: "Cette proposition n'existe pas ou ne vient pas d'une de vos demandes.",
    quoteExpired: "Cette proposition a expiré : elle ne peut plus être acceptée ni ajustée. Vous pouvez demander à Panfilo.ai de faire une nouvelle demande de propositions.",
    quoteReplaced: "Le spécialiste a remplacé cette proposition : voyez la nouvelle.",
    quoteSpecialistUnavailable: "Cette proposition ne peut plus être acceptée : le spécialiste n'est plus disponible.",
    quoteVideoClosed: "Les séances en visio de ce spécialiste ne sont pas ouvertes pour le moment : cette proposition ne peut pas être acceptée.",
    specialist: "un spécialiste",
    slotInvalid: "Cet horaire ne peut plus être réservé (pas parmi ceux proposés, passé ou sorti de l'agenda du spécialiste) : choisissez-en un autre ou demandez d'autres horaires.",
    adjustDone: "Vous avez déjà demandé un ajustement à ce spécialiste ; il n'y a qu'un seul tour.",
    adjustRevised: "Ce spécialiste a déjà révisé sa proposition une fois : vous pouvez l'accepter, mais plus demander d'ajustement.",
    adjustInvalid: "L'ajustement n'est pas valide : un prix cible dans la devise de la proposition (pas sur une proposition gratuite), une des durées possibles ou d'autres horaires.",
    nothingToChange: "Dites ce qu'il faut demander : un prix cible, une autre durée ou d'autres horaires.",
    generic: "La demande n'a pas pu être terminée. Réessayez.",
    cardRequest: "Demander des propositions à {n} spécialistes : {names}",
    cardRequestOne: "Demander une proposition à {names}",
    cardWithdraw: "Retirer la demande {ref}",
    cardAccept: "Accepter la proposition faite par {name} et réserver : {when} · {price}",
    cardAdjust: "Demander un ajustement à {name} : {targets}",
    free: "Gratuit",
    otherTimes: "d'autres horaires",
  },
  es: {
    closed: "Las solicitudes de propuestas a especialistas no están disponibles en este momento.",
    unavailable: "Los especialistas no están disponibles en este momento. Inténtalo dentro de un momento.",
    recipientUnavailable: "Uno de los especialistas ya no está disponible para esta solicitud. Pide a Panfilo.ai otra lista.",
    limitOpen: "Ya tienes 2 solicitudes abiertas. Espera las respuestas o retira una.",
    limitDaily: "Ya hiciste 3 solicitudes en las últimas 24 horas; prueba mañana.",
    textContact: "El texto no puede llevar contactos, enlaces, IBAN ni tu nombre: quítalos e inténtalo de nuevo.",
    requestInvalid: "La solicitud tiene un campo inválido{field}.",
    requestCompliance: "Hay una solicitud de cumplimiento pendiente en tu cuenta: resuélvela antes de pedir propuestas a especialistas.",
    requestBlocked: "Esta cuenta no puede pedir propuestas a especialistas.",
    requestClosed: "Esta solicitud ya no está abierta.",
    requestNotFound: "Esa solicitud no existe o no es tuya.",
    quoteNotFound: "Esa propuesta no existe o no es de una solicitud tuya.",
    quoteExpired: "Esa propuesta expiró: ya no se puede aceptar ni ajustar. Puedes pedir a Panfilo.ai que haga una nueva solicitud de propuestas.",
    quoteReplaced: "El especialista reemplazó esa propuesta: mira la nueva.",
    quoteSpecialistUnavailable: "Esa propuesta ya no se puede aceptar: el especialista ya no está disponible.",
    quoteVideoClosed: "Las sesiones por vídeo de este especialista no están abiertas en este momento: esa propuesta no se puede aceptar.",
    specialist: "un especialista",
    slotInvalid: "Ese horario ya no se puede reservar (no es uno de los propuestos, ya pasó o salió de la agenda del especialista): elige otro de los propuestos o pide otros horarios.",
    adjustDone: "Ya pediste un ajuste a este especialista; solo hay una ronda.",
    adjustRevised: "Este especialista ya revisó la propuesta una vez: puedes aceptarla, pero ya no pedir un ajuste.",
    adjustInvalid: "El ajuste no es válido: un precio objetivo en la moneda de la propuesta (no en una propuesta gratuita), una de las duraciones posibles u otros horarios.",
    nothingToChange: "Di qué pedir: un precio objetivo, otra duración u otros horarios.",
    generic: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    cardRequest: "Pedir propuestas a {n} especialistas: {names}",
    cardRequestOne: "Pedir propuesta a {names}",
    cardWithdraw: "Retirar la solicitud {ref}",
    cardAccept: "Aceptar la propuesta de {name} y reservar: {when} · {price}",
    cardAdjust: "Pedir un ajuste a {name}: {targets}",
    free: "Gratis",
    otherTimes: "otros horarios",
  },
} as const;

type PanfiloMessage = keyof (typeof PANFILO_MESSAGES)["pt"];

function panfiloSay(language: string, key: PanfiloMessage, values: Readonly<Record<string, string>> = {}): string {
  const table = (PANFILO_MESSAGES as Record<string, Record<PanfiloMessage, string>>)[language] ?? PANFILO_MESSAGES.pt;
  return fillCopy(table[key], values);
}

/**
 * What the database refused about a request or a quote, as the member reads it (the hints are the
 * contract of the two Modo PANFILO.ai migrations). The page as it is now — no longer taking bookings,
 * its video sessions closed — is said about the quote, no service being involved; a hint the booking
 * rules own — the caps, the slot, the compliance and ban gates an acceptance meets, as it makes a
 * booking — is bookingFailure's. A new request's own gates are quoteRequestFailure's.
 */
function panfiloFailure(result: RpcResult, language: string): ToolError {
  const hint = typeof result.data?.hint === "string" ? result.data.hint : "";
  switch (hint) {
    case "panfilo_closed": return new ToolError("invalid", panfiloSay(language, "closed"));
    // One of the ids no longer resolves to an eligible specialist (and nobody is told why): the model is pointed back to find_case_specialists.
    case "panfilo_recipient_unavailable": return new ToolError("not_found", panfiloSay(language, "recipientUnavailable"));
    case "panfilo_limit_open": return new ToolError("invalid", panfiloSay(language, "limitOpen"));
    case "panfilo_limit_daily": return new ToolError("invalid", panfiloSay(language, "limitDaily"));
    case "panfilo_text_contact": return new ToolError("invalid", panfiloSay(language, "textContact"));
    case "panfilo_request_invalid": {
      const details = typeof result.data?.details === "string" && FIELD_NAME.test(result.data.details) ? result.data.details : "";
      return new ToolError("invalid", panfiloSay(language, "requestInvalid", { field: details ? ` (${details})` : "" }));
    }
    case "panfilo_request_closed": return new ToolError("invalid", panfiloSay(language, "requestClosed"));
    case "panfilo_request_unavailable": return new ToolError("not_found", panfiloSay(language, "requestNotFound"));
    case "panfilo_quote_unavailable": return new ToolError("not_found", panfiloSay(language, "quoteNotFound"));
    case "panfilo_quote_expired": return new ToolError("invalid", panfiloSay(language, "quoteExpired"));
    case "panfilo_quote_replaced": return new ToolError("invalid", panfiloSay(language, "quoteReplaced"));
    case "panfilo_slot_invalid": return new ToolError("invalid", panfiloSay(language, "slotInvalid"));
    case "panfilo_adjust_done": return new ToolError("invalid", panfiloSay(language, "adjustDone"));
    case "panfilo_adjust_revised": return new ToolError("invalid", panfiloSay(language, "adjustRevised"));
    case "panfilo_adjust_invalid": return new ToolError("invalid", panfiloSay(language, "adjustInvalid"));
    // Whether the page stopped taking bookings or a block stands between the two, nobody is told which.
    // "invalid", not "not_found": the quote's id is right, so the model is not sent looking for another.
    case "booking_unavailable": return new ToolError("invalid", panfiloSay(language, "quoteSpecialistUnavailable"));
    case "booking_mode_invalid": return new ToolError("invalid", panfiloSay(language, "quoteVideoClosed"));
    default:
      return hint.startsWith("booking_") || hint === "compliance_pending" || hint === "account_blocked"
        ? bookingFailure(result, language)
        : new ToolError("unavailable", panfiloSay(language, "generic"));
  }
}

/** What the database refused about a new request: asking for quotes books nothing, so the account's own gates say what they stop. */
function quoteRequestFailure(result: RpcResult, language: string): ToolError {
  const hint = typeof result.data?.hint === "string" ? result.data.hint : "";
  if (hint === "compliance_pending") return new ToolError("invalid", panfiloSay(language, "requestCompliance"));
  if (hint === "account_blocked") return new ToolError("invalid", panfiloSay(language, "requestBlocked"));
  return panfiloFailure(result, language);
}

/** "80 EUR", or the word for free: a quote's price as a card says it. */
function priceText(price: number, currency: string | null, language: string): string {
  if (price === 0 || currency === null) return panfiloSay(language, "free");
  return `${new Intl.NumberFormat(LOCALES[language] ?? "pt-PT", { maximumFractionDigits: 2 }).format(price)} ${currency}`;
}

/** "terça-feira, 3 de novembro, 09:00 (Europe/Lisbon)": one instant as the member reads it. */
function instantIn(ms: number, zone: string, language: string): string {
  return `${dayIn(ms, zone, language)}, ${clockIn(ms, zone, language)} (${zone})`;
}

/** The conversation's language, one of the four the database accepts for a request. */
function requestLanguage(deps: ToolDeps): PanfiloLanguage {
  return isPanfiloLanguage(deps.language) ? deps.language : "pt";
}

/**
 * The request's title and brief in each language its specialists' accounts read, other than the member's
 * (worker/ai/panfiloTranslate.ts). None when the Worker cannot translate or the languages cannot be read:
 * the request then goes in the member's words.
 */
async function quoteRequestTexts(deps: ToolDeps, specialistIds: string[], caseType: string, text: RequestText): Promise<Array<{ language: PanfiloLanguage } & RequestText>> {
  if (!deps.translate) return [];
  const languages = await deps.rpc("panfilo_recipient_languages", { p_business_ids: specialistIds, p_case_type: caseType });
  return languages.ok ? requestTranslations(text, requestLanguage(deps), languages.data, deps.translate) : [];
}

interface CaseGate {
  /** Whether requests may be made at all (the platform switch): false, and nobody is eligible. Null when nothing was asked. */
  open: boolean | null;
  candidates: CandidateFacts[];
}

/**
 * Who may receive this member's request, from the database (panfilo_case_candidates, as the member):
 * the ELIGIBLE subset of the ids, with the facts the ranking needs. Read live for every card and
 * every run — never the catalogue cache, which knows nothing of the mode, blocks, bans or capacity —
 * and a gate that cannot be read means nobody: unavailable, never "everyone".
 */
async function readCaseCandidates(deps: ToolDeps, ids: readonly string[], caseType: string): Promise<CaseGate> {
  if (ids.length === 0) return { open: null, candidates: [] };
  const result = await deps.rpc("panfilo_case_candidates", { p_business_ids: ids, p_case_type: caseType });
  if (!result.ok || !result.data || typeof result.data !== "object") throw new ToolError("unavailable", panfiloSay(deps.language, "unavailable"));
  const gate = result.data as Record<string, unknown>;
  const open = gate.open === true;
  return {
    open,
    // With the switch closed nobody is eligible, whatever rows came with the answer.
    candidates: (open && Array.isArray(gate.candidates) ? gate.candidates : [])
      .filter((row): row is Record<string, unknown> => !!row && typeof row === "object")
      .map(toCandidateFacts)
      .filter((row): row is CandidateFacts => row !== null),
  };
}

interface CaseCatalogue {
  /** The specialists who offer the kind of help asked, best fit first (at most CASE_CANDIDATES_MAX). */
  ids: string[];
  /** By id: whether the fit is exact; nobody when no kind was asked. */
  kindMatches: Map<string, { exact: boolean }>;
  /** By id: up to three listed services. */
  services: Map<string, string[]>;
}

/** The cached catalogue's say on who offers the kind of help asked (matching.ts); null when the lists cannot be read. */
/**
 * The kinds a case is ranked on: the kind asked for and those the member's own words name. One rule for
 * find_case_specialists and the request card, so "the most qualified" is the same person in both.
 */
function caseKinds(kind: unknown, need: unknown): HelpKind[] {
  return [...new Set<HelpKind>([...HELP_KIND_IDS.filter((id) => id === kind), ...kindsAsked(foldWords(String(need ?? "")))])];
}

/** The city a case names, as the catalogue ranks it: none when the member named none. */
function cityWordsOf(city: unknown): string[] {
  return typeof city === "string" ? foldWords(city) : [];
}

async function rankCaseCatalogue(deps: ToolDeps, kinds: readonly HelpKind[], country: string, cityWords: readonly string[]): Promise<CaseCatalogue | null> {
  const [businesses, services] = await Promise.all([deps.list("businesses"), deps.list("services")]);
  if (businesses === null) return null;
  const matches = rankSpecialists(
    businesses.map(toMatchableSpecialist).filter((row): row is MatchableSpecialist => row !== null),
    (services ?? []).map(toSpecialistService).filter((row): row is SpecialistService => row !== null),
    { destinationCode: country, cityWords, kinds },
    CASE_CANDIDATES_MAX,
  );
  const idOf = (match: { specialist: MatchableSpecialist }) => match.specialist.id.toLowerCase();
  return {
    ids: matches.map(idOf),
    kindMatches: new Map(kinds.length > 0 ? matches.map((match): [string, { exact: boolean }] => [idOf(match), { exact: match.exact }]) : []),
    services: new Map(matches.map((match): [string, string[]] => [idOf(match), match.services])),
  };
}

/** The member's requests, as the member (panfilo_requests_mine); a shape the contract does not promise throws, and the tool is unavailable. */
async function readQuoteRequests(deps: ToolDeps, requestId: string | null, limit: number): Promise<PanfiloRequestsPayload> {
  const result = await deps.rpc("panfilo_requests_mine", { p_request_id: requestId, p_limit: limit });
  if (!result.ok) throw panfiloFailure(result, deps.language);
  return parsePanfiloRequestsPayload(result.data);
}

function findQuote(requests: readonly PanfiloRequest[], quoteId: string): { request: PanfiloRequest; recipient: PanfiloRecipient; quote: PanfiloQuote } | null {
  for (const request of requests) {
    for (const recipient of request.recipients) {
      const quote = recipient.quotes.find((candidate) => candidate.id.toLowerCase() === quoteId);
      if (quote) return { request, recipient, quote };
    }
  }
  return null;
}

/** Letters and digits only, lower case, accents folded: the way two names are compared. */
function foldName(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Whether the text names the member (their full name, whole, in any case or accent): what a request must not carry before acceptance. */
function namesPerson(value: string, fullName: string): boolean {
  const name = foldName(fullName);
  if (name.length < 3) return false;
  return ` ${foldName(value)} `.includes(` ${name} `);
}

interface QuoteRequestFacts {
  /** The specialists the request reaches, the most qualified first (the database keeps this order as `rank`). */
  recipients: RankedCandidate[];
  /** Other eligible specialists, by rank: what the card's 1-or-3 control may swap in. */
  alternatives: RankedCandidate[];
  /** The specialist ranked first among all of them, asked or not: who "only the most qualified" means. */
  mostQualifiedId: string;
  country: string;
}

/**
 * What a request for quotes would really do, for the exact arguments: the text is checked for what
 * it must not carry, and every specialist the member named is read again through the database's gate
 * (one read, with the catalogue's ranking for the alternatives). Run by prepare for the card, and
 * again by run for the reasons the database records with each recipient — the same facts, read twice
 * rather than carried in an argument the schema does not declare.
 */
async function readQuoteRequest(args: Record<string, unknown>, deps: ToolDeps): Promise<QuoteRequestFacts> {
  const asked = [...new Set((Array.isArray(args.specialist_ids) ? args.specialist_ids : []).map((id) => String(id).toLowerCase()))];
  if (asked.length === 0) throw new ToolError("invalid", "Name at least one specialist, by an id find_case_specialists returned.");
  const country = countryCode(args.country, "country");
  const written = `${String(args.title)}\n${String(args.brief)}`;
  if (containsWebAddress(written) || containsContactDetails(written)) throw new ToolError("invalid", panfiloSay(deps.language, "textContact"));
  const account = await loadAccountProfile(deps);
  const fullName = text(account?.full_name, 120);
  if (fullName && namesPerson(written, fullName)) throw new ToolError("invalid", panfiloSay(deps.language, "textContact"));

  // Ranked exactly as find_case_specialists ranked it for the member: the same kinds, the same city.
  const catalogue = await rankCaseCatalogue(deps, caseKinds(args.kind, args.need), country, cityWordsOf(args.city));
  const ids = [...asked, ...(catalogue?.ids ?? []).filter((id) => !asked.includes(id))].slice(0, CASE_CANDIDATES_MAX);
  const gate = await readCaseCandidates(deps, ids, String(args.case_type));
  if (gate.open === false) throw new ToolError("invalid", panfiloSay(deps.language, "closed"));
  const ranked = rankCandidates({ candidates: gate.candidates, kindMatches: catalogue?.kindMatches ?? new Map(), country, language: deps.language });
  const recipients = ranked.filter((entry) => asked.includes(entry.candidate.id));
  // Every specialist the member named must still be eligible — one who is not makes the whole request impossible, and nobody is told why.
  if (recipients.length !== asked.length) throw new ToolError("not_found", panfiloSay(deps.language, "recipientUnavailable"));
  // Both lists keep the ranking's order, so the first of all is the first of one of them.
  return { recipients, alternatives: ranked.filter((entry) => !asked.includes(entry.candidate.id)).slice(0, QUOTE_RECIPIENTS_MAX), mostQualifiedId: ranked[0].candidate.id, country };
}

function cardCandidate(entry: RankedCandidate): QuoteRequestCandidate {
  return { id: entry.candidate.id, name: modelName(entry.candidate.name), verified: entry.candidate.verified, reasons: entry.reasons };
}

/** The terms of a quote the member is about to accept, as panfilo_quote_terms states them. */
interface QuoteTerms {
  quoteId: string;
  requestId: string;
  requestRef: string;
  title: string | null;
  businessName: string | null;
  timeZone: string;
  startsAt: string;
  endsAt: string;
  minutes: number;
  price: number;
  currency: string | null;
  includesTaxes: boolean;
  mode: "standard" | "video";
  confirmation: "auto" | "manual";
  validUntil: string;
  version: number;
  slotFree: boolean;
}

function readQuoteTerms(raw: unknown): QuoteTerms | null {
  if (!raw || typeof raw !== "object") return null;
  const terms = raw as Record<string, unknown>;
  const instant = (value: unknown) => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null);
  const quoteId = text(terms.quote_id, 36);
  const requestId = text(terms.request_id, 36);
  const requestRef = text(terms.request_ref, 10);
  const timeZone = knownZone(terms.time_zone);
  const startsAt = instant(terms.starts_at);
  const endsAt = instant(terms.ends_at);
  const validUntil = instant(terms.valid_until);
  const minutes = number(terms.minutes);
  const price = number(terms.price);
  const version = number(terms.version);
  const includesTaxes = typeof terms.price_includes_taxes === "boolean" ? terms.price_includes_taxes : null;
  const slotFree = typeof terms.slot_free === "boolean" ? terms.slot_free : null;
  const mode = terms.mode === "standard" || terms.mode === "video" ? terms.mode : null;
  const confirmation = terms.confirmation === "auto" || terms.confirmation === "manual" ? terms.confirmation : null;
  if (!quoteId || !requestId || !requestRef || !PANFILO_REQUEST_REF.test(requestRef) || !timeZone || !startsAt || !endsAt || !validUntil) return null;
  if (minutes === null || price === null || version === null || includesTaxes === null || slotFree === null || mode === null || confirmation === null) return null;
  return {
    quoteId: quoteId.toLowerCase(),
    requestId: requestId.toLowerCase(),
    requestRef,
    title: cleanItemText(terms.title, 80) || null,
    businessName: modelName(terms.business_name),
    timeZone,
    startsAt,
    endsAt,
    minutes,
    price,
    currency: text(terms.currency, 5),
    includesTaxes,
    mode,
    confirmation,
    validUntil,
    version,
    slotFree,
  };
}

/** A quote as the tools answer it: typed terms, the proposed times also as text in the member's zone, the note for the member (forModel drops it). */
function quoteFacts(quote: PanfiloQuote, memberZone: string | null, language: string): Record<string, unknown> {
  const zone = memberZone ?? knownZone(quote.timeZone) ?? "UTC";
  return {
    id: quote.id,
    version: quote.version,
    status: quote.status,
    price: quote.price,
    currency: quote.currency,
    price_includes_taxes: quote.priceIncludesTaxes,
    duration_minutes: quote.durationMinutes,
    mode: quote.mode,
    panfilo_may_book: quote.panfiloMayBook,
    proposed_times: quote.proposedTimes.map((iso) => new Date(Date.parse(iso)).toISOString()),
    proposed_times_text: quote.proposedTimes.map((iso) => instantIn(Date.parse(iso), zone, language)),
    time_zone: quote.timeZone,
    turnaround: quote.turnaroundValue !== null && quote.turnaroundUnit !== null ? { value: quote.turnaroundValue, unit: quote.turnaroundUnit } : null,
    note: quote.note,
    valid_until: quote.validUntil,
    booking_id: quote.bookingId,
    created_at: quote.createdAt,
  };
}

function recipientFacts(recipient: PanfiloRecipient, memberZone: string | null, language: string): Record<string, unknown> {
  return {
    id: recipient.id,
    specialist_id: recipient.businessId,
    specialist: cleanItemText(recipient.businessName, 120) || null,
    // What the model reads of the name, through modelName from the name as written: the page's cleaned copy
    // turns invisible characters into spaces, and an address split by one would then read as two words.
    specialist_for_model: modelName(recipient.businessName),
    verified: recipient.verified,
    rank: recipient.rank,
    reasons: recipient.reasons,
    status: recipient.status,
    seen_at: recipient.seenAt,
    answer_due_at: recipient.answerDueAt,
    adjustment: recipient.adjRequestedAt !== null
      ? { target_price: recipient.adjTargetPrice, target_minutes: recipient.adjTargetMinutes, other_times: recipient.adjOtherTimes, requested_at: recipient.adjRequestedAt, answer: recipient.adjAnswer }
      : null,
    quotes: recipient.quotes.map((quote) => quoteFacts(quote, memberZone, language)),
  };
}

/** One request as get_quote_requests answers it: the states, the quotes, and the two readings made by code (panfiloQuotes.ts). */
function requestFacts(request: PanfiloRequest, memberZone: string | null, language: string): Record<string, unknown> {
  return {
    id: request.id,
    ref: request.ref,
    status: request.status,
    title: request.title,
    brief: request.brief,
    case_type: request.caseType,
    help_kind: request.helpKind,
    country_code: request.countryCode,
    language: request.language,
    mode_wanted: request.modeWanted,
    time_window: request.timeWindow,
    strategy: request.strategy,
    sensitive: request.sensitive,
    created_at: request.createdAt,
    expires_at: request.expiresAt,
    closed_at: request.closedAt,
    progress: requestProgress(request.recipients),
    comparison: compareQuotes(activeQuotes(request.recipients)),
    recipients: request.recipients.map((recipient) => recipientFacts(recipient, memberZone, language)),
  };
}

const CANDIDATE_REASONS: ReadonlySet<string> = new Set(["exact_kind", "verified", "rating", "country", "language"]);

/** The page's own markers, as words: cleanItemText drops their brackets, and a name is no place for them either. */
const MARKER_WORDS = new RegExp(`\\b(?:${[...DISCOVERY_BLOCK_MARKERS, "FINAL_PLAN", "YESNO_CHECK"].join("|")})\\b`, "g");

/**
 * What a specialist wrote — a page's name, a service's title — as the MODEL may read it: cleaned, with no
 * marker and no address or number to reach anyone by. Every such text the Modo PANFILO.ai tools answer
 * goes through it, the cards' too: what the member confirms names nobody's contact either.
 */
function modelName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // Stripped as written first (an address with a symbol or an invisible character inside is still one
  // run there; the strip also reads the text with the invisible characters deleted). Then cleaned and
  // the markers taken out — a marker glued to a number stands alone once the number is gone — and
  // stripped again: cleaning only turns characters into spaces.
  const cleaned = cleanItemText(stripContactDetails(value), Number.MAX_SAFE_INTEGER).replace(MARKER_WORDS, " ");
  const name = cleanItemText(stripContactDetails(cleaned), 120);
  // What is left of a name that was only ways to reach someone ("-", "/") names nobody.
  return /[\p{L}\p{N}]/u.test(name) ? name : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function records(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.map(record).filter((row): row is Record<string, unknown> => row !== null) : [];
}

function strings(value: unknown, max: number): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, max) : [];
}

/**
 * get_quote_requests as the MODEL reads it — built field by field from the result, an allowlist: typed
 * values, the proposed times as the Worker wrote them, specialists' names through modelName, and
 * of a specialist's note only whether there is one. Nothing a specialist typed is in it.
 */
function quoteRequestsForModel(result: unknown): unknown {
  const whole = record(result);
  if (!whole) return result;
  return {
    open_count: number(whole.open_count),
    link: text(whole.link, 80),
    requests: records(whole.requests).map((request) => ({
      id: text(request.id, 36),
      ref: text(request.ref, 10),
      status: text(request.status, 20),
      title: cleanItemText(request.title, 80) || null,
      case_type: text(request.case_type, 40),
      help_kind: text(request.help_kind, 20),
      country_code: text(request.country_code, 2),
      mode_wanted: text(request.mode_wanted, 10),
      time_window: text(request.time_window, 20),
      strategy: text(request.strategy, 10),
      sensitive: request.sensitive === true,
      created_at: text(request.created_at, 40),
      expires_at: text(request.expires_at, 40),
      closed_at: text(request.closed_at, 40),
      progress: record(request.progress),
      comparison: record(request.comparison),
      recipients: records(request.recipients).map((recipient) => {
        const adjustment = record(recipient.adjustment);
        return {
          id: text(recipient.id, 36),
          specialist_id: text(recipient.specialist_id, 36),
          specialist: text(recipient.specialist_for_model, 120),
          verified: recipient.verified === true,
          rank: number(recipient.rank),
          reasons: strings(recipient.reasons, 6).filter((reason) => CANDIDATE_REASONS.has(reason)),
          status: text(recipient.status, 30),
          seen_at: text(recipient.seen_at, 40),
          answer_due_at: text(recipient.answer_due_at, 40),
          adjustment: adjustment
            ? { target_price: number(adjustment.target_price), target_minutes: number(adjustment.target_minutes), other_times: adjustment.other_times === true, requested_at: text(adjustment.requested_at, 40), answer: text(adjustment.answer, 10) }
            : null,
          quotes: records(recipient.quotes).map((quote) => {
            const turnaround = record(quote.turnaround);
            return {
              id: text(quote.id, 36),
              version: number(quote.version),
              status: text(quote.status, 20),
              price: number(quote.price),
              currency: text(quote.currency, 5),
              price_includes_taxes: quote.price_includes_taxes === true,
              duration_minutes: number(quote.duration_minutes),
              mode: text(quote.mode, 10),
              panfilo_may_book: quote.panfilo_may_book === true,
              proposed_times: strings(quote.proposed_times, 3),
              proposed_times_text: strings(quote.proposed_times_text, 3),
              time_zone: text(quote.time_zone, 64),
              turnaround: turnaround ? { value: number(turnaround.value), unit: text(turnaround.unit, 10) } : null,
              has_note: typeof quote.note === "string" && quote.note.trim() !== "",
              valid_until: text(quote.valid_until, 40),
              booking_id: text(quote.booking_id, 36),
            };
          }),
        };
      }),
    })),
  };
}

const MENTORING_ROLES = new Set(["mentor", "client"]);
const TRAVEL_STATUSES = new Set(["pending", "confirmed", "cancelled", "unknown"]);

/**
 * get_booking_status as the MODEL reads it — an allowlist built field by field: each consultation's
 * state, date and service with the specialist's name through modelName; each video session's times,
 * state and the member's role in it — never the other party's name, which that person typed (when the
 * member is the mentor it is another member's). The page keeps the whole answer and shows the names.
 * A travel booking keeps its provider, reference and state; a provider's free-form details stay out.
 */
function bookingStatusForModel(result: unknown): unknown {
  const whole = record(result);
  if (!whole) return result;
  const mentoring = record(whole.mentoring);
  const travel = record(whole.travel);
  return {
    consultations: records(whole.consultations).map((consultation) => ({
      id: text(consultation.id, 36),
      status: text(consultation.status, 30),
      date: text(consultation.date, 10),
      time: text(consultation.time, 8),
      specialist: modelName(consultation.specialist),
      service: cleanItemText(consultation.service, 120) || null,
      link: text(consultation.link, 40),
    })),
    mentoring: mentoring
      ? {
        enabled: mentoring.enabled === true,
        available: mentoring.available === true,
        sessions: records(mentoring.sessions).map((session) => ({
          booking_id: text(session.booking_id, 36),
          role: typeof session.role === "string" && MENTORING_ROLES.has(session.role) ? session.role : null,
          starts_at: text(session.starts_at, 40),
          ends_at: text(session.ends_at, 40),
          join_opens_at: text(session.join_opens_at, 40),
          status: text(session.status, 30),
        })),
      }
      : null,
    travel: travel
      ? {
        pending: travel.pending === true,
        message: text(travel.message, 300),
        bookings: records(travel.bookings).map((booking) => ({
          provider: text(booking.provider, 60),
          reference: text(booking.reference, 80),
          status: typeof booking.status === "string" && TRAVEL_STATUSES.has(booking.status) ? booking.status : null,
        })),
      }
      : null,
  };
}

/** A request as request_specialist_quotes answers it: when it sends one, and when a confirm it already carried out is read back. */
function quoteRequestSent(request: PanfiloRequest): Record<string, unknown> {
  return {
    request: {
      id: request.id,
      ref: request.ref,
      status: request.status,
      recipients: request.recipients.map((recipient) => ({ id: recipient.businessId, name: modelName(recipient.businessName), status: recipient.status })),
      expires_at: request.expiresAt,
    },
    link: PROPOSALS_PATH,
  };
}

/** A withdrawn request as withdraw_quote_request answers it. */
function requestWithdrawn(request: PanfiloRequest): Record<string, unknown> {
  return { request: { id: request.id, ref: request.ref, status: request.status } };
}

/** An adjustment asked of one specialist, as ask_quote_adjustment answers it. */
function adjustmentAsked(request: PanfiloRequest, recipient: PanfiloRecipient): Record<string, unknown> {
  return { request_ref: request.ref, recipient_status: recipient.status, answer_due_at: recipient.answerDueAt };
}

/** An adjustment's targets as the database takes and keeps them: null where none was asked. */
function adjustmentTargets(args: Record<string, unknown>): { price: number | null; minutes: number | null; otherTimes: true | null } {
  return {
    price: typeof args.target_price === "number" ? args.target_price : null,
    minutes: typeof args.target_minutes === "number" ? args.target_minutes : null,
    otherTimes: args.other_times === true ? true : null,
  };
}

/** panfilo_quote_accept for the signed arguments, as the member, in their zone: it books — or, for a quote it already accepted, answers that booking. */
function acceptQuote(args: Record<string, unknown>, deps: ToolDeps): Promise<RpcResult> {
  return deps.rpc("panfilo_quote_accept", {
    p_quote_id: String(args.quote_id).toLowerCase(),
    p_starts_at: args.starts_at,
    p_customer_time_zone: knownZone(deps.timeZone),
  });
}

const PENDING_TASKS_MAX = 50;
const PROFILE_VISITS_MAX = 50;

type ProfileVisitToolRow = {
  place_name: string;
  country_code: string;
  country_name: string;
  visited_at: string;
  lat?: number;
  lon?: number;
};

type ProfileVisitCountrySummary = {
  code: string;
  name: string;
  visit_count: number;
  first_visited_at: string;
  last_visited_at: string;
  places: Array<{ place_name: string; visited_at: string }>;
};

type ProfileVisitsToolResult = {
  total: number;
  visits: ProfileVisitToolRow[];
  countries: ProfileVisitCountrySummary[];
};

function asVisitToolRow(value: unknown): ProfileVisitToolRow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.place_name !== "string"
    || typeof row.country_code !== "string"
    || typeof row.country_name !== "string"
    || typeof row.visited_at !== "string") {
    return null;
  }
  const code = row.country_code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  const out: ProfileVisitToolRow = {
    place_name: row.place_name.trim().slice(0, 200),
    country_code: code,
    country_name: row.country_name.trim().slice(0, 120),
    visited_at: row.visited_at.trim().slice(0, 40),
  };
  if (typeof row.lat === "number" && Number.isFinite(row.lat)) out.lat = row.lat;
  if (typeof row.lon === "number" && Number.isFinite(row.lon)) out.lon = row.lon;
  return out;
}

function groupVisitsForPanfilo(visits: ProfileVisitToolRow[]): ProfileVisitCountrySummary[] {
  const byCode = new Map<string, ProfileVisitCountrySummary>();
  for (const visit of visits) {
    let country = byCode.get(visit.country_code);
    if (!country) {
      country = {
        code: visit.country_code,
        name: visit.country_name,
        visit_count: 0,
        first_visited_at: visit.visited_at,
        last_visited_at: visit.visited_at,
        places: [],
      };
      byCode.set(visit.country_code, country);
    }
    country.visit_count += 1;
    if (visit.visited_at < country.first_visited_at) country.first_visited_at = visit.visited_at;
    if (visit.visited_at > country.last_visited_at) country.last_visited_at = visit.visited_at;
    if (country.places.length < 12) {
      country.places.push({ place_name: visit.place_name, visited_at: visit.visited_at });
    }
  }
  return [...byCode.values()].sort((a, b) => b.last_visited_at.localeCompare(a.last_visited_at));
}

/** What the model reads: places, countries and times — never precise coordinates. */
export function profileVisitsForModel(result: unknown): ProfileVisitsToolResult | null {
  if (!result || typeof result !== "object") return null;
  const payload = result as ProfileVisitsToolResult;
  const visits = Array.isArray(payload.visits)
    ? payload.visits
      .map((row) => asVisitToolRow(row))
      .filter((row): row is ProfileVisitToolRow => row !== null)
      .map(({ place_name, country_code, country_name, visited_at }) => ({
        place_name, country_code, country_name, visited_at,
      }))
    : [];
  return {
    total: typeof payload.total === "number" && Number.isFinite(payload.total)
      ? Math.max(0, Math.floor(payload.total))
      : visits.length,
    visits,
    countries: groupVisitsForPanfilo(visits),
  };
}

const DEFINITIONS: ToolDefinition[] = [
  {
    name: "get_user_profile",
    description: "The member's immigration profile and account: origin, destination, purpose, visa, stage, timeline, budget, education, work, languages, interests and bio. Call silently before asking for a personal fact — never tell the member you are loading their account profile.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const [journey, account] = await Promise.all([loadJourneyProfile(deps), loadAccountProfile(deps)]);
      return {
        has_journey_profile: journey !== null,
        ...(journey ?? {}),
        full_name: text(journey?.full_name) ?? text(account?.full_name),
        account_country: text(account?.country),
        account_city: text(account?.current_city),
        profession: text(account?.profession),
        spoken_languages: Array.isArray(account?.spoken_languages) ? account!.spoken_languages.map(String).slice(0, 12) : [],
        interests: Array.isArray(account?.interests) ? account!.interests.map(String).slice(0, 20) : [],
        bio: text(account?.bio, 280),
        account_origin_country: text(account?.origin_country),
        account_destination_country: text(account?.destination_country),
        destination_code: countryCodeFromText(journey?.destination_country),
        origin_code: countryCodeFromText(journey?.origin_country) ?? countryCodeFromText(journey?.nationality),
      };
    },
  },
  {
    name: "get_profile_visits",
    description: "The member's Visitas check-ins: each place and country with when they visited. Read before advising destinations, routes or where they have already been; use times for orientation.",
    input: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: PROFILE_VISITS_MAX, description: "Newest visits first (default 20)." },
      },
    },
    kind: "read",
    consequential: false,
    forModel: profileVisitsForModel,
    async run(args, deps) {
      const limit = typeof args.limit === "number"
        ? Math.max(1, Math.min(PROFILE_VISITS_MAX, Math.trunc(args.limit)))
        : 20;
      // Own Visitas only — never take a user id from the model.
      const result = await deps.rpc("profile_visits_list", {
        p_user_id: deps.userId,
        p_limit: limit,
      });
      requireOk(result, "Visitas");
      const visits = rows(result)
        .map((row) => asVisitToolRow(row))
        .filter((row): row is ProfileVisitToolRow => row !== null);
      return {
        total: visits.length,
        visits,
        countries: groupVisitsForPanfilo(visits),
      } satisfies ProfileVisitsToolResult;
    },
  },
  {
    name: "get_relocation_plan",
    description: "The member's relocation plan: destination, purpose, visa type, the current stage among the 11 stages of the process, and the plan Panfilo wrote with them in the discovery chat (when it exists).",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const [journey, outputs] = await Promise.all([
        loadJourneyProfile(deps),
        deps.select(`journey_ai_outputs?select=discovery_plan,discovery_completed_at&user_id=eq.${encodeURIComponent(deps.userId)}&limit=1`),
      ]);
      const output = rows(outputs)[0] ?? null;
      const index = stageIndex(journey?.current_stage);
      return {
        has_plan: journey !== null && (journey.destination_country !== null || journey.current_stage !== null),
        destination_country: text(journey?.destination_country),
        destination_code: countryCodeFromText(journey?.destination_country),
        origin_country: text(journey?.origin_country),
        purpose: text(journey?.purpose),
        goal_type: text(journey?.goal_type),
        visa_type: text(journey?.visa_type),
        timeline: text(journey?.timeline),
        travel_date: text(journey?.travel_date, 10),
        current_stage: text(journey?.current_stage, 40),
        stage_number: index === null ? null : index + 1,
        stages_total: STAGES.length,
        stages: STAGES,
        discovery_plan: typeof output?.discovery_plan === "string" ? output.discovery_plan.slice(0, 1500) : null,
        discovery_completed_at: text(output?.discovery_completed_at, 40),
      };
    },
  },
  {
    name: "get_dashboard_summary",
    description: "The Intelligent Immigration Dashboard in one read: task progress, open tasks, document centre, planned vs spent budget, milestones, notifications, the latest assessment and recent activity.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const result = await deps.rpc("relocation_dashboard_v1", {});
      requireOk(result, "The dashboard");
      return result.data;
    },
  },
  {
    name: "get_pending_tasks",
    description: "The member's open action-plan tasks (not done), soonest due first. Optionally only one stage or category.",
    input: {
      type: "object",
      properties: {
        stage: { type: "string", enum: STAGES, description: "One of the 11 process stages." },
        category: { type: "string", enum: TASK_CATEGORIES },
        limit: { type: "integer", minimum: 1, maximum: PENDING_TASKS_MAX },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const limit = typeof args.limit === "number" ? args.limit : 20;
      const filters = [
        `user_id=eq.${encodeURIComponent(deps.userId)}`,
        "status=neq.done",
        ...(args.stage ? [`stage=eq.${encodeURIComponent(String(args.stage))}`] : []),
        ...(args.category ? [`category=eq.${encodeURIComponent(String(args.category))}`] : []),
      ].join("&");
      const result = await deps.select(`journey_tasks?select=id,title,description,status,priority,stage,category,due_date,source,created_at&${filters}&order=due_date.asc.nullslast,sort_order.asc,created_at.asc&limit=${limit}`);
      requireOk(result, "The action plan");
      const tasks = rows(result);
      return { count: tasks.length, tasks };
    },
  },
  {
    name: "create_or_update_task",
    description: "Creates a task in the member's action plan, or updates one by id (status, priority, stage, category, due date, description). Needs the member's confirmation.",
    input: {
      type: "object",
      properties: {
        id: { type: "string", pattern: ID_PATTERN, description: "Only when updating an existing task: an id get_pending_tasks or get_dashboard_summary returned, exactly as it came." },
        title: { type: "string", minLength: 1, maxLength: 200 },
        description: { type: "string", maxLength: 2000 },
        status: { type: "string", enum: TASK_STATUSES },
        priority: { type: "string", enum: TASK_PRIORITIES },
        stage: { type: "string", enum: STAGES },
        category: { type: "string", enum: TASK_CATEGORIES },
        due_date: { type: "string", pattern: DATE, description: "YYYY-MM-DD" },
      },
    },
    kind: "write",
    consequential: true,
    target: rowTarget("title"),
    prepare: rowCard({
      table: "journey_tasks",
      what: "The action plan",
      name: "title",
      max: 200,
      needs: { keys: ["title"], message: "A new task needs a title." },
      dates: ["due_date"],
      create: ["Criar a tarefa", "Create the task"],
      update: ["Atualizar a tarefa", "Update the task"],
      done: ["Concluir a tarefa", "Complete the task"],
      gone: ["Essa tarefa já não está no teu plano de ação.", "That task is no longer in your action plan."],
    }),
    async run(args, deps) {
      if (!args.id && !args.title) throw new ToolError("invalid", "A new task needs a title.");
      const result = await deps.rpc("journey_task_upsert", { p_task: args, p_actor: "panfilo" });
      if (!result.ok) {
        if (result.status === 404 || result.data?.code === "P0002") throw new ToolError("not_found", "Task not found.");
        if (result.data?.code === "22023") throw new ToolError("invalid", String(result.data?.message ?? "Invalid task."));
        throw new ToolError("unavailable", "The action plan is unavailable right now.");
      }
      return result.data;
    },
  },
  {
    name: "create_or_update_milestone",
    description: "Creates a milestone in the member's timeline, or updates one by id (title, stage, target date, reached). Needs the member's confirmation.",
    input: {
      type: "object",
      properties: {
        id: { type: "string", pattern: ID_PATTERN, description: "Only when updating an existing milestone." },
        title: { type: "string", minLength: 1, maxLength: 160 },
        description: { type: "string", maxLength: 1000 },
        stage: { type: "string", enum: STAGES },
        target_date: { type: "string", pattern: DATE, description: "YYYY-MM-DD" },
        reached: { type: "boolean" },
      },
    },
    kind: "write",
    consequential: true,
    target: rowTarget("title"),
    prepare: rowCard({
      table: "journey_milestones",
      what: "The timeline",
      name: "title",
      max: 160,
      needs: { keys: ["title"], message: "A new milestone needs a title." },
      dates: ["target_date"],
      create: ["Criar o marco", "Create the milestone"],
      update: ["Atualizar o marco", "Update the milestone"],
      gone: ["Esse marco já não está na tua linha do tempo.", "That milestone is no longer in your timeline."],
    }),
    async run(args, deps) {
      if (!args.id && !args.title) throw new ToolError("invalid", "A new milestone needs a title.");
      const result = await deps.rpc("journey_milestone_upsert", { p_milestone: args, p_actor: "panfilo" });
      if (!result.ok) {
        if (result.status === 404 || result.data?.code === "P0002") throw new ToolError("not_found", "Milestone not found.");
        if (result.data?.code === "22023") throw new ToolError("invalid", String(result.data?.message ?? "Invalid milestone."));
        throw new ToolError("unavailable", "The timeline is unavailable right now.");
      }
      return result.data;
    },
  },
  {
    name: "create_or_update_budget_item",
    description: "Adds a planned item to the member's relocation budget, or updates one by id (label, category, planned amount, currency, stage). A new item needs its label, planned amount and currency. Needs the member's confirmation.",
    input: {
      type: "object",
      properties: {
        id: { type: "string", pattern: ID_PATTERN, description: "Only when updating an existing item." },
        label: { type: "string", minLength: 1, maxLength: 160 },
        category: { type: "string", enum: ["visa_fees", "documents", "translation", "travel", "housing", "insurance", "education", "living", "legal", "other"] },
        planned_amount: { type: "number", minimum: 0, maximum: 100000000 },
        currency: { type: "string", pattern: "[A-Za-z]{3}" },
        stage: { type: "string", enum: STAGES },
        notes: { type: "string", maxLength: 1000 },
      },
    },
    kind: "write",
    consequential: true,
    target: rowTarget("label"),
    prepare: rowCard({
      table: "journey_budget_items",
      what: "The budget",
      name: "label",
      max: 160,
      // Without the label and the amount the card could never be confirmed; without the currency it would
      // be written in EUR, journey_budget_item_upsert's default, which no card would have said.
      needs: { keys: ["label", "planned_amount", "currency"], message: "A new budget item needs a label, an amount and its currency (an ISO code such as EUR)." },
      dates: [],
      create: ["Adicionar ao orçamento", "Add to the budget"],
      update: ["Atualizar o item de orçamento", "Update the budget item"],
      gone: ["Esse item já não está no teu orçamento.", "That item is no longer in your budget."],
    }),
    async run(args, deps) {
      if (!args.id && (!args.label || typeof args.planned_amount !== "number")) throw new ToolError("invalid", "A new budget item needs a label and an amount.");
      const item = { ...args, ...(typeof args.currency === "string" ? { currency: args.currency.toUpperCase() } : {}) };
      const result = await deps.rpc("journey_budget_item_upsert", { p_item: item, p_actor: "panfilo" });
      if (!result.ok) {
        if (result.status === 404 || result.data?.code === "P0002") throw new ToolError("not_found", "Budget item not found.");
        if (result.data?.code === "22023") throw new ToolError("invalid", String(result.data?.message ?? "Invalid budget item."));
        throw new ToolError("unavailable", "The budget is unavailable right now.");
      }
      return result.data;
    },
  },
  {
    name: "get_document_checklist",
    description: "The member's document checklist: every document the journey asks for, whether its file was uploaded, its status (pending, uploaded, approved, needs_correction, rejected, validated), whether the signed AI review approved the current file (ai_verified), and for a document to fix what the review said (review).",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const result = await deps.select(`journey_documents?select=id,title,description,level,status,is_completed,storage_key,image_url,ai_verified,ai_feedback,ai_suggestions&user_id=eq.${encodeURIComponent(deps.userId)}&order=level.asc,created_at.asc&limit=100`);
      requireOk(result, "The document centre");
      const documents = rows(result).map((row) => {
        const status = text(row.status, 40) ?? "pending";
        const toFix = status === "needs_correction" || status === "rejected";
        return {
          id: row.id,
          title: text(row.title, 160),
          description: text(row.description, 300),
          level: number(row.level),
          status,
          uploaded: typeof row.storage_key === "string" && row.storage_key !== "" || typeof row.image_url === "string" && row.image_url !== "",
          completed: row.is_completed === true,
          ai_verified: row.ai_verified === true,
          // What the review said is wrong, for the member to fix: text the review model wrote about the member's file.
          ...(toFix ? {
            review: {
              feedback: cleanItemText(row.ai_feedback, 400) || null,
              suggestions: Array.isArray(row.ai_suggestions) ? row.ai_suggestions.slice(0, 3).map((item) => cleanItemText(item, 200)).filter(Boolean) : [],
            },
          } : {}),
        };
      });
      return {
        total: documents.length,
        uploaded: documents.filter((d) => d.uploaded).length,
        approved: documents.filter((d) => d.status === "approved" || d.completed).length,
        validated: documents.filter((d) => d.status === "validated").length,
        needs_correction: documents.filter((d) => d.status === "needs_correction" || d.status === "rejected").length,
        documents,
      };
    },
  },
  {
    name: "validate_document",
    description: "Validates one of the member's documents that the signed AI review approved (status approved, ai_verified true): after the member confirms the card it shows as Validado in the document centre. document_id is the id get_document_checklist returned. Refused for any document the review did not approve.",
    input: { type: "object", properties: { document_id: { type: "string", pattern: ID_PATTERN } }, required: ["document_id"] },
    kind: "write",
    consequential: true,
    target: (args) => String(args.document_id ?? "").toLowerCase(),
    // The card names the document, and only one the review approved gets a card: the database refuses
    // the rest anyway (journey_document_validate), this only spares the member a card that cannot work.
    async prepare(args, deps) {
      const pt = deps.language === "pt";
      const result = await deps.select(`journey_documents?select=title,status,ai_verified&id=eq.${encodeURIComponent(String(args.document_id))}&user_id=eq.${encodeURIComponent(deps.userId)}&limit=1`);
      requireOk(result, "The document centre");
      const document = rows(result)[0];
      // Read by the member too, when the document changed between the card and Confirm.
      if (!document) throw new ToolError("not_found", pt ? "Esse documento já não está na tua lista de documentos." : "That document is no longer in your document list.");
      if (document.status === "validated") throw new ToolError("invalid", pt ? "Esse documento já está validado." : "That document is already validated.");
      if (document.status !== "approved" || document.ai_verified !== true) {
        throw new ToolError("invalid", pt ? "Só um documento aprovado pela análise da IA pode ser validado." : "Only a document the AI review approved can be validated.");
      }
      const title = cleanItemText(document.title, 200);
      return { summary: pt ? `Validar o documento "${title}"` : `Validate the document "${title}"` };
    },
    async run(args, deps) {
      const result = await deps.rpc("journey_document_validate", { p_document_id: String(args.document_id).toLowerCase(), p_actor: "panfilo" });
      if (!result.ok) {
        if (result.status === 404 || result.data?.code === "P0002") throw new ToolError("not_found", "Document not found.");
        if (result.data?.code === "22023") throw new ToolError("invalid", String(result.data?.message ?? "This document cannot be validated."));
        throw new ToolError("unavailable", "The document centre is unavailable right now.");
      }
      return result.data;
    },
  },
  {
    name: "get_budget_summary",
    description: "The member's relocation budget: the initial budget, the planned items by category and currency, the real expenses recorded, and the totals.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const uid = encodeURIComponent(deps.userId);
      const [journey, items, expenses] = await Promise.all([
        loadJourneyProfile(deps),
        deps.select(`journey_budget_items?select=id,label,category,planned_amount,currency,stage&user_id=eq.${uid}&order=created_at.asc&limit=200`),
        deps.select(`journey_expenses?select=id,description,category,amount,currency,date&user_id=eq.${uid}&order=date.desc&limit=200`),
      ]);
      requireOk(items, "The budget");
      requireOk(expenses, "The expenses");
      const totals = (list: Array<Record<string, unknown>>, field: string) => {
        const byCurrency = new Map<string, number>();
        for (const row of list) {
          const currency = text(row.currency, 3) ?? "EUR";
          byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + (number(row[field]) ?? 0));
        }
        return [...byCurrency].map(([currency, total]) => ({ currency, total: Math.round(total * 100) / 100 }));
      };
      return {
        initial_budget: number(journey?.initial_budget),
        budget_currency: text(journey?.budget_currency, 3),
        planned_items: rows(items).slice(0, 100),
        planned_totals: totals(rows(items), "planned_amount"),
        expenses: rows(expenses).slice(0, 50),
        spent_totals: totals(rows(expenses), "amount"),
      };
    },
  },
  {
    name: "search_immigration_sources",
    description: "Official sources (government portals and authorities) for a country and topic, from the platform's verified registry. Cite only these; never invent a law, a fee or a deadline not read there.",
    input: {
      type: "object",
      properties: {
        country: { type: "string", minLength: 2, maxLength: 60, description: "Country name or ISO code." },
        topic: { type: "string", enum: SOURCE_TOPICS },
      },
      required: ["country"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const code = countryCode(args.country, "country");
      const topic = typeof args.topic === "string" ? `&topic=eq.${encodeURIComponent(args.topic)}` : "";
      const result = await deps.select(`official_sources?select=id,country_code,topic,authority,title,source_url,language,verified_at&is_active=eq.true&country_code=in.(XX,${code})${topic}&order=country_code.desc,topic.asc&limit=40`);
      requireOk(result, "The sources registry");
      const sources = rows(result).map((row) => ({ ...row, verified: typeof row.verified_at === "string" }));
      return { country_code: code, count: sources.length, sources };
    },
  },
  {
    name: "compare_destinations",
    description: "Compares up to three destination countries with what the platform really has for each: official sources, open jobs on HIMMIH Talent, published accommodation, and the member's own assessment of that destination when one exists.",
    input: {
      type: "object",
      properties: {
        countries: { type: "array", items: { type: "string", minLength: 2, maxLength: 60 }, maxItems: 3, description: "Country names or ISO codes." },
      },
      required: ["countries"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const codes = [...new Set((args.countries as string[]).map((value) => countryCode(value, "countries")))];
      if (codes.length === 0) throw new ToolError("invalid", "Name at least one country.");
      const accommodations = await deps.list("accommodations");
      const uid = encodeURIComponent(deps.userId);
      const destinations = await Promise.all(codes.map(async (code) => {
        const [sources, jobs, assessment] = await Promise.all([
          deps.select(`official_sources?select=id,topic,authority,title,source_url&is_active=eq.true&country_code=eq.${code}&order=topic.asc&limit=10`),
          deps.openJobs(code),
          deps.select(`immigration_assessments?select=id,created_at,summary&destination_code=eq.${code}&user_id=eq.${uid}&order=created_at.desc&limit=1`),
        ]);
        const stays = (accommodations ?? []).filter((row) => countryCodeFromText(row.location_country) === code);
        return {
          country_code: code,
          official_sources: rows(sources),
          open_jobs: jobs === null ? null : jobs.length,
          jobs_with_visa_sponsorship: jobs === null ? null : jobs.filter((job) => job.visa_sponsorship === true).length,
          accommodation_listings: accommodations === null ? null : stays.length,
          my_assessment: rows(assessment)[0] ?? null,
        };
      }));
      return { destinations };
    },
  },
  {
    name: "search_jobs",
    description: "Open jobs on HIMMIH Talent (the platform's only job source), ranked for the member's immigration situation: destination, visa sponsorship, openness to foreign candidates and their nationality, experience, languages and field. Reasons and blockers are codes.",
    input: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 80, description: "Words of the job title or skills." },
        country: { type: "string", minLength: 2, maxLength: 60, description: "Country name or ISO code; the member's destination when omitted." },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
    kind: "read",
    consequential: false,
    feature: "job_matching",
    async run(args, deps) {
      const [journey, account] = await Promise.all([loadJourneyProfile(deps), loadAccountProfile(deps)]);
      const profile = matchProfileOf(journey, account, typeof args.query === "string" ? args.query : null);
      const country = typeof args.country === "string" ? countryCode(args.country, "country") : profile.destinationCode;
      const jobs = await deps.openJobs(country);
      if (jobs === null) throw new ToolError("unavailable", "Jobs are unavailable right now.");
      const matches = rankJobs(jobs.map(toMatchableJob).filter((job): job is MatchableJob => job !== null), profile, typeof args.limit === "number" ? args.limit : 10);
      return {
        source: "himmih_talent",
        country_code: country,
        total_open: jobs.length,
        matches: matches.map(({ job, score, reasons, blockers }) => ({
          id: job.id,
          title: job.title,
          organization: job.organization?.name ?? null,
          organization_verified: job.organization?.verified === true,
          city: job.city,
          country_code: job.country_code,
          workplace: job.workplace,
          employment_type: job.employment_type,
          visa_sponsorship: job.visa_sponsorship,
          relocation_support: job.relocation_support,
          accepts_foreign_candidates: job.accepts_foreign_candidates,
          salary: job.salary_min !== null || job.salary_max !== null ? { min: job.salary_min, max: job.salary_max, currency: job.salary_currency } : null,
          published_at: job.published_at,
          closes_at: job.closes_at,
          score,
          reasons,
          blockers,
          link: `/jobs/${job.id}`,
        })),
      };
    },
  },
  {
    name: "search_travel_options",
    description: "Flights, lodging, insurance or ground transport through the platform's contracted travel providers. Answers 'pending' with no options while no provider is configured — never an invented itinerary or price.",
    input: {
      type: "object",
      properties: {
        kind: { type: "string", enum: TRAVEL_KINDS },
        origin: { type: "string", maxLength: 80 },
        destination: { type: "string", minLength: 2, maxLength: 80 },
        depart_on: { type: "string", pattern: DATE },
        return_on: { type: "string", pattern: DATE },
        travellers: { type: "integer", minimum: 1, maximum: 9 },
      },
      required: ["kind", "destination"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const kind = args.kind as TravelKind;
      const providers = deps.travelProviders().filter((provider) => provider.kinds.includes(kind));
      if (providers.length === 0) {
        return { pending: true, providers: [], options: [], message: TRAVEL_PENDING_MESSAGE };
      }
      const settled = await Promise.all(providers.map(async (provider) => {
        try {
          return { options: await provider.search({
            kind,
            origin: typeof args.origin === "string" ? args.origin : null,
            destination: String(args.destination),
            departOn: typeof args.depart_on === "string" ? args.depart_on : null,
            returnOn: typeof args.return_on === "string" ? args.return_on : null,
            travellers: typeof args.travellers === "number" ? args.travellers : null,
          }), reason: null as string | null };
        } catch (error) {
          return { options: [], reason: error instanceof SourceUnavailable ? error.reason : "refused" };
        }
      }));
      const reason = settled.find((item) => item.reason)?.reason ?? null;
      return {
        pending: false,
        providers: providers.map((provider) => provider.name),
        options: settled.flatMap((item) => item.options).slice(0, 20),
        ...(reason === "needs_airport_code" ? { needs_airport_code: true } : {}),
        ...(reason && reason !== "needs_airport_code" ? { source_unavailable: true } : {}),
        ...(reason ? { reply: reason === "needs_airport_code"
          ? "Airport codes and a departure date are required. Do not invent a flight."
          : "The source did not return a quote. Do not invent a flight, a hotel or a price." } : {}),
      };
    },
  },
  {
    name: "search_accommodation",
    description: "Accommodation published on HIMMIH TRIP (real listings by members and organizations): rooms, studios, apartments and houses, by country, city and maximum monthly price.",
    input: {
      type: "object",
      properties: {
        country: { type: "string", minLength: 2, maxLength: 60, description: "Country name or ISO code; the member's destination when omitted." },
        city: { type: "string", maxLength: 80 },
        max_price: { type: "number", minimum: 0, maximum: 1000000 },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const country = typeof args.country === "string" ? countryCode(args.country, "country") : countryCodeFromText((await loadJourneyProfile(deps))?.destination_country);
      const listings = await deps.list("accommodations");
      if (listings === null) throw new ToolError("unavailable", "Accommodation is unavailable right now.");
      const cityWords = typeof args.city === "string" ? foldWords(args.city) : [];
      const maxPrice = typeof args.max_price === "number" ? args.max_price : null;
      const matches = listings
        .filter((row) => typeof row.id === "string" && UUID.test(row.id))
        .filter((row) => !country || countryCodeFromText(row.location_country) === country)
        .filter((row) => cityWords.length === 0 || cityWords.every((word) => foldWords(row.location_city).includes(word)))
        .filter((row) => maxPrice === null || (number(row.price) ?? Infinity) <= maxPrice)
        .slice(0, typeof args.limit === "number" ? args.limit : 10)
        .map((row) => ({
          id: row.id,
          title: text(row.title, 120),
          city: text(row.location_city, 80),
          country: text(row.location_country, 80),
          price: number(row.price),
          currency: text(row.currency, 5),
          property_type: text(row.property_type, 30),
          link: `/accommodations/${row.id}`,
        }));
      return { source: "himmih_accommodations", country_code: country, total_published: listings.length, matches };
    },
  },
  {
    name: "search_groups",
    description: "HIMMIH TRIP community groups for the member's nationality and destination, the exact group first ('Angolanos em Portugal' for an Angolan going to Portugal), then the destination's groups and the nationality's worldwide group. Reasons are codes; each match carries the group's link to suggest joining. Only groups that exist on the platform.",
    input: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 80, description: "Words of a group's name, when the member asks for one by name." },
        origin: { type: "string", minLength: 2, maxLength: 60, description: "Nationality or origin country (name or ISO code); the member's when omitted." },
        destination: { type: "string", minLength: 2, maxLength: 60, description: "Country name or ISO code; the member's destination when omitted." },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const [journey, account] = await Promise.all([loadJourneyProfile(deps), loadAccountProfile(deps)]);
      const profile = matchProfileOf(journey, account, null);
      const originCode = typeof args.origin === "string" ? countryCode(args.origin, "origin") : profile.originCode;
      const destinationCode = typeof args.destination === "string" ? countryCode(args.destination, "destination") : profile.destinationCode;
      const groups = await deps.list("groups");
      if (groups === null) throw new ToolError("unavailable", "Groups are unavailable right now.");
      // The member's own memberships, read as the member: a group they are in is said so, not suggested as new.
      const memberships = await deps.select(`group_members?select=group_id&user_id=eq.${encodeURIComponent(deps.userId)}&limit=500`);
      const mine = new Set(rows(memberships).map((row) => String(row.group_id)));
      const matches = rankGroups(
        groups.map(toMatchableGroup).filter((group): group is MatchableGroup => group !== null),
        { originCode, destinationCode, queryWords: typeof args.query === "string" ? foldWords(args.query) : undefined },
        typeof args.limit === "number" ? args.limit : 10,
      );
      return {
        source: "himmih_groups",
        origin_code: originCode,
        destination_code: destinationCode,
        total_groups: groups.length,
        exact_group_exists: matches.some((match) => match.exact),
        matches: matches.map(({ group, origin, host, score, reasons, exact }) => ({
          id: group.id,
          name: group.name,
          origin_country_code: origin,
          host_country_code: host,
          members: group.members,
          member: mine.has(group.id),
          exact,
          score,
          reasons,
          link: `/chat-group/${group.id}`,
        })),
      };
    },
  },
  {
    name: "search_specialists",
    description: "HIMMIH TRIP specialists (immigration lawyers, visa specialists, translators, consultants, agencies, language schools, banking) for what the member asks, the exact one first: 'advogado de emigração' finds a lawyer listed for visas before a lawyer listed for anything else. Then the member's destination (and city) and the platform's verification. Reasons are codes; each match carries the specialist's page link. Only specialists listed on the platform; never promise an outcome.",
    input: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 120, description: "The help asked for, in the member's words ('advogado de emigração', 'tradutora juramentada')." },
        kind: { type: "string", enum: HELP_KIND_IDS, description: "The kind of help, when known." },
        country: { type: "string", minLength: 2, maxLength: 60, description: "Country name or ISO code; the member's destination when omitted." },
        city: { type: "string", maxLength: 80 },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const destinationCode = typeof args.country === "string" ? countryCode(args.country, "country") : countryCodeFromText((await loadJourneyProfile(deps))?.destination_country);
      const kinds = [...new Set<HelpKind>([
        ...(typeof args.kind === "string" ? [args.kind as HelpKind] : []),
        ...kindsAsked(typeof args.query === "string" ? foldWords(args.query) : []),
      ])];
      const [businesses, services] = await Promise.all([deps.list("businesses"), deps.list("services")]);
      if (businesses === null) throw new ToolError("unavailable", "Specialists are unavailable right now.");
      const matches = rankSpecialists(
        businesses.map(toMatchableSpecialist).filter((row): row is MatchableSpecialist => row !== null),
        (services ?? []).map(toSpecialistService).filter((row): row is SpecialistService => row !== null),
        { destinationCode, cityWords: typeof args.city === "string" ? foldWords(args.city) : [], kinds },
        typeof args.limit === "number" ? args.limit : 10,
      );
      return {
        source: "himmih_specialists",
        destination_code: destinationCode,
        kinds_asked: kinds,
        total_specialists: businesses.length,
        exact_specialist_exists: matches.some((match) => match.exact),
        matches: matches.map(({ specialist, kinds: offered, services: listed, country, score, reasons, exact }) => ({
          id: specialist.id,
          name: specialist.name,
          categories: specialist.categories,
          kinds: offered,
          services: listed,
          address: specialist.address,
          country_code: country,
          verified: specialist.verified,
          exact,
          score,
          reasons,
          link: `/specialists/${specialist.id}`,
        })),
      };
    },
  },
  {
    name: "search_products",
    description: "Products on sale on HIMMIH BUY (the platform's own shop: organizations on HIMMIH Business sell them), ranked for the member: what they asked for by name, a category, products already in their destination country, digital ones that need no shipping, ones the seller ships, a price ceiling, verified sellers. Reasons are codes; each match carries the product's page link. Only what is on sale right now; never a price or stock the shop did not state.",
    input: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 80, description: "What the member wants, in their words ('adaptador de tomada', 'cartão SIM')." },
        category: { type: "string", pattern: "^[a-z_]{2,40}$", description: "A HIMMIH BUY category key, when known." },
        country: { type: "string", minLength: 2, maxLength: 60, description: "Country name or ISO code; the member's destination when omitted." },
        city: { type: "string", maxLength: 80 },
        digital: { type: "boolean", description: "True for digital products only, false for physical only." },
        max_price: { type: "number", minimum: 0, maximum: 1000000 },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const destinationCode = typeof args.country === "string" ? countryCode(args.country, "country") : countryCodeFromText((await loadJourneyProfile(deps))?.destination_country);
      const products = await deps.list("products");
      if (products === null) throw new ToolError("unavailable", "HIMMIH BUY is unavailable right now.");
      const matches = rankProducts(
        products.map(toMatchableProduct).filter((row): row is MatchableProduct => row !== null),
        {
          destinationCode,
          cityWords: typeof args.city === "string" ? foldWords(args.city) : [],
          queryWords: typeof args.query === "string" ? foldWords(args.query) : [],
          category: typeof args.category === "string" ? args.category : null,
          digital: typeof args.digital === "boolean" ? args.digital : null,
          maxPrice: typeof args.max_price === "number" ? args.max_price : null,
        },
        typeof args.limit === "number" ? args.limit : 10,
      );
      return {
        source: "himmih_buy",
        destination_code: destinationCode,
        total_on_sale: products.length,
        matches: matches.map(({ product, score, reasons }) => ({
          id: product.id,
          name: product.name,
          price: product.price,
          currency: product.currency,
          category: product.subcategory ?? product.category,
          brand: product.brand,
          condition: product.condition,
          digital: product.digital,
          location: { country_code: product.location_country, city: product.location_city },
          seller: product.organization ? { id: product.organization.id, name: product.organization.name, verified: product.organization.verified } : null,
          rating: product.rating,
          sales_count: product.sales_count,
          stock: product.stock,
          score,
          reasons,
          link: `/market/${product.id}`,
        })),
      };
    },
  },
  {
    name: "search_education",
    description: "Teaching institutions in HIMMIH TRIP's Education directory (nurseries, primary and secondary schools, technical and higher education, language schools, special and adult education), ranked for the member: the category asked, the words asked, their destination country (an institution elsewhere only when named), a city, free ones first among equals. Facts come from the directory: cost level, languages, application dates, admission requirements, official site. Reasons are codes. Never invent a fee, a deadline or an admission rule the directory does not state.",
    input: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 80, description: "Words of the institution's name or what it teaches ('universidade', 'curso de português')." },
        category: { type: "string", enum: EDUCATION_CATEGORIES },
        country: { type: "string", minLength: 2, maxLength: 60, description: "Country name or ISO code; the member's destination when omitted." },
        city: { type: "string", maxLength: 80 },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const destinationCode = typeof args.country === "string" ? countryCode(args.country, "country") : countryCodeFromText((await loadJourneyProfile(deps))?.destination_country);
      const index = await loadEducationIndex().catch(() => null);
      if (index === null) throw new ToolError("unavailable", "The education directory is unavailable right now.");
      const matches = rankInstitutions(
        index,
        {
          destinationCode,
          cityWords: typeof args.city === "string" ? foldWords(args.city) : [],
          queryWords: typeof args.query === "string" ? foldWords(args.query) : [],
          category: typeof args.category === "string" ? args.category as EducationCategory : null,
        },
        typeof args.limit === "number" ? args.limit : 10,
      );
      return {
        source: "himmih_education",
        destination_code: destinationCode,
        total_institutions: index.length,
        matches: matches.map(({ institution, countryCode: country, score, reasons }) => ({
          id: institution.id,
          name: institution.name,
          category: institution.category,
          country: institution.country,
          country_code: country,
          city: institution.city,
          cost_level: institution.priceLevel,
          cost_tier: institution.costTier,
          languages: institution.languages,
          application_dates: institution.applicationDates || null,
          requirements: institution.requirements.slice(0, 5),
          ranking: institution.ranking,
          official_site: institution.link?.href ?? null,
          score,
          reasons,
          link: "/education",
        })),
      };
    },
  },
  {
    name: "search_mentors",
    description: "HIMMIH TRIP video-call sessions (mentoring booked on the platform and held in its own video call) and the specialists who offer mentoring, ranked for the member's CASE — work, study, family (reunification), business (investment, own company), nomad (remote work), retirement (own income), tourism — read from their plan (goal, then visa, then purpose) unless case is given; then destination and city, verified first. Each session says fit: 'case' (about this case), 'immigration' (emigration in general) or null. Reasons are codes; each match carries the specialist's services page link and their video sessions with length and price. Book one with get_service_slots and book_service, mode 'video'. Says whether video sessions can be booked right now; never promises an outcome.",
    input: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 80, description: "Words of the mentor's name or the mentoring wanted ('carreira', 'entrevista')." },
        case: { type: "string", enum: [...CASE_KINDS], description: "The member's case, when it is not the one their plan says (or the plan says none)." },
        country: { type: "string", minLength: 2, maxLength: 60, description: "Country name or ISO code; the member's destination when omitted." },
        city: { type: "string", maxLength: 80 },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const askedCountry = typeof args.country === "string";
      // The plan gives the destination and the case. With the country asked, a plan that cannot be read
      // only leaves the case unknown; without it, the search has nothing to rank by and says so.
      const plan = await loadJourneyProfile(deps).catch((error: unknown) => {
        if (askedCountry) return null;
        throw error;
      });
      const destinationCode = askedCountry ? countryCode(args.country, "country") : countryCodeFromText(plan?.destination_country);
      const memberCase: MemberCase | null = isCaseKind(args.case) ? { kind: args.case, source: "asked" } : caseOfPlan(plan);
      const [businesses, services] = await Promise.all([deps.list("businesses"), deps.list("services")]);
      if (businesses === null) throw new ToolError("unavailable", "Specialists are unavailable right now.");
      const matches = rankMentors(
        businesses.map(toMatchableSpecialist).filter((row): row is MatchableSpecialist => row !== null),
        // A session whose title cleans to nothing could never be named or booked: it is not ranked either,
        // so no reason ("video_sessions", "fits_case") rests on a session the answer leaves out.
        (services ?? []).map(toMentoringService).filter((row): row is MentoringService => row !== null && cleanItemText(row.title, 120) !== ""),
        {
          destinationCode,
          cityWords: typeof args.city === "string" ? foldWords(args.city) : [],
          queryWords: typeof args.query === "string" ? foldWords(args.query) : [],
          caseKind: memberCase?.kind ?? null,
        },
        // Few, so the answer reaches the model whole: the best fits come first.
        typeof args.limit === "number" ? args.limit : 6,
      );
      return {
        source: "himmih_mentoring",
        video_bookings_open: deps.mentoringVideoOpen(),
        destination_code: destinationCode,
        case: memberCase?.kind ?? null,
        case_from: memberCase?.source ?? null,
        matches: matches.map(({ specialist, videoServices, country, reasons }) => ({
          id: specialist.id,
          name: specialist.name,
          verified: specialist.verified,
          address: specialist.address,
          country_code: country,
          // Cleaned as every title the model reads (the nameless ones never reached the ranking).
          video_sessions: videoServices.map((service) => ({ id: service.id, title: cleanItemText(service.title, 120), minutes: service.minutes, price: service.price, currency: service.currency, video: service.video_mode, fit: service.fit })),
          reasons,
          link: `/specialists/${specialist.id}?tab=services`,
        })),
      };
    },
  },
  {
    name: "get_booking_status",
    description: "The member's bookings: consultations with specialists on HIMMIH TRIP (status, date, specialist, service), their upcoming HIMMIH TRIP video sessions (mentoring: when each opens, and whether the member is the mentor or the client), and travel bookings when a provider is configured.",
    input: { type: "object", properties: { reference: { type: "string", maxLength: 80, description: "A travel booking reference, when asking about one." } } },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const result = await deps.select(`bookings?select=id,status,booking_date,booking_time,business:business_profiles(name,business_name),service:services(title)&user_id=eq.${encodeURIComponent(deps.userId)}&order=booking_date.desc&limit=10`);
      requireOk(result, "Bookings");
      const consultations = rows(result).map((row) => {
        const business = row.business && typeof row.business === "object" ? row.business as Record<string, unknown> : null;
        const service = row.service && typeof row.service === "object" ? row.service as Record<string, unknown> : null;
        return {
          id: row.id,
          status: text(row.status, 30),
          date: text(row.booking_date, 10),
          time: text(row.booking_time, 8),
          specialist: text(business?.business_name) ?? text(business?.name),
          service: text(service?.title),
          link: "/reservations",
        };
      });
      const providers = deps.travelProviders();
      let travel: unknown = { pending: true, bookings: [], message: TRAVEL_PENDING_MESSAGE };
      if (providers.length > 0 && typeof args.reference === "string") {
        const statuses = await Promise.all(providers.map((provider) => provider.bookingStatus(String(args.reference)).catch(() => null)));
        travel = { pending: false, bookings: statuses.filter((status) => status !== null) };
      } else if (providers.length > 0) {
        travel = { pending: false, bookings: [] };
      }
      const mentoring = await deps.mentoringUpcoming();
      return { consultations, mentoring, travel };
    },
    forModel(result) {
      return bookingStatusForModel(result);
    },
  },
  {
    name: "create_relocation_plan",
    description: "Creates or updates the member's relocation plan: destination, origin, purpose, visa type, timeline, travel date, budget and current stage. The first time, adds a few starter tasks to the action plan. Needs the member's confirmation.",
    input: {
      type: "object",
      properties: {
        destination_country: { type: "string", minLength: 2, maxLength: 80 },
        origin_country: { type: "string", minLength: 2, maxLength: 80 },
        purpose: { type: "string", maxLength: 200 },
        goal_type: { type: "string", maxLength: 80, description: "Estudo, Trabalho, Turismo, Reagrupamento Familiar, Investimento…" },
        visa_type: { type: "string", maxLength: 120 },
        timeline: { type: "string", maxLength: 80 },
        travel_date: { type: "string", pattern: DATE },
        current_stage: { type: "string", enum: STAGES },
        initial_budget: { type: "number", minimum: 0, maximum: 100000000 },
        budget_currency: { type: "string", pattern: "[A-Za-z]{3}" },
      },
    },
    kind: "write",
    consequential: true,
    // The member has one plan.
    target: () => "plan",
    // What each field becomes is on the card (src/components/ai/proposalFields.ts); a plan change that
    // could never be made gets none.
    async prepare(args, deps) {
      if (Object.keys(args).length === 0) throw new ToolError("invalid", "Nothing to change.");
      requireCalendarDays(args, ["travel_date"]);
      return { summary: deps.language === "pt" ? "Atualizar o plano de relocação" : "Update the relocation plan" };
    },
    async run(args, deps) {
      if (Object.keys(args).length === 0) throw new ToolError("invalid", "Nothing to change.");
      const plan = { ...args, ...(typeof args.budget_currency === "string" ? { budget_currency: args.budget_currency.toUpperCase() } : {}) };
      const result = await deps.rpc("journey_plan_upsert", { p_plan: plan, p_actor: "panfilo" });
      if (!result.ok) {
        if (result.data?.code === "22023") throw new ToolError("invalid", String(result.data?.message ?? "Invalid plan."));
        throw new ToolError("unavailable", "The plan is unavailable right now.");
      }
      return result.data;
    },
  },
  {
    name: "get_specialist_services",
    description: "The services one HIMMIH TRIP specialist offers and whether they take bookings now: for each, its id, title, minutes, price, how a booking is confirmed (auto: at once; manual: the specialist decides) and whether it can be held by HIMMIH TRIP video. Use it before booking; specialist_id is the id search_specialists returned.",
    input: { type: "object", properties: { specialist_id: { type: "string", pattern: ID_PATTERN } }, required: ["specialist_id"] },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const menu = await loadBookingMenu(deps, String(args.specialist_id).toLowerCase());
      const business = menuBusiness(menu);
      return {
        specialist: { id: text(business.id, 36), name: cleanItemText(business.name, 120) || null, time_zone: text(business.time_zone, 64) },
        bookable: menu.bookable === true,
        reason: text(menu.reason, 20),
        video_available: menu.video_available === true,
        services: menuServices(menu).slice(0, 30).map((service) => {
          const title = cleanItemText(service.title, 120);
          return {
            id: text(service.id, 36),
            title,
            description: cleanItemText(service.description, 160) || null,
            minutes: number(service.session_minutes),
            price: number(service.price),
            currency: text(service.currency, 5),
            confirmation: service.confirmation === "auto" ? "auto" : "manual",
            video_mode: text(service.video_mode, 10),
            // A title with nothing left to name it leaves book_service no card to draw: never offered as bookable.
            bookable: service.bookable === true && title !== "",
          };
        }),
        link: `/specialists/${String(business.id ?? args.specialist_id)}?tab=services`,
      };
    },
  },
  {
    name: "get_service_slots",
    description: "The real free times of one service, in the member's time zone, grouped by day: each time carries starts_at (pass it unchanged to book_service). service_id is a SERVICE's id, from get_specialist_services or from search_mentors' video_sessions — never the id in a /specialists/… link, which is the specialist's. By default the next 7 days; from_date (YYYY-MM-DD) and days (1-14) look at other days. Never invent a time: offer only what this returns. book_service checks the chosen time again by itself: never call this again only to re-check a time before booking, and never tell the member an earlier time was wrong unless book_service says it is no longer free.",
    input: {
      type: "object",
      properties: {
        service_id: { type: "string", pattern: ID_PATTERN },
        from_date: { type: "string", pattern: DATE, description: "YYYY-MM-DD in the member's time zone; today when omitted." },
        days: { type: "integer", minimum: 1, maximum: SLOTS_WINDOW_MAX_DAYS },
        limit: { type: "integer", minimum: 1, maximum: 20, description: "How many times to return, earliest first (8 when omitted)." },
      },
      required: ["service_id"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const serviceId = String(args.service_id).toLowerCase();
      const now = deps.now();
      const memberZone = knownZone(deps.timeZone);
      const windowZone = memberZone ?? "UTC";
      const fromDay = typeof args.from_date === "string" ? args.from_date : localDayOf(now, windowZone);
      const days = typeof args.days === "number" ? args.days : 7;
      const fromMs = Math.max(Date.parse(localMidnightIso(fromDay, windowZone)), now);
      const toMs = Date.parse(localMidnightIso(addLocalDays(fromDay, days), windowZone));
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) throw new ToolError("invalid", "from_date is not a valid date.");
      if (toMs <= now) throw new ToolError("invalid", bookingSay(deps.language, "past"));
      const answer = await deps.bookingSlots(serviceId, fromMs, toMs);
      if (!answer) throw new ToolError("unavailable", bookingSay(deps.language, "timesDown"));
      if (!answer.bookable) {
        // The database answers "unavailable" alike for an id that is no listed service and for a
        // specialist who takes no bookings. A model that passed the specialist's id (the one in their
        // /specialists/… link), or mangled the service's, told the member a bookable session had no free
        // times (2026-10-24): it is told which id to use instead.
        if (answer.reason === "unavailable") {
          const businesses = await deps.list("businesses").catch(() => null);
          if (businesses?.some((row) => typeof row.id === "string" && row.id.toLowerCase() === serviceId)) {
            throw new ToolError("invalid", "That id is a specialist's, not a service's: call get_specialist_services with it as specialist_id, then get_service_slots with the id of the service the member wants.");
          }
          // Read directly, not from the cached services list: that list is capped and minutes old, and
          // a service created since would be called a wrong id. One read, on this failure path only.
          const service = await deps.select(`services?select=id&id=eq.${encodeURIComponent(serviceId)}&limit=1`).catch(() => null);
          if (service?.ok && Array.isArray(service.data) && service.data.length === 0) {
            throw new ToolError("invalid", "No service the member can book has that id: it is not a service id, or the service was paused or removed. Call get_specialist_services for the specialist and use an id it returns now, exactly as it came; do not tell the member an earlier id was wrong.");
          }
        }
        return { service_id: serviceId, bookable: false, reason: answer.reason, message: bookingSay(deps.language, answer.reason === "no_schedule" ? "noSchedule" : "notBookable"), days: [] };
      }
      const shownZone = memberZone ?? knownZone(answer.time_zone) ?? "UTC";
      const limit = typeof args.limit === "number" ? args.limit : SLOTS_DEFAULT;
      const chosen = answer.slots.slice(0, limit);
      return {
        service_id: serviceId,
        bookable: true,
        time_zone_shown: shownZone,
        specialist_time_zone: answer.time_zone,
        session_minutes: answer.session_minutes,
        window: { from_date: fromDay, days },
        free_in_window: answer.slots.length,
        has_more: answer.slots.length > chosen.length,
        next_from_date: addLocalDays(fromDay, days),
        days: groupByLocalDay(chosen, shownZone, (iso) => iso).map(({ day, items }) => ({
          date: day,
          label: dayIn(Date.parse(`${day}T12:00:00Z`), "UTC", deps.language),
          times: items.map((iso) => ({ starts_at: new Date(Date.parse(iso)).toISOString(), time: clockIn(Date.parse(iso), shownZone, deps.language) })),
        })),
      };
    },
  },
  {
    name: "book_service",
    description: "Books a HIMMIH TRIP specialist's service at one of the free times get_service_slots returned. Needs the member's confirmation: a card shows the service, specialist, time, length, price and how it is confirmed, and tells them the booking appears in their bookings page (/reservations). specialist_id and service_id come from get_specialist_services; starts_at exactly as get_service_slots returned it; mode 'video' only for a HIMMIH TRIP video session the service offers.",
    input: {
      type: "object",
      properties: {
        specialist_id: { type: "string", pattern: ID_PATTERN },
        service_id: { type: "string", pattern: ID_PATTERN },
        starts_at: { type: "string", pattern: INSTANT_PATTERN },
        mode: { type: "string", enum: ["standard", "video"] },
        note: { type: "string", maxLength: 500, description: "What the member wants to deal with, in their words. Optional." },
      },
      required: ["specialist_id", "service_id", "starts_at"],
    },
    kind: "write",
    consequential: true,
    // One booking card per service: the member picks one time.
    target: (args) => String(args.service_id ?? "").toLowerCase(),
    async prepare(args, deps) {
      const language = deps.language;
      const specialistId = String(args.specialist_id).toLowerCase();
      const serviceId = String(args.service_id).toLowerCase();
      const menu = await loadBookingMenu(deps, specialistId);
      if (menu.bookable !== true) {
        throw new ToolError("invalid", bookingSay(language, menu.reason === "own_service" ? "ownService" : menu.reason === "no_schedule" ? "noSchedule" : "notBookable"));
      }
      const service = menuServices(menu).find((row) => String(row.id ?? "").toLowerCase() === serviceId);
      if (!service) throw new ToolError("not_found", bookingSay(language, "wrongSpecialist"));
      if (service.bookable !== true) throw new ToolError("invalid", bookingSay(language, "notFound"));

      const videoMode = text(service.video_mode, 10) ?? "off";
      const mode = args.mode === "video" || args.mode === "standard" ? args.mode : videoMode === "only" ? "video" : "standard";
      if ((videoMode === "off" && mode === "video") || (videoMode === "only" && mode === "standard") || (mode === "video" && menu.video_available !== true)) {
        throw new ToolError("invalid", bookingSay(language, "mode"));
      }

      const startsMs = Date.parse(String(args.starts_at));
      if (!Number.isFinite(startsMs)) throw new ToolError("invalid", bookingSay(language, "notOffered"));
      if (startsMs <= deps.now()) throw new ToolError("invalid", bookingSay(language, "past"));
      const offered = await deps.bookingSlots(serviceId, startsMs, startsMs + 60_000);
      if (!offered) throw new ToolError("unavailable", bookingSay(language, "timesDown"));
      if (!offered.slots.some((iso) => Date.parse(iso) === startsMs)) throw new ToolError("invalid", bookingSay(language, "notOffered"));

      const minutes = number(service.session_minutes) ?? offered.session_minutes ?? 0;
      if (minutes <= 0) throw new ToolError("unavailable", bookingSay(language, "generic"));
      const business = menuBusiness(menu);
      const businessZone = knownZone(business.time_zone) ?? knownZone(offered.time_zone) ?? "UTC";
      const startsAt = new Date(startsMs).toISOString();
      const endsAt = new Date(startsMs + minutes * 60_000).toISOString();
      const note = typeof args.note === "string" && args.note.trim() ? args.note.trim() : null;
      // The card names the service. A title made only of symbols the page never draws leaves nothing to
      // name, and a card the page cannot draw could never be confirmed: such a service is not offered.
      const serviceTitle = cleanItemText(service.title, 120);
      if (!serviceTitle) throw new ToolError("invalid", bookingSay(language, "notFound"));
      const preview: BookingPreview = {
        kind: "booking",
        serviceId,
        serviceTitle,
        businessName: cleanItemText(business.name, 120) || null,
        startsAt,
        endsAt,
        timeZone: businessZone,
        minutes,
        price: number(service.price),
        currency: text(service.currency, 5),
        confirmation: service.confirmation === "auto" ? "auto" : "manual",
        mode,
        note,
      };
      const where = bookingWhen(startsMs, startsMs + minutes * 60_000, knownZone(deps.timeZone) ?? businessZone, language);
      const quote = language === "fr" ? ["« ", " »"] : language === "es" ? ["«", "»"] : ["\"", "\""];
      const verb = language === "pt" ? "Marcar" : language === "fr" ? "Réserver" : language === "es" ? "Reservar" : language === "sw" ? "Weka nafasi:" : "Book";
      const withWord = language === "pt" || language === "es" ? "con" : language === "fr" ? "avec" : language === "sw" ? "na" : "with";
      const who = preview.businessName ? ` ${language === "pt" ? "com" : withWord} ${preview.businessName}` : "";
      return {
        summary: `${verb} ${quote[0]}${preview.serviceTitle}${quote[1]}${who}: ${where}`,
        args: { specialist_id: specialistId, service_id: serviceId, starts_at: startsAt, mode, ...(note ? { note } : {}) },
        preview,
      };
    },
    async run(args, deps) {
      const result = await deps.rpc("booking_create", {
        p_service_id: String(args.service_id).toLowerCase(),
        p_starts_at: args.starts_at,
        p_mode: args.mode === "video" ? "video" : "standard",
        p_note: typeof args.note === "string" ? args.note : null,
        p_customer_time_zone: knownZone(deps.timeZone),
      });
      if (!result.ok) throw bookingFailure(result, deps.language);
      return bookingMade(result.data, deps.language);
    },
  },
  {
    name: "find_case_specialists",
    description: "Modo PANFILO.ai: who may receive the member's request for quotes now, most qualified first, with reason codes. Only for a case no listed service covers, a document to analyse or a legal review. need, case_type, kind, country come from this conversation, never the profile; the request reuses them.",
    input: {
      type: "object",
      properties: {
        need: { type: "string", minLength: 1, maxLength: 120, description: "The help asked for, in the member's words." },
        case_type: { type: "string", enum: PANFILO_CASE_TYPES },
        kind: { type: "string", enum: HELP_KIND_IDS, description: "The kind of help; ask the member when it is not clear." },
        country: { type: "string", minLength: 2, maxLength: 60, description: "The case's country (name or ISO code), as said in this conversation." },
        city: { type: "string", maxLength: 80 },
        limit: { type: "integer", minimum: 1, maximum: CASE_MATCHES_DEFAULT },
      },
      required: ["need", "case_type", "kind", "country"],
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const country = countryCode(args.country, "country");
      const catalogue = await rankCaseCatalogue(deps, caseKinds(args.kind, args.need), country, cityWordsOf(args.city));
      if (catalogue === null) throw new ToolError("unavailable", panfiloSay(deps.language, "unavailable"));
      // The database decides who is eligible (switch, mode, capacity, blocks, bans): the catalogue only says who to ask about.
      const gate = await readCaseCandidates(deps, catalogue.ids, String(args.case_type));
      const ranked = rankCandidates({ candidates: gate.candidates, kindMatches: catalogue.kindMatches, country, language: deps.language });
      const shown = ranked.slice(0, typeof args.limit === "number" ? args.limit : CASE_MATCHES_DEFAULT);
      const listed = shown.flatMap((entry) => {
        const titles = (catalogue.services.get(entry.candidate.id) ?? []).map(modelName).filter((title): title is string => title !== null);
        return titles.length > 0 ? [{ id: entry.candidate.id, name: modelName(entry.candidate.name), services: titles }] : [];
      });
      return {
        open: gate.open,
        exact_count: ranked.filter((entry) => entry.exact).length,
        most_qualified: shown[0] ? { id: shown[0].candidate.id, name: modelName(shown[0].candidate.name), reasons: shown[0].reasons } : null,
        matches: shown.map((entry) => ({
          id: entry.candidate.id,
          owner_id: entry.candidate.ownerId,
          name: modelName(entry.candidate.name),
          verified: entry.candidate.verified,
          rating: entry.candidate.ratingAvg,
          reviews: entry.candidate.ratingCount,
          reasons: entry.reasons,
          link: `/specialists/${entry.candidate.id}`,
        })),
        // Some of them list services: a listed service that fits is booked (get_specialist_services, book_service), not asked for a quote.
        listed_services_hint: listed.length > 0 ? { services: listed, use: "get_specialist_services" } : null,
        open_with: "request_specialist_quotes",
      };
    },
  },
  {
    name: "request_specialist_quotes",
    description: "Modo PANFILO.ai: asks 1–3 specialists find_case_specialists returned for a quote, without naming the member. Needs the member's confirmation: a card shows the text and who receives it. The brief holds only what the member said about the case: no name, contact, document number, address or budget.",
    input: {
      type: "object",
      properties: {
        specialist_ids: { type: "array", items: { type: "string", pattern: ID_PATTERN }, maxItems: QUOTE_RECIPIENTS_MAX, description: "Ids find_case_specialists returned, exactly as they came." },
        title: { type: "string", minLength: 3, maxLength: 80 },
        brief: { type: "string", minLength: 20, maxLength: 1200, description: "The case as the member described it, for the specialists to read." },
        case_type: { type: "string", enum: PANFILO_CASE_TYPES },
        kind: { type: "string", enum: HELP_KIND_IDS, description: "The kind given to find_case_specialists, exactly." },
        country: { type: "string", minLength: 2, maxLength: 60, description: "The case's country (name or ISO code), from this conversation." },
        need: { type: "string", minLength: 1, maxLength: 120, description: "The need exactly as given to find_case_specialists: the card ranks the specialists the same way." },
        city: { type: "string", maxLength: 80, description: "The city given to find_case_specialists, if one was." },
        mode_wanted: { type: "string", enum: PANFILO_MODES_WANTED },
        window: { type: "string", enum: PANFILO_TIME_WINDOWS },
        sensitive: { type: "boolean", description: "True only when the member chose to share health, criminal-record or persecution facts." },
      },
      required: ["specialist_ids", "title", "brief", "case_type", "kind", "country", "need"],
    },
    kind: "write",
    consequential: true,
    // One request card per conversation: a new choice of specialists, or a new text, takes the card's place.
    target: () => "quote_request",
    async prepare(args, deps) {
      const facts = await readQuoteRequest(args, deps);
      const title = String(args.title).trim();
      const brief = String(args.brief).trim();
      const mode = typeof args.mode_wanted === "string" ? args.mode_wanted : "any";
      const timeWindow = typeof args.window === "string" ? args.window : "flexible";
      const sensitive = args.sensitive === true;
      const preview: QuoteRequestPreview = {
        kind: "quote_request",
        recipients: facts.recipients.map(cardCandidate),
        alternatives: facts.alternatives.map(cardCandidate),
        mostQualifiedId: facts.mostQualifiedId,
        title,
        brief,
        caseType: String(args.case_type),
        helpKind: String(args.kind),
        country: facts.country,
        language: requestLanguage(deps),
        mode,
        window: timeWindow,
        sensitive,
        answerHours: QUOTE_ANSWER_HOURS,
      };
      const names = preview.recipients.map((recipient) => recipient.name ?? panfiloSay(deps.language, "specialist")).join(", ");
      return {
        summary: panfiloSay(deps.language, preview.recipients.length === 1 ? "cardRequestOne" : "cardRequest", { n: String(preview.recipients.length), names }),
        // The need and the city ride along, signed, so the card's 1-or-3 choice is ranked as this card was.
        args: {
          specialist_ids: facts.recipients.map((entry) => entry.candidate.id), title, brief, case_type: preview.caseType, kind: preview.helpKind, country: facts.country,
          need: String(args.need), ...(typeof args.city === "string" ? { city: args.city } : {}), mode_wanted: mode, window: timeWindow, sensitive,
        },
        preview,
      };
    },
    // Sent already: the member's open request to exactly these specialists, with every term this card
    // signs, is the one this confirm made (the database admits no second). Another card with the same
    // text but another mode, window or case is not it: it is refused as it always was.
    async replayed(args, deps) {
      const asked = new Set(strings(args.specialist_ids, QUOTE_RECIPIENTS_MAX).map((id) => id.toLowerCase()));
      const sent = (await readQuoteRequests(deps, null, QUOTE_REQUESTS_DEFAULT)).requests.find((request) =>
        request.status === "open"
        && request.title === String(args.title).trim()
        && request.brief === String(args.brief).trim()
        && request.caseType === String(args.case_type)
        && request.helpKind === String(args.kind)
        && request.countryCode === String(args.country)
        && request.modeWanted === (typeof args.mode_wanted === "string" ? args.mode_wanted : "any")
        && request.timeWindow === (typeof args.window === "string" ? args.window : "flexible")
        && request.sensitive === (args.sensitive === true)
        && request.recipients.length === asked.size
        && request.recipients.every((recipient) => asked.has(recipient.businessId.toLowerCase())));
      return sent ? quoteRequestSent(sent) : null;
    },
    async run(args, deps) {
      const facts = await readQuoteRequest(args, deps);
      const specialistIds = facts.recipients.map((entry) => entry.candidate.id);
      const text = { title: String(args.title).trim(), brief: String(args.brief).trim() };
      // Each specialist reads it in their account's language (worker/ai/panfiloTranslate.ts): written now, stored
      // the moment the request exists, so no specialist opens it before its translation is there.
      const texts = await quoteRequestTexts(deps, specialistIds, String(args.case_type), text);
      // The same arguments always make the same request: a token replayed within its ten minutes creates nothing twice.
      const clientKey = await sha256Hex(canonicalJson(args));
      const result = await deps.rpc("panfilo_request_create", {
        p_payload: {
          specialist_ids: specialistIds,
          title: text.title,
          brief: text.brief,
          case_type: String(args.case_type),
          help_kind: String(args.kind),
          country_code: facts.country,
          language: requestLanguage(deps),
          mode_wanted: typeof args.mode_wanted === "string" ? args.mode_wanted : "any",
          time_window: typeof args.window === "string" ? args.window : "flexible",
          sensitive: args.sensitive === true,
          reasons: Object.fromEntries(facts.recipients.map((entry): [string, string[]] => [entry.candidate.id, entry.reasons])),
          client_key: clientKey,
          card_version: QUOTE_REQUEST_CARD_VERSION,
        },
      });
      if (!result.ok) throw quoteRequestFailure(result, deps.language);
      const request = parsePanfiloRequestsPayload(result.data).requests[0];
      if (!request) throw new ToolError("unavailable", panfiloSay(deps.language, "generic"));
      // A translation that cannot be stored leaves the request in the member's words: it was sent all the same.
      const stored = texts.length > 0 ? await deps.rpc("panfilo_request_texts_add", { p_request_id: request.id, p_texts: texts }) : null;
      // What happened, never to whom or what was written.
      console.log(JSON.stringify({ event: "panfilo_request_created", recipients: request.recipients.length, translations: texts.length, stored: stored ? stored.ok : null }));
      return quoteRequestSent(request);
    },
  },
  {
    name: "get_quote_requests",
    description: "Modo PANFILO.ai: the member's requests for quotes — each specialist's state and deadline, the quotes as typed terms (price, currency, length, mode, proposed times in their zone, validity), the comparison by code (same_basis, cheapest_quote_id) and the progress. Read it before saying anyone answered.",
    input: {
      type: "object",
      properties: {
        request_id: { type: "string", pattern: ID_PATTERN, description: "One request; all of them when omitted." },
        limit: { type: "integer", minimum: 1, maximum: QUOTE_REQUESTS_DEFAULT },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const payload = await readQuoteRequests(deps, typeof args.request_id === "string" ? args.request_id.toLowerCase() : null, typeof args.limit === "number" ? args.limit : QUOTE_REQUESTS_DEFAULT);
      const memberZone = knownZone(deps.timeZone);
      return {
        open_count: payload.openCount,
        requests: payload.requests.map((request) => requestFacts(request, memberZone, deps.language)),
        link: PROPOSALS_PATH,
      };
    },
    forModel(result) {
      return quoteRequestsForModel(result);
    },
  },
  {
    name: "withdraw_quote_request",
    description: "Modo PANFILO.ai: withdraws one of the member's open requests for quotes — the specialists stop seeing it at once. Needs the member's confirmation. request_id is an id get_quote_requests returned.",
    input: { type: "object", properties: { request_id: { type: "string", pattern: ID_PATTERN } }, required: ["request_id"] },
    kind: "write",
    consequential: true,
    target: (args) => `withdraw:${String(args.request_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const requestId = String(args.request_id).toLowerCase();
      const request = (await readQuoteRequests(deps, requestId, 1)).requests[0];
      if (!request) throw new ToolError("not_found", panfiloSay(deps.language, "requestNotFound"));
      if (request.status !== "open") throw new ToolError("invalid", panfiloSay(deps.language, "requestClosed"));
      return { summary: panfiloSay(deps.language, "cardWithdraw", { ref: request.ref }), args: { request_id: requestId } };
    },
    // Withdrawn already: the request as it stands.
    async replayed(args, deps) {
      const request = (await readQuoteRequests(deps, String(args.request_id).toLowerCase(), 1)).requests[0];
      return request?.status === "withdrawn" ? requestWithdrawn(request) : null;
    },
    async run(args, deps) {
      const result = await deps.rpc("panfilo_request_withdraw", { p_request_id: String(args.request_id).toLowerCase() });
      if (!result.ok) throw panfiloFailure(result, deps.language);
      const request = parsePanfiloRequestsPayload(result.data).requests[0];
      if (!request) throw new ToolError("unavailable", panfiloSay(deps.language, "generic"));
      console.log(JSON.stringify({ event: "panfilo_request_withdrawn" }));
      return requestWithdrawn(request);
    },
  },
  {
    name: "accept_specialist_quote",
    description: "Modo PANFILO.ai: accepts one specialist's quote at one of its proposed times and books the consultation. Needs the member's confirmation: a card shows the specialist, time, length, price, taxes and how it is confirmed. quote_id and starts_at come from get_quote_requests, starts_at as it came.",
    input: {
      type: "object",
      properties: {
        quote_id: { type: "string", pattern: ID_PATTERN },
        starts_at: { type: "string", pattern: INSTANT_PATTERN, description: "One of the quote's proposed_times, unchanged." },
        request_id: { type: "string", pattern: ID_PATTERN, description: "Filled by the tool; may be omitted." },
      },
      required: ["quote_id", "starts_at"],
    },
    kind: "write",
    consequential: true,
    // One acceptance card per request: choosing another quote, or another time, takes the card's place.
    target: (args) => `accept:${String(args.request_id ?? args.quote_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const language = deps.language;
      const quoteId = String(args.quote_id).toLowerCase();
      const startsMs = Date.parse(String(args.starts_at));
      if (!Number.isFinite(startsMs)) throw new ToolError("invalid", panfiloSay(language, "slotInvalid"));
      const startsAt = new Date(startsMs).toISOString();
      // The database states the terms for exactly this quote and time (and refuses what could never work): they are what the card shows and the token signs.
      const result = await deps.rpc("panfilo_quote_terms", { p_quote_id: quoteId, p_starts_at: startsAt });
      if (!result.ok) throw panfiloFailure(result, language);
      const terms = readQuoteTerms(result.data);
      if (!terms) throw new ToolError("unavailable", panfiloSay(language, "generic"));
      if (!terms.slotFree) throw new ToolError("invalid", bookingSay(language, "slotTaken"));
      const preview: QuoteAcceptPreview = {
        kind: "quote_accept",
        quoteId: terms.quoteId,
        requestId: terms.requestId,
        requestRef: terms.requestRef,
        title: terms.title,
        specialist: terms.businessName,
        startsAt: terms.startsAt,
        endsAt: terms.endsAt,
        timeZone: terms.timeZone,
        minutes: terms.minutes,
        price: terms.price,
        currency: terms.currency,
        includesTaxes: terms.includesTaxes,
        mode: terms.mode,
        confirmation: terms.confirmation,
        validUntil: terms.validUntil,
        version: terms.version,
      };
      const when = bookingWhen(Date.parse(terms.startsAt), Date.parse(terms.endsAt), knownZone(deps.timeZone) ?? terms.timeZone, language);
      return {
        summary: panfiloSay(language, "cardAccept", { name: terms.businessName ?? panfiloSay(language, "specialist"), when, price: priceText(terms.price, terms.currency, language) }),
        args: { quote_id: terms.quoteId, starts_at: startsAt, request_id: terms.requestId },
        preview,
      };
    },
    // Accepted already: the database answers the booking that quote made — at the time confirmed, or this confirm is not what was booked.
    async replayed(args, deps) {
      if (typeof args.request_id !== "string") return null;
      const found = findQuote((await readQuoteRequests(deps, args.request_id.toLowerCase(), 1)).requests, String(args.quote_id).toLowerCase());
      if (!found || found.quote.status !== "accepted" || found.quote.bookingId === null) return null;
      const result = await acceptQuote(args, deps);
      const booking = result.ok ? record(result.data) : null;
      return booking && Date.parse(String(booking.starts_at)) === Date.parse(String(args.starts_at)) ? bookingMade(booking, deps.language) : null;
    },
    async run(args, deps) {
      const result = await acceptQuote(args, deps);
      if (!result.ok) throw panfiloFailure(result, deps.language);
      console.log(JSON.stringify({ event: "panfilo_quote_accepted" }));
      return bookingMade(result.data, deps.language);
    },
  },
  {
    name: "ask_quote_adjustment",
    description: "Modo PANFILO.ai: asks one specialist to adjust their quote — a target price the member said (in the quote's currency), another length, or other times; no free text, one round per specialist. Needs the member's confirmation. quote_id comes from get_quote_requests.",
    input: {
      type: "object",
      properties: {
        quote_id: { type: "string", pattern: ID_PATTERN },
        target_price: { type: "number", minimum: 0, maximum: 10000000000, description: "Only a figure the member said, in the quote's currency." },
        target_minutes: { type: "integer", minimum: 15, maximum: 240, description: "One of 15, 30, 45, 60, 75, 90, 120, 150, 180, 240." },
        other_times: { type: "boolean" },
      },
      required: ["quote_id"],
    },
    kind: "write",
    consequential: true,
    target: (args) => `adjust:${String(args.quote_id ?? "").toLowerCase()}`,
    async prepare(args, deps) {
      const language = deps.language;
      const quoteId = String(args.quote_id).toLowerCase();
      const targetPrice = typeof args.target_price === "number" ? args.target_price : null;
      const targetMinutes = typeof args.target_minutes === "number" ? args.target_minutes : null;
      const otherTimes = args.other_times === true;
      if (targetPrice === null && targetMinutes === null && !otherTimes) throw new ToolError("invalid", panfiloSay(language, "nothingToChange"));
      if (targetMinutes !== null && !SESSION_MINUTE_OPTIONS.some((minutes) => minutes === targetMinutes)) throw new ToolError("invalid", panfiloSay(language, "adjustInvalid"));
      if (targetPrice !== null && Math.abs(targetPrice * 100 - Math.round(targetPrice * 100)) > 1e-6) throw new ToolError("invalid", panfiloSay(language, "adjustInvalid"));
      const found = findQuote((await readQuoteRequests(deps, null, QUOTE_REQUESTS_DEFAULT)).requests, quoteId);
      if (!found) throw new ToolError("not_found", panfiloSay(language, "quoteNotFound"));
      const { request, recipient, quote } = found;
      if (quote.status === "superseded") throw new ToolError("invalid", panfiloSay(language, "quoteReplaced"));
      if (quote.status === "expired") throw new ToolError("invalid", panfiloSay(language, "quoteExpired"));
      if (recipient.adjRequestedAt !== null || recipient.status === "adjustment_requested") throw new ToolError("invalid", panfiloSay(language, "adjustDone"));
      if (quote.status !== "active" || request.status !== "open" || recipient.status !== "quoted") throw new ToolError("invalid", panfiloSay(language, "requestClosed"));
      // A revised proposal already used the specialist's one change (panfilo_adjustment_ask refuses it too).
      if (quote.version === 2) throw new ToolError("invalid", panfiloSay(language, "adjustRevised"));
      // A target price on a free quote asks for nothing the specialist can give.
      if (targetPrice !== null && (quote.price === 0 || quote.currency === null)) throw new ToolError("invalid", panfiloSay(language, "adjustInvalid"));
      const specialist = modelName(recipient.businessName);
      const preview: QuoteAdjustPreview = { kind: "quote_adjust", quoteId, requestRef: request.ref, specialist, currency: quote.currency, targetPrice, targetMinutes, otherTimes };
      const targets = [
        ...(targetPrice !== null ? [priceText(targetPrice, quote.currency, language)] : []),
        ...(targetMinutes !== null ? [`${targetMinutes} min`] : []),
        ...(otherTimes ? [panfiloSay(language, "otherTimes")] : []),
      ].join(" · ");
      return {
        summary: panfiloSay(language, "cardAdjust", { name: specialist ?? panfiloSay(language, "specialist"), targets }),
        args: { quote_id: quoteId, ...(targetPrice !== null ? { target_price: targetPrice } : {}), ...(targetMinutes !== null ? { target_minutes: targetMinutes } : {}), ...(otherTimes ? { other_times: true } : {}) },
        preview,
      };
    },
    // Asked already, for these very targets: the state as it stands (the database answers the same; other targets are the spent round).
    async replayed(args, deps) {
      const found = findQuote((await readQuoteRequests(deps, null, QUOTE_REQUESTS_DEFAULT)).requests, String(args.quote_id).toLowerCase());
      if (!found || found.recipient.adjRequestedAt === null) return null;
      const { request, recipient } = found;
      const targets = adjustmentTargets(args);
      return recipient.adjTargetPrice === targets.price && recipient.adjTargetMinutes === targets.minutes && recipient.adjOtherTimes === targets.otherTimes
        ? adjustmentAsked(request, recipient)
        : null;
    },
    async run(args, deps) {
      const quoteId = String(args.quote_id).toLowerCase();
      const targets = adjustmentTargets(args);
      const result = await deps.rpc("panfilo_adjustment_ask", {
        p_quote_id: quoteId,
        p_target_price: targets.price,
        p_target_minutes: targets.minutes,
        p_other_times: targets.otherTimes,
      });
      if (!result.ok) throw panfiloFailure(result, deps.language);
      const request = parsePanfiloRequestsPayload(result.data).requests[0];
      const recipient = request?.recipients.find((entry) => entry.quotes.some((quote) => quote.id.toLowerCase() === quoteId));
      if (!request || !recipient) throw new ToolError("unavailable", panfiloSay(deps.language, "generic"));
      console.log(JSON.stringify({ event: "panfilo_adjustment_asked" }));
      return adjustmentAsked(request, recipient);
    },
  },
  ...MEMBER_OPS_TOOLS,
  ...TALENT_PROFILE_TOOLS,
  ...TRIP_CASE_TOOLS,
  ...APIFY_SOURCE_TOOLS,
];

export const TOOL_DEFINITIONS: readonly ToolDefinition[] = Object.freeze(DEFINITIONS);

const BY_NAME: ReadonlyMap<string, ToolDefinition> = new Map(TOOL_DEFINITIONS.map((tool) => [tool.name, tool]));

export function findTool(name: unknown): ToolDefinition | null {
  return typeof name === "string" ? BY_NAME.get(name) ?? null : null;
}

export const TOOL_NAMES: readonly string[] = TOOL_DEFINITIONS.map((tool) => tool.name);
