import type { ToolCatalog } from "../../ai/toolTurn";
import { isConfirmationShape, mintConfirmation, verifyConfirmation } from "../../ai/tools/confirm";
import type { ToolRunOutcome } from "../../ai/tools/executor";
import type { ToolKind } from "../../ai/tools/registry";
import { toJsonSchema, validateInput, type ObjectSchema } from "../../ai/tools/schema";
import type { BusinessRpc } from "./usage";

/**
 * Panfilo.ai for business's typed tools — the Business Agent for ONE organization: emigration cases
 * (checklist, regs, HITL queue) plus commercial reads, and the one change it may propose (job draft).
 * Never the member's journey tools (worker/ai/tools/registry.ts), which act on a personal plan.
 *
 * EVERY TOOL RUNS AS THE MEMBER, with their own Business token, through the same database functions
 * the Business pages call: the role, the product switches and the plan are checked there exactly as
 * for a click, so a tool can never read what the member could not open themselves.
 *
 * WHAT THE MODEL READS is a projection (forModel): figures, products, jobs and professional facts —
 * never a candidate's, buyer's or employee's name, photo or contact. The talent search gives the
 * model each profile's link and professional facts; the person behind it is for the recruiter to
 * open, read and decide about.
 *
 * NOTHING CHANGES ON THE MODEL'S SAY-SO. The only write (a job saved as a DRAFT, never published)
 * answers first with a proposal and a token bound to this member, this organization and these exact
 * arguments; it runs only when the member presses Confirm on the card (POST /api/biz/panfilo/tool).
 */

/** "core": offered whatever products are on (the audience figures serve sales and hiring alike). */
export type BusinessProduct = "core" | "market" | "talent" | "relocation" | "ads";

export interface BusinessToolDeps {
  orgId: string;
  userId: string;
  language: string;
  /** A database function as the member (their Business token). */
  rpc: BusinessRpc;
}

export interface BusinessToolDefinition {
  name: string;
  description: string;
  input: ObjectSchema;
  kind: ToolKind;
  /** Runs only with the member's explicit confirmation. */
  consequential: boolean;
  /** The HIMMIH Business product it belongs to: offered only when that product is on for the member. */
  product: BusinessProduct;
  /** What a change acts on: one card per target in a conversation. */
  target?(args: Record<string, unknown>): string;
  /** Checks what could never work before the member is asked, and writes the card's headline. */
  prepare?(args: Record<string, unknown>, deps: BusinessToolDeps): Promise<{ summary: string }>;
  run(args: Record<string, unknown>, deps: BusinessToolDeps): Promise<unknown>;
  /** What the model reads of the result (the page gets the whole result). */
  forModel?(result: unknown): unknown;
}

export class BusinessToolError extends Error {
  constructor(readonly code: "unavailable" | "not_found" | "invalid", message: string) {
    super(message);
    this.name = "BusinessToolError";
  }
}

const ISO2 = "[A-Z]{2}";
const ISO3 = "[A-Z]{3}";
const MAX_ROWS = 25;
const LINK_OR_EMAIL = /(https?:\/\/|www\.|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i;

/** A database refusal as a tool outcome: the migrations' own words ("business: …"), or a generic one. */
function refusal(result: { status: number; data: any }): BusinessToolError {
  const code = String(result.data?.code ?? "");
  const raw = typeof result.data?.message === "string" && result.data.message.startsWith("business: ") ? result.data.message.slice(10, 310) : null;
  const own = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : null;
  if (code === "P0002") return new BusinessToolError("not_found", own ?? "Not found.");
  if (["22023", "22001", "23514", "22P02"].includes(code)) return new BusinessToolError("invalid", own ?? "Some of the information is not valid.");
  return new BusinessToolError("unavailable", own ?? "This is unavailable right now.");
}

async function call(deps: BusinessToolDeps, fn: string, args: Record<string, unknown>): Promise<any> {
  let result: { ok: boolean; status: number; data: any };
  try {
    result = await deps.rpc(fn, { p_org_id: deps.orgId, ...args });
  } catch {
    throw new BusinessToolError("unavailable", "This is unavailable right now.");
  }
  if (!result.ok) throw refusal(result);
  return result.data;
}

const str = (value: unknown, max = 200): string | null => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() && Number.isFinite(Number(value)) ? Number(value) : null);
const day = (value: unknown): string | null => (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null);
const rows = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => !!row && typeof row === "object") : []);
const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const counts = (value: unknown): Record<string, number> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).flatMap(([key, n]) => (typeof n === "number" ? [[key.slice(0, 40), n]] : [])));
};
const strings = (value: unknown, max: number): string[] => (Array.isArray(value) ? value.flatMap((entry) => (typeof entry === "string" ? [entry.slice(0, 60)] : [])).slice(0, max) : []);

/** The card's headline for a draft job, in the member's language. */
function draftSummary(language: string, title: string): string {
  switch (language) {
    case "pt": return `Guardar a vaga «${title}» como rascunho em Vagas (não é publicada)`;
    case "fr": return `Enregistrer l’offre « ${title} » comme brouillon dans Offres (elle n’est pas publiée)`;
    case "es": return `Guardar la vacante «${title}» como borrador en Vacantes (no se publica)`;
    case "sw": return `Hifadhi nafasi ya kazi “${title}” kama rasimu katika Nafasi za kazi (haichapishwi)`;
    default: return `Save the job “${title}” as a draft in Jobs (it is not published)`;
  }
}

const DEFINITIONS: BusinessToolDefinition[] = [
  {
    name: "get_sales_overview",
    description: "The organization's shop on HIMMIH BUY in figures: products by status, orders by status, revenue (total and last 30 days), orders to fulfil, products low on stock and the best sellers. Use it before any sales analysis or sales strategy.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "market",
    run: (_args, deps) => call(deps, "business_market_summary", {}),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        verified: value.verified === true,
        products_by_status: counts(value.listings),
        orders_by_status: counts(value.orders),
        revenue: { total: num(value.revenue?.total), last_30_days: num(value.revenue?.last_30_days), orders_30_days: num(value.revenue?.orders_30_days), units_30_days: num(value.revenue?.units_30_days) },
        orders_to_fulfil: num(value.to_fulfil),
        low_stock: rows(value.low_stock).slice(0, 10).map((row) => ({ name: str(row.name, 120), stock: num(row.stock), link: isUuid(row.id) ? `/market/${row.id}` : null })),
        best_sellers: rows(value.top_products).slice(0, 5).map((row) => ({ name: str(row.name, 120), sold: num(row.sales_count), link: isUuid(row.id) ? `/market/${row.id}` : null })),
      };
    },
  },
  {
    name: "list_products",
    description: "The organization's products on HIMMIH BUY (newest first, at most 25): name, status, price, currency, category, stock, units sold, rating and open orders. Optionally only one status.",
    input: {
      type: "object",
      properties: { status: { type: "string", enum: ["active", "draft", "paused", "sold_out", "archived"], description: "Only products in this status." } },
    },
    kind: "read",
    consequential: false,
    product: "market",
    run: (args, deps) => call(deps, "business_market_list_listings", { p_status: args.status ?? null }),
    forModel: (result) => {
      const all = rows(result);
      return {
        total: all.length,
        products: all.slice(0, MAX_ROWS).map((row) => ({
          name: str(row.name, 120),
          status: str(row.status, 20),
          price: num(row.price),
          currency: str(row.currency, 3),
          category: str(row.category, 60),
          digital: row.is_digital === true,
          stock: num(row.stock),
          sold: num(row.sales_count),
          rating: num(row.rating),
          country: str(row.location_country, 2),
          open_orders: num(row.open_orders),
          link: isUuid(row.id) ? `/market/${row.id}` : null,
        })),
      };
    },
  },
  {
    name: "get_hiring_overview",
    description: "The organization's jobs on HIMMIH Talent (at most 25): title, status, contract, workplace, country, city, dates, number of applications and applications by stage. Counts only, no candidate.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "talent",
    run: (_args, deps) => call(deps, "business_talent_list_jobs", {}),
    forModel: (result) => {
      const all = rows(result);
      return {
        total: all.length,
        jobs: all.slice(0, MAX_ROWS).map((row) => ({
          title: str(row.title, 120),
          status: str(row.status, 12),
          employment_type: str(row.employment_type, 20),
          workplace: str(row.workplace, 12),
          country: str(row.country_code, 2),
          city: str(row.city, 80),
          published: day(row.published_at),
          closes: day(row.closes_at),
          applications: num(row.applications_count),
          by_stage: counts(row.stage_counts),
          link: isUuid(row.id) ? `/jobs/${row.id}` : null,
        })),
      };
    },
  },
  {
    name: "search_talents",
    description: "Searches HIMMIH Talent's profiles that chose to be discoverable by organizations (at most 10, most recently updated first) with the organization's filters. Each result is a link to the profile and professional facts (headline, skills, languages, current role, countries, relocation, visa sponsorship). Present them as found: never rank, score or judge a person.",
    input: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 80, description: "Words for skills, a job title or a headline (e.g. \"tour guide\", \"visa consultant\")." },
        country: { type: "string", pattern: ISO2, description: "Where the person lives, ISO 3166-1 alpha-2." },
        target_country: { type: "string", pattern: ISO2, description: "A country the person wants to work in, ISO alpha-2." },
        language: { type: "string", maxLength: 40, description: "A language the person speaks, in English (e.g. \"Spanish\")." },
        open_to_relocation: { type: "boolean", description: "Only people open to relocating." },
      },
    },
    kind: "read",
    consequential: false,
    product: "talent",
    run: (args, deps) => call(deps, "business_talent_search", {
      p_query: args.query ?? null,
      p_country: args.country ?? null,
      p_target: args.target_country ?? null,
      p_language: args.language ?? null,
      p_relocation: typeof args.open_to_relocation === "boolean" ? args.open_to_relocation : null,
      p_limit: 10,
    }),
    // No name, photo, company or city: the recruiter opens the profile and decides.
    forModel: (result) => {
      const found = rows(result);
      return {
        found: found.length,
        profiles: found.slice(0, 10).map((row) => ({
          link: isUuid(row.id) ? `/talents/${row.id}` : null,
          headline: str(row.headline, 160),
          current_role: str((row.experience as Record<string, unknown> | null)?.job_title, 120),
          skills: strings(row.skills, 6),
          languages: rows(row.languages).slice(0, 4).map((entry) => ({ language: str(entry.language, 40), level: str(entry.level, 12) })),
          lives_in: str(row.country_code, 2),
          target_countries: strings(row.target_country_codes, 6),
          open_to_relocation: row.open_to_relocation === true,
          needs_visa_sponsorship: row.needs_visa_sponsorship === true,
          remote: str(row.remote_availability, 20),
        })),
      };
    },
  },
  {
    name: "save_job_draft",
    description: "Proposes saving a job ad as a DRAFT in the organization's Jobs (never published: the team reviews and publishes it). The member confirms on a card first. No links, e-mails or contacts in the text: candidates apply through HIMMIH TRIP.",
    input: {
      type: "object",
      properties: {
        title: { type: "string", minLength: 3, maxLength: 120 },
        description: { type: "string", minLength: 30, maxLength: 6000, description: "The full ad: the role, what the person will do, requirements, what the organization offers, how the hiring works." },
        employment_type: { type: "string", enum: ["FULL_TIME", "PART_TIME", "CONTRACT", "TEMPORARY", "INTERNSHIP", "VOLUNTEER"] },
        workplace: { type: "string", enum: ["ONSITE", "HYBRID", "REMOTE"] },
        country_code: { type: "string", pattern: ISO2, description: "Where the job is, ISO alpha-2." },
        city: { type: "string", maxLength: 120 },
        salary_min: { type: "integer", minimum: 0, maximum: 100000000 },
        salary_max: { type: "integer", minimum: 0, maximum: 100000000 },
        salary_currency: { type: "string", pattern: ISO3 },
        salary_period: { type: "string", enum: ["HOUR", "MONTH", "YEAR"] },
        visa_sponsorship: { type: "boolean" },
        relocation_support: { type: "boolean" },
      },
      required: ["title", "description", "employment_type", "workplace", "country_code"],
    },
    kind: "write",
    consequential: true,
    product: "talent",
    target: (args) => `job:${String(args.title ?? "").toLowerCase()}`,
    prepare: async (args, deps) => {
      const title = String(args.title ?? "");
      if (LINK_OR_EMAIL.test(`${title} ${String(args.description ?? "")}`)) {
        throw new BusinessToolError("invalid", "Jobs cannot contain links or e-mail addresses; candidates apply through HIMMIH TRIP");
      }
      const salary = args.salary_min !== undefined || args.salary_max !== undefined;
      if (salary && (args.salary_currency === undefined || args.salary_period === undefined
          || (typeof args.salary_min === "number" && typeof args.salary_max === "number" && args.salary_min > args.salary_max))) {
        throw new BusinessToolError("invalid", "Check the salary range, currency and period");
      }
      return { summary: draftSummary(deps.language, title) };
    },
    run: async (args, deps) => {
      const salary = args.salary_min !== undefined || args.salary_max !== undefined;
      const saved = await call(deps, "business_talent_save_job", {
        p_job_id: null,
        p_title: args.title,
        p_description: args.description,
        p_employment_type: args.employment_type,
        p_workplace: args.workplace,
        p_country_code: args.country_code,
        p_city: args.city ?? null,
        p_salary_min: salary ? args.salary_min ?? null : null,
        p_salary_max: salary ? args.salary_max ?? null : null,
        p_salary_currency: salary ? args.salary_currency : null,
        p_salary_period: salary ? args.salary_period : null,
        p_visa_sponsorship: args.visa_sponsorship === true,
        p_relocation_support: args.relocation_support === true,
        p_closes_at: null,
        p_details: null,
      });
      const id = (saved as { id?: unknown } | null)?.id;
      if (!isUuid(id)) throw new BusinessToolError("unavailable", "This is unavailable right now.");
      console.log(JSON.stringify({ event: "business_panfilo_job_draft_saved" }));
      return { id, status: "DRAFT", link: `/jobs/${id}/edit` };
    },
  },
  {
    name: "get_relocation_overview",
    description: "The organization's employee relocation cases in figures: cases by status and stage, linked and invited employees, open and overdue tasks, the budget, and the next arrivals (destination, date and stage — no names).",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "relocation",
    run: (_args, deps) => call(deps, "business_relocation_summary", {}),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        cases_by_status: counts(value.cases),
        open_cases_by_stage: counts(value.stages),
        employees_linked: num(value.linked),
        employees_invited: num(value.invited),
        open_tasks: num(value.open_tasks),
        overdue_tasks: num(value.overdue_tasks),
        budget: { currency: str(value.budget?.currency, 3), total: num(value.budget?.total), other_currencies: num(value.budget?.other_currencies) },
        next_arrivals: rows(value.upcoming).slice(0, 5).map((row) => ({
          destination: str(row.destination_country, 2),
          date: day(row.target_date),
          stage: str(row.stage, 30),
          link: isUuid(row.id) ? `/relocation/${row.id}` : null,
        })),
      };
    },
  },
  {
    name: "get_ads_overview",
    description: "The organization's HIMMIH Ads accounts: status, currency, active campaigns and this month's spend (in cents of the account's currency).",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "ads",
    run: (_args, deps) => call(deps, "business_ads_overview", {}),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        accounts: rows(value.accounts).slice(0, 10).map((row) => ({
          name: str(row.name, 80),
          status: str(row.status, 20),
          currency: str(row.currency, 3),
          active_campaigns: num(row.active_campaigns),
          spend_this_month_cents: num(row.spend_month_cents),
        })),
        accounts_that_could_be_linked: rows(value.linkable).length,
        link: "/ads",
      };
    },
  },
  {
    name: "get_audience_insights",
    description: "Target groups on HIMMIH TRIP: how many members show, on their own profile, a destination country, the country they are in and travel interests (study, employment, tourism…), and how many discoverable Professional Profiles target a country, with their main skills and languages. Only totals of groups of 20 or more, rounded down to tens — never a person. Without a destination: the largest destinations; with one: who is going there. Use it for target groups, market sizing and country strategies.",
    input: {
      type: "object",
      properties: { destination_country: { type: "string", pattern: ISO2, description: "A destination country, ISO 3166-1 alpha-2 (e.g. PT, CA, DE)." } },
    },
    kind: "read",
    consequential: false,
    product: "core",
    run: (args, deps) => call(deps, "business_audience_insights", { p_destination: args.destination_country ?? null }),
    // Already aggregates of 20 or more; only its shape is bounded here.
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      const groups = (list: unknown, key: string, count: string) => rows(list).slice(0, 12).map((row) => ({ [key]: str(row[key], 60), [count]: num(row[count]) }));
      return {
        smallest_group: num(value.min_group),
        rounded_down_to: num(value.rounded_down_to),
        as_of: day(value.computed_at),
        destination: str(value.destination, 2),
        members_by_destination: value.members_by_destination ? groups(value.members_by_destination, "country", "members") : undefined,
        members_going: value.destination ? num(value.members_going) : undefined,
        members_by_country: groups(value.members_by_country, "country", "members"),
        members_by_interest: groups(value.members_by_interest, "interest", "members"),
        talents_by_target: value.talents_by_target ? groups(value.talents_by_target, "country", "profiles") : undefined,
        talents_targeting: value.destination ? num(value.talents_targeting) : undefined,
        talent_skills: groups(value.talent_skills, "skill", "profiles"),
        talent_languages: value.talent_languages ? groups(value.talent_languages, "language", "profiles") : undefined,
      };
    },
  },
  {
    name: "list_emigration_cases",
    description: "The organization's emigration / visa cases on the Panfilo Business Agent desk (newest first, at most 25): type, status, destination, nationality, visa category, title, document count, pending checklist items and pending human approvals. Use before advising on a client case. Never invent a case.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "core",
    run: (_args, deps) => call(deps, "business_panfilo_list_cases", {}),
    forModel: (result) => {
      const all = rows(result);
      return {
        total: all.length,
        desk_link: "/panfilo/cases",
        cases: all.slice(0, MAX_ROWS).map((row) => ({
          id: isUuid(row.id) ? row.id : null,
          case_type: str(row.case_type, 20),
          status: str(row.status, 30),
          destination_country: str(row.destination_country, 2),
          nationality: str(row.nationality, 2),
          visa_category: str(row.visa_category, 60),
          title: str(row.title, 120),
          updated: day(row.updated_at),
          documents: num(row.documents),
          checklist_pending: num(row.checklist_pending),
          approvals_pending: num(row.approvals_pending),
        })),
      };
    },
  },
  {
    name: "get_emigration_case",
    description: "One emigration case for this organization: checklist, document statuses (no file bytes), and human-approval queue. Use after list_emigration_cases when the member names a case. Point them to /panfilo/cases to approve or reject outbound actions.",
    input: {
      type: "object",
      properties: { case_id: { type: "string", pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", description: "Case UUID from list_emigration_cases." } },
      required: ["case_id"],
    },
    kind: "read",
    consequential: false,
    product: "core",
    run: (args, deps) => call(deps, "business_panfilo_get_case", { p_case_id: args.case_id }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        id: isUuid(value.id) ? value.id : null,
        case_type: str(value.case_type, 20),
        status: str(value.status, 30),
        destination_country: str(value.destination_country, 2),
        nationality: str(value.nationality, 2),
        visa_category: str(value.visa_category, 60),
        title: str(value.title, 120),
        updated: day(value.updated_at),
        desk_link: "/panfilo/cases",
        checklist: rows(value.checklist).slice(0, 40).map((row) => ({
          code: str(row.code, 60),
          label: str(row.label, 160),
          status: str(row.status, 20),
          sort_order: num(row.sort_order),
        })),
        documents: rows(value.documents).slice(0, 25).map((row) => ({
          document_type: str(row.document_type, 60),
          status: str(row.status, 20),
          confidence: str(row.confidence, 20),
          created: day(row.created_at),
        })),
        approvals: rows(value.approvals).slice(0, 25).map((row) => ({
          id: isUuid(row.id) ? row.id : null,
          tool_name: str(row.tool_name, 60),
          summary: str(row.summary, 240),
          status: str(row.status, 20),
          created: day(row.created_at),
        })),
      };
    },
  },
  {
    name: "list_pending_case_approvals",
    description: "Pending human-in-the-loop approvals for this organization's Panfilo cases (document requests, outbound drafts). Decisions happen on the case desk at /panfilo/cases — never claim an approval was decided in chat.",
    input: { type: "object", properties: {} },
    kind: "read",
    consequential: false,
    product: "core",
    run: (_args, deps) => call(deps, "business_panfilo_list_approvals", {}),
    forModel: (result) => ({
      desk_link: "/panfilo/cases",
      pending: rows(result).slice(0, MAX_ROWS).map((row) => ({
        id: isUuid(row.id) ? row.id : null,
        case_id: isUuid(row.case_id) ? row.case_id : null,
        tool_name: str(row.tool_name, 60),
        summary: str(row.summary, 240),
        status: str(row.status, 20),
        created: day(row.created_at),
      })),
    }),
  },
  {
    name: "search_emigration_regulations",
    description: "Search active official immigration sources indexed for a jurisdiction (ISO-2 country) and query. Returns citations or unknown_source. Never invent law; if unknown_source, refuse a definitive answer and send the member to /panfilo/cases for human review. Not a visa decision.",
    input: {
      type: "object",
      properties: {
        jurisdiction: { type: "string", pattern: ISO2, description: "Destination / authority country, ISO 3166-1 alpha-2 (e.g. PT)." },
        query: { type: "string", maxLength: 200, description: "What to look up (e.g. student residence documents)." },
        visa_category: { type: "string", maxLength: 60, description: "Optional visa category hint (study, work, family…)." },
      },
      required: ["jurisdiction", "query"],
    },
    kind: "read",
    consequential: false,
    product: "core",
    run: (args, deps) => call(deps, "business_panfilo_search_regulations", {
      p_jurisdiction: args.jurisdiction,
      p_query: args.query,
      p_visa_category: args.visa_category ?? null,
    }),
    forModel: (result) => {
      const value = (result ?? {}) as Record<string, any>;
      return {
        status: str(value.status, 40),
        message: str(value.message, 400),
        confidence: str(value.confidence, 20),
        requires_human_review: value.requires_human_review === true,
        desk_link: "/panfilo/cases",
        disclaimer: str(value.disclaimer, 240),
        citations: rows(value.citations).slice(0, 8).map((row) => ({
          jurisdiction: str(row.jurisdiction, 2),
          authority: str(row.authority, 80),
          heading: str(row.heading, 160),
          excerpt: str(row.excerpt, 400),
          official_url: str(row.official_url, 240),
          version_label: str(row.version_label, 80),
          effective_from: day(row.effective_from),
          source_id: isUuid(row.source_id) ? row.source_id : null,
          section_id: isUuid(row.section_id) ? row.section_id : null,
        })),
      };
    },
  },
];

export const BUSINESS_TOOL_DEFINITIONS: readonly BusinessToolDefinition[] = Object.freeze(DEFINITIONS);

const BY_NAME: ReadonlyMap<string, BusinessToolDefinition> = new Map(BUSINESS_TOOL_DEFINITIONS.map((tool) => [tool.name, tool]));

export function findBusinessTool(name: unknown): BusinessToolDefinition | null {
  return typeof name === "string" ? BY_NAME.get(name) ?? null : null;
}

/** For the shared tool loop (worker/ai/toolTurn.ts): these tools and no other. */
export const BUSINESS_TOOL_CATALOG: ToolCatalog = Object.freeze({ find: findBusinessTool });

/** The tools offered to a member: the core ones, and those of the products on for them (business_panfilo_context().products_on). */
export function businessToolsFor(productsOn: Partial<Record<BusinessProduct, unknown>> | null | undefined): BusinessToolDefinition[] {
  return BUSINESS_TOOL_DEFINITIONS.filter((tool) => tool.product === "core" || productsOn?.[tool.product] === true);
}

/** The tools as the model receives them (chat-completions `tools`). */
export function businessToolsForModel(definitions: readonly BusinessToolDefinition[]): Array<{ type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }> {
  return definitions.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: toJsonSchema(tool.input) } }));
}

/** The confirmation token's subject: the member AND the organization, so a card confirmed for one organization is worthless in another. */
export function confirmationSubject(orgId: string, userId: string): string {
  return `business:${orgId.toLowerCase()}:${userId.toLowerCase()}`;
}

export interface BusinessExecutorDeps {
  tools: BusinessToolDeps;
  /** Signs confirmation tokens (a Worker secret). */
  secret: string;
  now(): number;
  allowRate(kind: ToolKind): Promise<boolean>;
  /** The tools this member may be offered here (by product); anything else is refused as unknown. */
  offered: ReadonlySet<string>;
}

/**
 * One business tool call — from the model (a turn) or from the card the member confirmed: looked up
 * by name among the tools offered, its arguments validated against its schema, rate-limited, and a
 * consequential tool run only with a token minted for this member, organization and these arguments.
 */
export async function runBusinessTool(request: { name: unknown; args: unknown; confirmToken?: unknown }, deps: BusinessExecutorDeps): Promise<ToolRunOutcome> {
  const tool = findBusinessTool(request.name);
  if (!tool || !deps.offered.has(tool.name)) return { status: "refused", name: null, code: "unknown_tool", message: "Unknown tool." };
  const validated = validateInput(tool.input, request.args ?? {});
  if (!validated.ok) return { status: "refused", name: tool.name, code: "invalid_args", message: validated.error };
  const args = validated.value as Record<string, unknown>;
  if (!(await deps.allowRate(tool.kind))) return { status: "refused", name: tool.name, code: "rate_limited", message: "Too many tool calls. Try again in a moment." };

  const subject = confirmationSubject(deps.tools.orgId, deps.tools.userId);
  if (tool.consequential) {
    const offered = request.confirmToken !== undefined && request.confirmToken !== null;
    let summary = tool.name;
    if (tool.prepare && (!offered || isConfirmationShape(request.confirmToken, deps.now()))) {
      try {
        summary = (await tool.prepare(args, deps.tools)).summary;
      } catch (error) {
        return failure(tool, error);
      }
    }
    const confirmed = await verifyConfirmation(deps.secret, request.confirmToken, subject, tool.name, args, deps.now());
    if (!confirmed) {
      if (offered) return { status: "refused", name: tool.name, code: "confirmation_invalid", message: "The confirmation expired or does not match. Ask again." };
      const confirmation = await mintConfirmation(deps.secret, subject, tool.name, args, deps.now());
      return {
        status: "confirmation_required",
        name: tool.name,
        args,
        token: confirmation.token,
        expiresAt: confirmation.expiresAt,
        summary,
        ...(tool.target ? { target: tool.target(args) } : {}),
      };
    }
  }
  try {
    return { status: "ok", name: tool.name, kind: tool.kind, result: await tool.run(args, deps.tools) };
  } catch (error) {
    return failure(tool, error);
  }
}

function failure(tool: BusinessToolDefinition, error: unknown): ToolRunOutcome {
  if (error instanceof BusinessToolError) return { status: "error", name: tool.name, code: error.code, message: error.message };
  console.error(JSON.stringify({ event: "business_panfilo_tool_failed", tool: tool.name }));
  return { status: "error", name: tool.name, code: "unavailable", message: "This is unavailable right now." };
}
