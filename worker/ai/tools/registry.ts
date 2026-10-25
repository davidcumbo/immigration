import { countryCodeFromText } from "../../../src/lib/ads/geoNames";
import { addLocalDays, groupByLocalDay, localDayOf, localMidnightIso } from "../../../src/lib/bookingTime";
import { RESERVATIONS_PATH, cleanItemText } from "../../../src/lib/panfiloPlatform";
import { VISA_PROCESS_STAGES } from "../../../src/lib/visaProcessStages";
import type { SlotsAnswer } from "../../bookings/api";
import type { PanfiloList } from "../../cache/keys";
import type { RpcResult } from "../../supabaseRpc";
import { rankGroups, toMatchableGroup, type MatchableGroup } from "../../groups/matching";
import { foldWords, rankJobs, type MatchProfile, type MatchableJob } from "../../jobs/matching";
import { HELP_KIND_IDS, kindsAsked, rankSpecialists, toMatchableSpecialist, toSpecialistService, type HelpKind, type MatchableSpecialist, type SpecialistService } from "../../specialists/matching";
import { rankMentors, toMentoringService, type MentoringService } from "../../specialists/mentoring";
import { CASE_KINDS, caseOfPlan, isCaseKind, type MemberCase } from "../../specialists/caseKinds";
import { rankProducts, toMatchableProduct, type MatchableProduct } from "../../products/matching";
import { EDUCATION_CATEGORIES, loadEducationIndex, rankInstitutions, type EducationCategory } from "../../education/directory";
import { TRAVEL_PENDING_MESSAGE, type TravelKind, type TravelProvider } from "../../travel/providers";
import type { ObjectSchema } from "./schema";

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
  /** The travel providers configured right now (none until one is contracted). */
  travelProviders(): TravelProvider[];
  /** Whether HIMMIH video sessions (mentoring) can be booked right now (worker/mentoring/config.ts). */
  mentoringVideoOpen(): boolean;
  /** The member's own video sessions, three hours back and three days ahead, as the member (mentoring_upcoming). */
  mentoringUpcoming(): Promise<MentoringUpcoming>;
  /** The member's IANA time zone as their browser reported it, or null: the times Panfilo.ai shows are read in it. */
  timeZone: string | null;
  /** A service's free times in [from, to) (epoch ms) from the platform's shared weekly cache; null when a week cannot be read. */
  bookingSlots(serviceId: string, from: number, to: number): Promise<SlotsAnswer | null>;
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

export type ToolPreview = BookingPreview;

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
  /** What the confirmation card says the tool would do. */
  summarize?(args: Record<string, unknown>, language: string): string;
  /**
   * What a change acts on (one task, the plan, one service's booking): a turn shows the member one card
   * per target, whatever else the model varied when it asked again. Without it, only the exact same
   * arguments are the same card.
   */
  target?(args: Record<string, unknown>): string;
  /**
   * Read from the platform what the arguments would really do — and refuse (ToolError) what could
   * never work, before the member is asked to confirm it. Run again when the member confirms, so what
   * they agreed to is what is booked. Without it the card carries `summarize` alone.
   */
  prepare?(args: Record<string, unknown>, deps: ToolDeps): Promise<ToolConfirmation>;
  run(args: Record<string, unknown>, deps: ToolDeps): Promise<unknown>;
}

export class ToolError extends Error {
  constructor(readonly code: "unavailable" | "not_found" | "invalid", message: string) {
    super(message);
    this.name = "ToolError";
  }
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
  /** A database default a new row would take, made explicit: the card and the notes then say it. */
  created?: Record<string, unknown>;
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
      const created = Object.entries(card.created ?? {}).filter(([key]) => args[key] === undefined);
      return {
        summary: `${say(card.create)} "${cleanItemText(args[card.name], card.max)}"`,
        ...(created.length > 0 ? { args: { ...args, ...Object.fromEntries(created) } } : {}),
      };
    }
    const result = await deps.select(`${card.table}?select=${card.name}&id=eq.${encodeURIComponent(String(args.id))}&user_id=eq.${encodeURIComponent(deps.userId)}&limit=1`);
    requireOk(result, card.what);
    const row = rows(result)[0];
    if (!row) throw new ToolError("not_found", say(card.gone));
    const name = cleanItemText(row[card.name], card.max);
    const renamed = typeof args[card.name] === "string" ? cleanItemText(args[card.name], card.max) : "";
    const rename = renamed && renamed !== name ? ` → "${renamed}"` : "";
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
  const result = await deps.select(`profiles?select=full_name,country,current_city,profession,spoken_languages&id=eq.${encodeURIComponent(deps.userId)}&limit=1`);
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

const LOCALES: Record<string, string> = { pt: "pt-PT", en: "en-GB", fr: "fr-FR", es: "es-ES" };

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

const PENDING_TASKS_MAX = 50;

const DEFINITIONS: ToolDefinition[] = [
  {
    name: "get_user_profile",
    description: "The member's immigration profile: origin, destination, purpose, visa type, current stage, timeline, budget, education, work and languages. Read it before advising.",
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
        spoken_languages: Array.isArray(account?.spoken_languages) ? account!.spoken_languages.map(String).slice(0, 10) : [],
        destination_code: countryCodeFromText(journey?.destination_country),
        origin_code: countryCodeFromText(journey?.origin_country) ?? countryCodeFromText(journey?.nationality),
      };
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
    description: "Adds a planned item to the member's relocation budget, or updates one by id (label, category, planned amount, currency, stage). Needs the member's confirmation.",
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
      // Without both, the card could never be confirmed (journey_budget_item_upsert needs them).
      needs: { keys: ["label", "planned_amount"], message: "A new budget item needs a label and an amount." },
      dates: [],
      // journey_budget_item_upsert's own default: an amount on the card is never without its currency.
      created: { currency: "EUR" },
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
      const results = await Promise.all(providers.map((provider) => provider.search({
        kind,
        origin: typeof args.origin === "string" ? args.origin : null,
        destination: String(args.destination),
        departOn: typeof args.depart_on === "string" ? args.depart_on : null,
        returnOn: typeof args.return_on === "string" ? args.return_on : null,
        travellers: typeof args.travellers === "number" ? args.travellers : null,
      }).catch(() => [])));
      return { pending: false, providers: providers.map((provider) => provider.name), options: results.flat().slice(0, 20) };
    },
  },
  {
    name: "search_accommodation",
    description: "Accommodation published on HIMMIH (real listings by members and organizations): rooms, studios, apartments and houses, by country, city and maximum monthly price.",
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
    description: "HIMMIH community groups for the member's nationality and destination, the exact group first ('Angolanos em Portugal' for an Angolan going to Portugal), then the destination's groups and the nationality's worldwide group. Reasons are codes; each match carries the group's link to suggest joining. Only groups that exist on the platform.",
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
    description: "HIMMIH specialists (immigration lawyers, visa specialists, translators, consultants, agencies, language schools, banking) for what the member asks, the exact one first: 'advogado de emigração' finds a lawyer listed for visas before a lawyer listed for anything else. Then the member's destination (and city) and the platform's verification. Reasons are codes; each match carries the specialist's page link. Only specialists listed on the platform; never promise an outcome.",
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
    description: "Teaching institutions in HIMMIH's Education directory (nurseries, primary and secondary schools, technical and higher education, language schools, special and adult education), ranked for the member: the category asked, the words asked, their destination country (an institution elsewhere only when named), a city, free ones first among equals. Facts come from the directory: cost level, languages, application dates, admission requirements, official site. Reasons are codes. Never invent a fee, a deadline or an admission rule the directory does not state.",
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
    description: "HIMMIH video-call sessions (mentoring booked on the platform and held in its own video call) and the specialists who offer mentoring, ranked for the member's CASE — work, study, family (reunification), business (investment, own company), nomad (remote work), retirement (own income), tourism — read from their plan (goal, then visa, then purpose) unless case is given; then destination and city, verified first. Each session says fit: 'case' (about this case), 'immigration' (emigration in general) or null. Reasons are codes; each match carries the specialist's services page link and their video sessions with length and price. Book one with get_service_slots and book_service, mode 'video'. Says whether video sessions can be booked right now; never promises an outcome.",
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
        (services ?? []).map(toMentoringService).filter((row): row is MentoringService => row !== null),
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
          video_sessions: videoServices.map((service) => ({ id: service.id, title: service.title, minutes: service.minutes, price: service.price, currency: service.currency, video: service.video_mode, fit: service.fit })),
          reasons,
          link: `/specialists/${specialist.id}?tab=services`,
        })),
      };
    },
  },
  {
    name: "get_booking_status",
    description: "The member's bookings: consultations with specialists on HIMMIH (status, date, specialist, service), their upcoming HIMMIH video sessions (mentoring: when each opens, with whom), and travel bookings when a provider is configured.",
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
    description: "The services one HIMMIH specialist offers and whether they take bookings now: for each, its id, title, minutes, price, how a booking is confirmed (auto: at once; manual: the specialist decides) and whether it can be held by HIMMIH video. Use it before booking; specialist_id is the id search_specialists returned.",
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
        services: menuServices(menu).slice(0, 30).map((service) => ({
          id: text(service.id, 36),
          title: cleanItemText(service.title, 120),
          description: cleanItemText(service.description, 160) || null,
          minutes: number(service.session_minutes),
          price: number(service.price),
          currency: text(service.currency, 5),
          confirmation: service.confirmation === "auto" ? "auto" : "manual",
          video_mode: text(service.video_mode, 10),
          bookable: service.bookable === true,
        })),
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
    description: "Books a HIMMIH specialist's service at one of the free times get_service_slots returned. Needs the member's confirmation: a card shows the service, specialist, time, length, price and how it is confirmed, and tells them the booking appears in their bookings page (/reservations). specialist_id and service_id come from get_specialist_services; starts_at exactly as get_service_slots returned it; mode 'video' only for a HIMMIH video session the service offers.",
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
    summarize(args, language) {
      return language === "pt" ? "Marcar um serviço" : language === "fr" ? "Réserver un service" : language === "es" ? "Reservar un servicio" : "Book a service";
    },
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
      const preview: BookingPreview = {
        kind: "booking",
        serviceId,
        serviceTitle: cleanItemText(service.title, 120),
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
      const verb = language === "pt" ? "Marcar" : language === "fr" ? "Réserver" : language === "es" ? "Reservar" : "Book";
      const withWord = language === "pt" || language === "es" ? "con" : language === "fr" ? "avec" : "with";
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
      const item = result.data && typeof result.data === "object" ? result.data as Record<string, unknown> : null;
      if (!item || typeof item.id !== "string") throw new ToolError("unavailable", bookingSay(deps.language, "generic"));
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
          specialist: cleanItemText(business?.name, 120) || null,
        },
        // Where the member sees it: the same page as a booking made on the specialist's own page.
        link: RESERVATIONS_PATH,
      };
    },
  },
];

export const TOOL_DEFINITIONS: readonly ToolDefinition[] = Object.freeze(DEFINITIONS);

const BY_NAME: ReadonlyMap<string, ToolDefinition> = new Map(TOOL_DEFINITIONS.map((tool) => [tool.name, tool]));

export function findTool(name: unknown): ToolDefinition | null {
  return typeof name === "string" ? BY_NAME.get(name) ?? null : null;
}

export const TOOL_NAMES: readonly string[] = TOOL_DEFINITIONS.map((tool) => tool.name);
