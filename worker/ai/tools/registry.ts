import { countryCodeFromText } from "../../../src/lib/ads/geoNames";
import { VISA_PROCESS_STAGES } from "../../../src/lib/visaProcessStages";
import type { PanfiloList } from "../../cache/keys";
import type { RpcResult } from "../../supabaseRpc";
import { rankGroups, toMatchableGroup, type MatchableGroup } from "../../groups/matching";
import { foldWords, rankJobs, type MatchProfile, type MatchableJob } from "../../jobs/matching";
import { HELP_KIND_IDS, kindsAsked, rankSpecialists, toMatchableSpecialist, toSpecialistService, type HelpKind, type MatchableSpecialist, type SpecialistService } from "../../specialists/matching";
import { rankMentors, toMentoringService, type MentoringService } from "../../specialists/mentoring";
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
        id: { type: "string", pattern: "[0-9a-fA-F-]{36}", description: "Only when updating an existing task." },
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
    summarize(args, language) {
      const title = typeof args.title === "string" ? args.title : "";
      if (args.id) return language === "pt" ? `Atualizar a tarefa${title ? ` "${title}"` : ""}` : `Update the task${title ? ` "${title}"` : ""}`;
      return language === "pt" ? `Criar a tarefa "${title}"` : `Create the task "${title}"`;
    },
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
        id: { type: "string", pattern: "[0-9a-fA-F-]{36}", description: "Only when updating an existing milestone." },
        title: { type: "string", minLength: 1, maxLength: 160 },
        description: { type: "string", maxLength: 1000 },
        stage: { type: "string", enum: STAGES },
        target_date: { type: "string", pattern: DATE, description: "YYYY-MM-DD" },
        reached: { type: "boolean" },
      },
    },
    kind: "write",
    consequential: true,
    summarize(args, language) {
      const title = typeof args.title === "string" ? ` "${args.title}"` : "";
      if (args.id) return language === "pt" ? `Atualizar o marco${title}` : `Update the milestone${title}`;
      return language === "pt" ? `Criar o marco${title}` : `Create the milestone${title}`;
    },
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
        id: { type: "string", pattern: "[0-9a-fA-F-]{36}", description: "Only when updating an existing item." },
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
    summarize(args, language) {
      const label = typeof args.label === "string" ? ` "${args.label}"` : "";
      const amount = typeof args.planned_amount === "number" ? ` (${args.planned_amount} ${typeof args.currency === "string" ? args.currency.toUpperCase() : ""})`.replace(/ \)$/, ")") : "";
      if (args.id) return language === "pt" ? `Atualizar o item de orçamento${label}${amount}` : `Update the budget item${label}${amount}`;
      return language === "pt" ? `Adicionar ao orçamento${label}${amount}` : `Add to the budget${label}${amount}`;
    },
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
    description: "The member's document checklist: every document the journey asks for, whether its file was uploaded, its review status (pending, approved, needs_correction, rejected) and whether the AI verdict is signed.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    async run(_args, deps) {
      const result = await deps.select(`journey_documents?select=id,title,description,level,status,is_completed,storage_key,image_url,ai_verified&user_id=eq.${encodeURIComponent(deps.userId)}&order=level.asc,created_at.asc&limit=100`);
      requireOk(result, "The document centre");
      const documents = rows(result).map((row) => ({
        id: row.id,
        title: text(row.title, 160),
        description: text(row.description, 300),
        level: number(row.level),
        status: text(row.status, 40) ?? "pending",
        uploaded: typeof row.storage_key === "string" && row.storage_key !== "" || typeof row.image_url === "string" && row.image_url !== "",
        completed: row.is_completed === true,
        ai_verified: row.ai_verified === true,
      }));
      return {
        total: documents.length,
        uploaded: documents.filter((d) => d.uploaded).length,
        approved: documents.filter((d) => d.status === "approved" || d.completed).length,
        needs_correction: documents.filter((d) => d.status === "needs_correction" || d.status === "rejected").length,
        documents,
      };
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
    description: "HIMMIH specialists who offer mentoring: a HIMMIH video session (booked on the platform and held in its own video call) or mentoring listed as what they do, ranked for the member's destination and city, verified first. Reasons are codes; each match carries the specialist's services page link and their video sessions with length and price. Says whether video sessions can be booked right now; never promises an outcome.",
    input: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 80, description: "Words of the mentor's name or the mentoring wanted ('carreira', 'entrevista')." },
        country: { type: "string", minLength: 2, maxLength: 60, description: "Country name or ISO code; the member's destination when omitted." },
        city: { type: "string", maxLength: 80 },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
    },
    kind: "read",
    consequential: false,
    async run(args, deps) {
      const destinationCode = typeof args.country === "string" ? countryCode(args.country, "country") : countryCodeFromText((await loadJourneyProfile(deps))?.destination_country);
      const [businesses, services] = await Promise.all([deps.list("businesses"), deps.list("services")]);
      if (businesses === null) throw new ToolError("unavailable", "Specialists are unavailable right now.");
      const matches = rankMentors(
        businesses.map(toMatchableSpecialist).filter((row): row is MatchableSpecialist => row !== null),
        (services ?? []).map(toMentoringService).filter((row): row is MentoringService => row !== null),
        { destinationCode, cityWords: typeof args.city === "string" ? foldWords(args.city) : [], queryWords: typeof args.query === "string" ? foldWords(args.query) : [] },
        typeof args.limit === "number" ? args.limit : 10,
      );
      return {
        source: "himmih_mentoring",
        video_bookings_open: deps.mentoringVideoOpen(),
        destination_code: destinationCode,
        matches: matches.map(({ specialist, videoServices, country, score, reasons }) => ({
          id: specialist.id,
          name: specialist.name,
          verified: specialist.verified,
          address: specialist.address,
          country_code: country,
          video_sessions: videoServices.map((service) => ({ id: service.id, title: service.title, minutes: service.minutes, price: service.price, currency: service.currency, video: service.video_mode })),
          score,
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
    summarize(args, language) {
      const destination = typeof args.destination_country === "string" ? args.destination_country : null;
      return language === "pt"
        ? `Atualizar o plano de relocação${destination ? ` para ${destination}` : ""}`
        : `Update the relocation plan${destination ? ` for ${destination}` : ""}`;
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
];

export const TOOL_DEFINITIONS: readonly ToolDefinition[] = Object.freeze(DEFINITIONS);

const BY_NAME: ReadonlyMap<string, ToolDefinition> = new Map(TOOL_DEFINITIONS.map((tool) => [tool.name, tool]));

export function findTool(name: unknown): ToolDefinition | null {
  return typeof name === "string" ? BY_NAME.get(name) ?? null : null;
}

export const TOOL_NAMES: readonly string[] = TOOL_DEFINITIONS.map((tool) => tool.name);
