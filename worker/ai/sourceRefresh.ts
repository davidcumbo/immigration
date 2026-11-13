/**
 * The weekly base the assistant reads. Apify runs here, from the cron or after staff order an
 * update — never from a member's conversation. One source per tick. A finished run blocks the
 * next one for seven days. Prices, external jobs and a person's case are not in this base.
 */
import { runApifyActor } from "../travel/apify";

export const SOURCE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export const SOURCE_REFRESH_UNITS = [
  { source: "travel_advisories", scope: "all", actor: "jungle_synthesizer/us-state-dept-travel-advisories-scraper", input: { maxItems: 20, includeRiskIndicators: false } },
  { source: "eurostat", scope: "2024", actor: "nexgensignal/eurostat-immigration-statistics", input: { sinceTimePeriod: "2024", maxRecords: 8 } },
  { source: "us_courts", scope: "asylum", actor: "pushbuild/immigration-court-outcomes", input: { dataset: "applications", groupBy: ["fiscalYear", "nationality"], application: "asylum", maxItems: 8 } },
  { source: "uscis", scope: "I-130", actor: "andrew_avina/uscis-intelligence-mcp", input: { formType: "I-130", h1bLimit: 5, serveMcp: false } },
  { source: "uscis", scope: "I-485", actor: "andrew_avina/uscis-intelligence-mcp", input: { formType: "I-485", h1bLimit: 5, serveMcp: false } },
  { source: "uscis", scope: "I-765", actor: "andrew_avina/uscis-intelligence-mcp", input: { formType: "I-765", h1bLimit: 5, serveMcp: false } },
  { source: "official_page", scope: "aima.gov.pt", actor: "apify/website-content-crawler", input: { startUrls: [{ url: "https://aima.gov.pt" }], maxCrawlPages: 1, maxCrawlDepth: 0 } },
  { source: "official_page", scope: "vistos.mne.gov.pt", actor: "apify/website-content-crawler", input: { startUrls: [{ url: "https://vistos.mne.gov.pt" }], maxCrawlPages: 1, maxCrawlDepth: 0 } },
  { source: "official_page", scope: "travel.state.gov", actor: "apify/website-content-crawler", input: { startUrls: [{ url: "https://travel.state.gov" }], maxCrawlPages: 1, maxCrawlDepth: 0 } },
  // Owner Actors (abiding_worth). Public pages only. Cap pages so a week stays cheap.
  {
    source: "fcdo_advice",
    scope: "brazil",
    actor: "abiding_worth/fcdo-travel-advice",
    input: { startUrls: [{ url: "https://www.gov.uk/foreign-travel-advice/brazil" }], maxRequestsPerCrawl: 3 },
  },
  {
    source: "itamaraty_advice",
    scope: "vistos",
    actor: "abiding_worth/itamaraty-travel-advisories",
    input: {
      startUrls: [{ url: "https://www.gov.br/mre/pt-br/eresp/obter-visto-brasileiro/outros-tipos-de-visto-vivis-vitem-vicam" }],
      maxRequestsPerCrawl: 3,
    },
  },
  {
    source: "africa_visa_portals",
    scope: "portals",
    actor: "abiding_worth/africa-official-visa-portals",
    input: {
      startUrls: [
        { url: "https://www.angolaembassyindia.in/visa-services/" },
        { url: "https://sme.gov.ao/ao/catalogo/actos/" },
        { url: "https://evisa.immigration.gov.ng/" },
      ],
      maxRequestsPerCrawl: 3,
    },
  },
  {
    source: "visa_requirements",
    scope: "by-country",
    actor: "abiding_worth/visa-requirements-by-country",
    input: {
      startUrls: [{ url: "https://www.gov.br/mre/pt-br/embaixada-helsinque/servicos-consulares/vistos-para-estrangeiros-em-viagem-ao-brasil" }],
      maxRequestsPerCrawl: 3,
    },
  },
] as const;

const SERVICE_RPCS = new Set(["ai_source_refresh_claim", "ai_source_refresh_store"]);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export interface SourceRefreshEnv {
  APIFY_TOKEN?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export interface SourceRpcResult {
  ok: boolean;
  status: number;
  data: any;
}

export type SourceRpc = (fn: string, args: Record<string, unknown>) => Promise<SourceRpcResult>;

export function factBody(items: Array<Record<string, unknown>>): string {
  const text = items
    .slice(0, 8)
    .map((row) => Object.entries(row).slice(0, 12).map(([key, value]) => `${key}: ${String(value)}`).join("; "))
    .join("\n")
    .replace(EMAIL, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, 2000);
}

async function serviceRpc(env: SourceRefreshEnv, fn: string, args: Record<string, unknown>): Promise<SourceRpcResult> {
  if (!SERVICE_RPCS.has(fn)) throw new Error("source refresh rpc not allowed");
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return { ok: false, status: 503, data: null };
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) console.log(JSON.stringify({ msg: "source_refresh_rpc_failed", fn, status: response.status }));
  return { ok: response.ok, status: response.status, data };
}

/** One catalog step. No token, or nothing due: no actor starts. */
export async function advanceSourceRefresh(
  env: SourceRefreshEnv,
  deps: { fetchImpl?: typeof fetch; service?: SourceRpc } = {},
): Promise<{ enabled: boolean; ran: boolean }> {
  const token = env.APIFY_TOKEN?.trim();
  if (!token) return { enabled: false, ran: false };
  const call = deps.service ?? ((fn, args) => serviceRpc(env, fn, args));
  const claim = await call("ai_source_refresh_claim", {});
  const claimed = claim.ok && claim.data && typeof claim.data === "object" ? claim.data as { due?: boolean; order_id?: string; step?: number } : null;
  if (!claimed?.due || !claimed.order_id || typeof claimed.step !== "number") return { enabled: true, ran: false };
  const unit = SOURCE_REFRESH_UNITS[claimed.step];
  const finish = claimed.step + 1 >= SOURCE_REFRESH_UNITS.length || !unit;
  let body = "";
  if (unit) {
    const run = await runApifyActor(token, unit.actor, { ...unit.input }, deps.fetchImpl ?? fetch, 15_000);
    body = run.ok ? factBody(run.items) : "";
  }
  await call("ai_source_refresh_store", {
    p_order: claimed.order_id,
    p_source: unit?.source ?? "travel_advisories",
    p_scope: unit?.scope ?? "all",
    p_body: body,
    p_finish: finish,
  });
  return { enabled: true, ran: true };
}

/** Staff button and its status. The database decides who may order, and the week gate. */
export async function sourceRefreshForStaff(method: "GET" | "POST", userRpc: SourceRpc): Promise<{ status: number; body: { data?: unknown; error?: string } }> {
  const gate = await userRpc("ai_can_manage", {});
  if (!gate.ok || gate.data !== true) return { status: 404, body: { error: "Not found." } };
  const result = await userRpc(method === "POST" ? "ai_source_refresh_order" : "ai_source_refresh_status", {});
  if (!result.ok) return { status: 503, body: { error: "The base could not be read." } };
  return { status: 200, body: { data: result.data } };
}
