/**
 * Jobs from AUTHORIZED external boards — the fallback when HIMMIH Talent has nothing for a search.
 *
 * "Authorized" means a board that publishes a documented API for exactly this use and is read on
 * its own terms, with its own credential when it issues one. Google for Jobs is NOT a source: it
 * has no API, and the services that sell its results scrape Google against its terms — so nothing
 * here, and nothing that calls this, reads Google. HIMMIH's own jobs reach Google the other way
 * round, as JobPosting structured data on their public pages (src/lib/jobPostingSchema.ts).
 *
 * Providers, each behind its own switch:
 *   adzuna     Adzuna Job Search API — ADZUNA_APP_ID + ADZUNA_APP_KEY (developer plan). Shows
 *              "Jobs by Adzuna", as its terms ask.
 *   jooble     Jooble Partner API — JOOBLE_API_KEY (partner key).
 *   remotive   Remotive public API — remote jobs, no key; links back to Remotive as it asks.
 *   arbeitnow  Arbeitnow public API — Germany/EU and remote jobs, no key.
 * The two keyless boards are on unless EXTERNAL_JOBS_PUBLIC_BOARDS is "off".
 *
 * Every result is normalized to one shape, reduced to plain bounded text (no HTML, no control
 * characters — descriptions are never carried), its link kept only when https and on the
 * provider's own hosts, and cached per provider and search (worker/cache, 15 minutes) so a
 * member's repeated searches, and the model's, never spend a provider's quota twice. A provider
 * that fails answers nothing for itself and is named in `errors`; the others still answer.
 * Nothing is invented: with no provider configured the search says "pending", not "none found".
 */
import { normalizeUserText } from "../../src/lib/textSecurity";
import { cacheGetOrSet } from "../cache/cache";
import { cacheKeys } from "../cache/keys";
import type { RedisEnv } from "../cache/redis";
import { TTL } from "../cache/ttl";

export interface ExternalJobsEnv extends RedisEnv {
  /** Adzuna developer credentials (https://developer.adzuna.com). Both, or the provider is off. */
  ADZUNA_APP_ID?: string;
  ADZUNA_APP_KEY?: string;
  /** Jooble partner key (https://jooble.org/api/about). */
  JOOBLE_API_KEY?: string;
  /** "off" switches the keyless public boards (Remotive, Arbeitnow) off; unset or anything else keeps them on. */
  EXTERNAL_JOBS_PUBLIC_BOARDS?: string;
}

export interface ExternalJobQuery {
  /** Words of the title or skills; null searches the board's front page. */
  text: string | null;
  /** ISO-3166 alpha-2, upper case; null for anywhere. */
  countryCode: string | null;
  city?: string | null;
  /** True asks for remote work only; false asks for on-site; undefined does not care. */
  remote?: boolean;
  limit?: number;
}

export interface ExternalJob {
  /** `<provider>:<provider's own id>`, stable across searches. */
  id: string;
  provider: string;
  provider_name: string;
  title: string;
  company: string | null;
  location: string | null;
  country_code: string | null;
  remote: boolean | null;
  salary: { min: number | null; max: number | null; currency: string | null } | null;
  published_at: string | null;
  /** The board's own page for the job: https, on the board's hosts, nothing else. */
  url: string;
  /** What the board asks to be shown beside its results ("Jobs by Adzuna"). */
  attribution: string | null;
}

export interface ExternalJobsResult {
  /** The providers that answered this search (configured and reachable). */
  providers: string[];
  jobs: ExternalJob[];
  errors: Array<{ provider: string; reason: string }>;
  /** True when no provider is configured at all: the search could not be made, not "none found". */
  pending: boolean;
}

export interface ExternalJobProvider {
  id: string;
  name: string;
  homepage: string;
  /** ISO codes the board covers; null means worldwide. A search for a country outside it is skipped, not fabricated. */
  countries: readonly string[] | null;
  attribution: string | null;
  configured(env: ExternalJobsEnv): boolean;
  search(query: ExternalJobQuery, env: ExternalJobsEnv, fetchImpl: typeof fetch): Promise<ExternalJob[]>;
}

export const EXTERNAL_JOBS_PENDING_MESSAGE =
  "Nenhuma fonte externa de vagas está configurada neste momento. Quando houver uma (Adzuna, Jooble ou os quadros públicos), os resultados aparecem aqui — nada é inventado entretanto.";

const PROVIDER_TIMEOUT_MS = 6_000;
const MAX_RESULTS = 20;
const MAX_TEXT = 80;
const COUNTRY = /^[A-Z]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

// ── Text and link hygiene ─────────────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

/** A numeric entity decoded only when it names a printable, non-surrogate code point; anything else stays as sent. */
function numericEntity(name: string, match: string): string {
  if (!/^#\d{1,7}$/.test(name)) return match;
  const point = Number(name.slice(1));
  if (point < 0x20 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return match;
  return String.fromCodePoint(point);
}

/** Plain, bounded text from whatever a board sent: tags gone, entities decoded, whitespace collapsed. */
export function plainText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const stripped = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#?\w+);/g, (match, name: string) => ENTITIES[name] ?? numericEntity(name, match))
    .replace(/\s+/g, " ")
    .trim();
  const clean = normalizeUserText(stripped, max + 1).trim();
  if (!clean) return null;
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** The link as the board gave it, when it is https on one of the board's own hosts. */
export function boardLink(value: unknown, hosts: RegExp): string | null {
  if (typeof value !== "string" || value.length > 600) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (!hosts.test(url.hostname)) return null;
  return url.toString();
}

function isoDate(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return new Date(value * 1000).toISOString();
  if (typeof value !== "string") return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function amount(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

const REGION_NAMES = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    return null;
  }
})();

/** "PT" → "Portugal" for boards that take a place name; the code itself when the runtime cannot name it. */
export function countryName(code: string): string {
  try {
    return REGION_NAMES?.of(code) ?? code;
  } catch {
    return code;
  }
}

function text(value: unknown, max = MAX_TEXT): string | null {
  return plainText(value, max);
}

// ── Providers ─────────────────────────────────────────────────────────────────────────────

const ADZUNA_COUNTRIES = ["GB", "US", "AT", "AU", "BE", "BR", "CA", "CH", "DE", "ES", "FR", "IN", "IT", "MX", "NL", "NZ", "PL", "SG", "ZA"] as const;
/** Adzuna's own sites, one per country it serves — a link anywhere else is not Adzuna's. */
export const ADZUNA_HOSTS = /(^|\.)adzuna\.(com|co\.uk|at|com\.au|be|com\.br|ca|ch|de|es|fr|in|co\.in|it|com\.mx|mx|nl|co\.nz|pl|sg|co\.za)$/i;

const adzuna: ExternalJobProvider = {
  id: "adzuna",
  name: "Adzuna",
  homepage: "https://www.adzuna.com",
  countries: ADZUNA_COUNTRIES,
  attribution: "Jobs by Adzuna",
  configured: (env) => Boolean(env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY),
  async search(query, env, fetchImpl) {
    if (!query.countryCode || !ADZUNA_COUNTRIES.includes(query.countryCode as (typeof ADZUNA_COUNTRIES)[number])) return [];
    const params = new URLSearchParams({
      app_id: env.ADZUNA_APP_ID ?? "",
      app_key: env.ADZUNA_APP_KEY ?? "",
      results_per_page: String(Math.min(query.limit ?? 10, MAX_RESULTS)),
      "content-type": "application/json",
    });
    if (query.text) params.set("what", query.text);
    if (query.city) params.set("where", query.city);
    const response = await fetchImpl(`https://api.adzuna.com/v1/api/jobs/${query.countryCode.toLowerCase()}/search/1?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`adzuna_${response.status}`);
    const body = (await response.json().catch(() => null)) as { results?: unknown } | null;
    const rows = Array.isArray(body?.results) ? (body!.results as Array<Record<string, any>>) : [];
    return rows.flatMap((row) => {
      const url = boardLink(row.redirect_url, ADZUNA_HOSTS);
      const title = text(row.title, 160);
      const id = typeof row.id === "string" || typeof row.id === "number" ? String(row.id) : null;
      if (!url || !title || !id) return [];
      const min = amount(row.salary_min);
      const max = amount(row.salary_max);
      return [{
        id: `adzuna:${id}`,
        provider: "adzuna",
        provider_name: "Adzuna",
        title,
        company: text(row.company?.display_name, 120),
        location: text(row.location?.display_name, 120),
        country_code: query.countryCode,
        remote: null,
        salary: min !== null || max !== null ? { min, max, currency: null } : null,
        published_at: isoDate(row.created),
        url,
        attribution: "Jobs by Adzuna",
      } satisfies ExternalJob];
    });
  },
};

const jooble: ExternalJobProvider = {
  id: "jooble",
  name: "Jooble",
  homepage: "https://jooble.org",
  countries: null,
  attribution: null,
  configured: (env) => Boolean(env.JOOBLE_API_KEY && /^[A-Za-z0-9-]{8,80}$/.test(env.JOOBLE_API_KEY)),
  async search(query, env, fetchImpl) {
    const location = [query.city, query.countryCode ? countryName(query.countryCode) : null].filter(Boolean).join(", ");
    const response = await fetchImpl(`https://jooble.org/api/${encodeURIComponent(env.JOOBLE_API_KEY ?? "")}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ keywords: query.text ?? "", location, page: 1 }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`jooble_${response.status}`);
    const body = (await response.json().catch(() => null)) as { jobs?: unknown } | null;
    const rows = Array.isArray(body?.jobs) ? (body!.jobs as Array<Record<string, any>>) : [];
    return rows.slice(0, Math.min(query.limit ?? 10, MAX_RESULTS)).flatMap((row) => {
      const url = boardLink(row.link, /(^|\.)jooble\.org$/i);
      const title = text(row.title, 160);
      const id = typeof row.id === "string" || typeof row.id === "number" ? String(row.id) : null;
      if (!url || !title || !id) return [];
      return [{
        id: `jooble:${id}`,
        provider: "jooble",
        provider_name: "Jooble",
        title,
        company: text(row.company, 120),
        location: text(row.location, 120),
        country_code: query.countryCode,
        remote: typeof row.type === "string" && /remote|remoto/i.test(row.type) ? true : null,
        salary: null,
        published_at: isoDate(row.updated),
        url,
        attribution: null,
      } satisfies ExternalJob];
    });
  },
};

const publicBoardsOn = (env: ExternalJobsEnv) => env.EXTERNAL_JOBS_PUBLIC_BOARDS !== "off";

const remotive: ExternalJobProvider = {
  id: "remotive",
  name: "Remotive",
  homepage: "https://remotive.com",
  countries: null,
  attribution: "Remote jobs by Remotive",
  configured: publicBoardsOn,
  async search(query, _env, fetchImpl) {
    // A board of remote work only: an on-site search is not its question.
    if (query.remote === false) return [];
    const params = new URLSearchParams({ limit: String(Math.min(query.limit ?? 10, MAX_RESULTS)) });
    if (query.text) params.set("search", query.text);
    const response = await fetchImpl(`https://remotive.com/api/remote-jobs?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`remotive_${response.status}`);
    const body = (await response.json().catch(() => null)) as { jobs?: unknown } | null;
    const rows = Array.isArray(body?.jobs) ? (body!.jobs as Array<Record<string, any>>) : [];
    return rows.flatMap((row) => {
      const url = boardLink(row.url, /(^|\.)remotive\.(com|io)$/i);
      const title = text(row.title, 160);
      const id = typeof row.id === "string" || typeof row.id === "number" ? String(row.id) : null;
      if (!url || !title || !id) return [];
      return [{
        id: `remotive:${id}`,
        provider: "remotive",
        provider_name: "Remotive",
        title,
        company: text(row.company_name, 120),
        location: text(row.candidate_required_location, 120),
        country_code: null,
        remote: true,
        salary: null,
        published_at: isoDate(row.publication_date),
        url,
        attribution: "Remote jobs by Remotive",
      } satisfies ExternalJob];
    });
  },
};

const arbeitnow: ExternalJobProvider = {
  id: "arbeitnow",
  name: "Arbeitnow",
  homepage: "https://www.arbeitnow.com",
  countries: null,
  attribution: "Jobs by Arbeitnow",
  configured: publicBoardsOn,
  async search(query, _env, fetchImpl) {
    const params = new URLSearchParams({ page: "1" });
    if (query.text) params.set("search", query.text);
    const response = await fetchImpl(`https://www.arbeitnow.com/api/job-board-api?${params}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`arbeitnow_${response.status}`);
    const body = (await response.json().catch(() => null)) as { data?: unknown } | null;
    const rows = Array.isArray(body?.data) ? (body!.data as Array<Record<string, any>>) : [];
    const wanted = query.countryCode ? countryName(query.countryCode).toLowerCase() : null;
    return rows.flatMap((row) => {
      const url = boardLink(row.url, /(^|\.)arbeitnow\.com$/i);
      const title = text(row.title, 160);
      const slug = typeof row.slug === "string" ? row.slug : null;
      if (!url || !title || !slug) return [];
      const remote = row.remote === true;
      const location = text(row.location, 120);
      // A German board: an on-site posting is Germany's unless its place says otherwise, so a search
      // for Germany keeps them all and a search for another country keeps only remote postings and
      // the ones whose place names that country.
      if (wanted && query.countryCode !== "DE" && !remote && !(location ?? "").toLowerCase().includes(wanted)) return [];
      if (query.remote === true && !remote) return [];
      if (query.remote === false && remote) return [];
      return [{
        id: `arbeitnow:${slug.slice(0, 120)}`,
        provider: "arbeitnow",
        provider_name: "Arbeitnow",
        title,
        company: text(row.company_name, 120),
        location,
        country_code: remote ? null : (query.countryCode ?? "DE"),
        remote,
        salary: null,
        published_at: isoDate(row.created_at),
        url,
        attribution: "Jobs by Arbeitnow",
      } satisfies ExternalJob];
    }).slice(0, Math.min(query.limit ?? 10, MAX_RESULTS));
  },
};

export const EXTERNAL_JOB_PROVIDERS: readonly ExternalJobProvider[] = Object.freeze([adzuna, jooble, remotive, arbeitnow]);

/** The providers that can answer right now: a credential or switch without an implementation registers nothing. */
export function configuredExternalJobProviders(env: ExternalJobsEnv): ExternalJobProvider[] {
  return EXTERNAL_JOB_PROVIDERS.filter((provider) => provider.configured(env));
}

// ── The search ────────────────────────────────────────────────────────────────────────────

/** The query as every provider and the cache key see it: bounded plain text, ISO country, no surprises. */
export function normalizeExternalJobQuery(input: Partial<ExternalJobQuery> & Record<string, unknown>): ExternalJobQuery {
  const country = typeof input.countryCode === "string" ? input.countryCode.trim().toUpperCase() : null;
  const limit = typeof input.limit === "number" && Number.isFinite(input.limit) ? Math.max(1, Math.min(MAX_RESULTS, Math.trunc(input.limit))) : 10;
  return {
    text: plainText(input.text, MAX_TEXT),
    countryCode: country && COUNTRY.test(country) ? country : null,
    city: plainText(input.city, 80),
    remote: typeof input.remote === "boolean" ? input.remote : undefined,
    limit,
  };
}

async function queryHash(query: ExternalJobQuery): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify([query.text, query.countryCode, query.city ?? null, query.remote ?? null, query.limit ?? null]));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest).slice(0, 12), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function isExternalJobs(value: unknown): value is ExternalJob[] {
  return Array.isArray(value) && value.every((item) =>
    item && typeof item === "object"
    && typeof (item as ExternalJob).id === "string"
    && typeof (item as ExternalJob).provider === "string"
    && typeof (item as ExternalJob).title === "string"
    && typeof (item as ExternalJob).url === "string" && (item as ExternalJob).url.startsWith("https://"));
}

export interface ExternalJobsOptions {
  fetchImpl?: typeof fetch;
  log?(event: string, details: Record<string, unknown>): void;
}

/**
 * Asks every configured provider, each through the cache, and merges what came back — newest
 * first, the limit applied to the whole. A provider's failure is reported, never hidden and never
 * filled in. The salary a board states is passed through; one it did not state stays null.
 */
export async function searchExternalJobs(env: ExternalJobsEnv, input: Partial<ExternalJobQuery> & Record<string, unknown>, options: ExternalJobsOptions = {}): Promise<ExternalJobsResult> {
  const providers = configuredExternalJobProviders(env);
  if (providers.length === 0) return { providers: [], jobs: [], errors: [], pending: true };
  const query = normalizeExternalJobQuery(input);
  const hash = await queryHash(query);
  const fetchImpl = options.fetchImpl ?? fetch;
  const errors: ExternalJobsResult["errors"] = [];
  const answered: string[] = [];

  const settled = await Promise.all(providers.map(async (provider) => {
    try {
      const jobs = await cacheGetOrSet<ExternalJob[]>(env, {
        key: cacheKeys.externalJobs(provider.id, hash),
        ttlSeconds: TTL.EXTERNAL_JOBS,
        resource: "external_jobs",
        validate: isExternalJobs,
        load: () => provider.search(query, env, fetchImpl),
      });
      answered.push(provider.id);
      return jobs;
    } catch (error) {
      // A coded reason only: a provider's own status (`adzuna_429`), a timeout, or "failed". The raw
      // message is never passed on — it could carry the request URL, and with it a credential.
      const message = error instanceof Error ? error.message : "";
      const reason = /^[a-z]+_\d{3}$/.test(message) ? message : error instanceof Error && error.name === "TimeoutError" ? "timeout" : "failed";
      errors.push({ provider: provider.id, reason });
      options.log?.("external_jobs_provider_failed", { provider: provider.id, reason });
      return [];
    }
  }));

  const jobs = settled.flat()
    .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
    .slice(0, query.limit ?? 10);
  return { providers: answered, jobs, errors, pending: false };
}
