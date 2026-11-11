/**
 * The search API: validation, planning, retrieval, hydration, ranking.
 *
 * THE DATABASE-LOAD CONTRACT, STATED ONCE
 * ---------------------------------------
 * One search request performs:
 *
 *   lexical strategy   0 retrieval calls  +  1 Supabase round trip  (search_query_v1)
 *   hybrid  strategy   1 retrieval call   +  1 Supabase round trip  (search_hydrate_v1)
 *
 * and NEVER more, whatever the result count. `executeSearch` returns a `roundTrips`
 * counter that is incremented at the single place a Supabase call is made, so the
 * guarantee is asserted by tests rather than promised by a comment
 * (worker/search/queryCount.test.ts).
 *
 * If you add a Supabase call to this file, you have broken the feature's central
 * requirement. Anything extra a result needs — an author, a counter, a block check, a
 * membership — belongs inside the existing hydration RPC's single statement.
 *
 * WHY THERE IS NO SERVER-SIDE RESULT CACHE ON THE LEXICAL PATH
 * ------------------------------------------------------------
 * This was evaluated and deliberately rejected. A search result set is per-viewer: it has
 * the caller's blocks and mutes applied, so it cannot use a global cache key, and this
 * codebase's rule is that a shared cache entry must be identical for every caller
 * permitted to read it (worker/cache/keys.ts).
 *
 * The half that IS viewer-independent is candidate retrieval. But on the lexical path
 * retrieval and hydration are the SAME database call, so splitting them to cache the first
 * half would cost an extra round trip on every miss to save one on a hit — strictly worse
 * than the one-call design. On the HYBRID path retrieval is already a separate network
 * call to a different service, so there it is cached (by hashed plan, never by raw query
 * text — search terms are personal data and must not become cache keys or log lines).
 */

import {
  isSearchEntityType,
  SEARCH_ENTITY_TYPES,
  type SearchEntityType,
} from './registry';
import {
  foldText,
  normalizeQuery,
  planQuery,
  SEARCH_MAX_QUERY_LENGTH,
  type QueryPlan,
} from './planner';
import {
  aiSearchAvailable,
  retrieveCandidates,
  type RetrievalEnv,
  type SearchCandidate,
} from './retrieval';
import {
  groupResults,
  rankResults,
  withoutSpecialistDuplicates,
  type HydratedResult,
  type PersonalizationContext,
  type RankedResult,
} from './ranking';

/** First page and every page: at most 10 light rows (owner hybrid-search MVP). */
export const SEARCH_DEFAULT_LIMIT = 10;
export const SEARCH_MAX_LIMIT = 10;
export const SEARCH_MIN_QUERY_LENGTH = 2;
export const SUGGEST_DEFAULT_LIMIT = 8;
export const SUGGEST_MAX_LIMIT = 10;
export const SEARCH_MAX_OFFSET = 500;
/** Bounded filter-value length — a filter is a city name, not a payload. */
const FILTER_MAX_LENGTH = 80;

export interface SearchValidationError {
  readonly error: string;
  readonly status: number;
}

export interface SearchRequestParams {
  readonly q: string;
  readonly types: SearchEntityType[] | undefined;
  readonly country: string | null;
  readonly city: string | null;
  readonly category: string | null;
  readonly limit: number;
  readonly offset: number;
}

function boundedFilter(raw: string | null): string | null {
  if (raw === null) return null;
  const value = raw.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!value) return null;
  if (value.length > FILTER_MAX_LENGTH) return null;
  return value;
}

/**
 * Cursor = base64url of `{"o":<offset>}`.
 *
 * Offset-based rather than a keyset cursor, and honestly so: retrieval is a bounded top-K
 * ranked set, which has no stable sort key to seek into. The ordering IS deterministic
 * (score, then registry weight, then type, then id — see ranking.ts), so pages do not
 * duplicate or skip within a stable index, and the offset is hard-capped so "cursor
 * manipulation" cannot turn into a deep scan.
 */
export function encodeCursor(offset: number): string | null {
  if (!Number.isInteger(offset) || offset <= 0) return null;
  return btoa(JSON.stringify({ o: offset })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeCursor(cursor: string | null): number {
  if (!cursor) return 0;
  if (cursor.length > 64) return 0;
  try {
    const padded = cursor.replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(atob(padded)) as { o?: unknown };
    const offset = Number(parsed?.o);
    if (!Number.isInteger(offset) || offset < 0) return 0;
    return Math.min(offset, SEARCH_MAX_OFFSET);
  } catch {
    return 0;
  }
}

/**
 * Every bound the API enforces, in one place.
 *
 * Unknown query parameters are ignored rather than rejected — a stray `utm_source` on a
 * shared search link must not 400. Malformed KNOWN parameters are rejected, because
 * silently substituting a default for a filter the caller asked for would show them a
 * result set they did not request.
 */
export function parseSearchParams(url: URL): SearchRequestParams | SearchValidationError {
  const rawQuery = url.searchParams.get('q') ?? '';
  const q = normalizeQuery(rawQuery);

  if (q.length < SEARCH_MIN_QUERY_LENGTH) {
    return { error: `Query must be at least ${SEARCH_MIN_QUERY_LENGTH} characters.`, status: 400 };
  }
  // Length is checked on the RAW input: normalizeQuery() truncates, and silently searching
  // a truncated version of a 5,000-character query is worse than saying it is too long.
  if (rawQuery.length > SEARCH_MAX_QUERY_LENGTH) {
    return { error: `Query must be at most ${SEARCH_MAX_QUERY_LENGTH} characters.`, status: 400 };
  }

  let types: SearchEntityType[] | undefined;
  const rawType = url.searchParams.get('type');
  if (rawType) {
    const requested = rawType.split(',').map((value) => value.trim()).filter(Boolean);
    if (requested.length === 0 || requested.length > SEARCH_ENTITY_TYPES.length) {
      return { error: 'Invalid type filter.', status: 400 };
    }
    // The registry is the allowlist. An unknown type is a client error, never a passthrough
    // — this is the boundary that keeps caller input out of the RPC's type array.
    for (const value of requested) {
      if (!isSearchEntityType(value)) return { error: `Unknown type: ${value.slice(0, 40)}`, status: 400 };
    }
    types = Array.from(new Set(requested as SearchEntityType[]));
  }

  const country = boundedFilter(url.searchParams.get('country'));
  const city = boundedFilter(url.searchParams.get('city'));
  const category = boundedFilter(url.searchParams.get('category'));
  for (const [name, raw] of [['country', url.searchParams.get('country')], ['city', url.searchParams.get('city')], ['category', url.searchParams.get('category')]] as const) {
    if (raw !== null && raw.trim() !== '' && boundedFilter(raw) === null) {
      return { error: `Invalid ${name} filter.`, status: 400 };
    }
  }

  const rawLimit = url.searchParams.get('limit');
  let limit = SEARCH_DEFAULT_LIMIT;
  if (rawLimit !== null) {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > SEARCH_MAX_LIMIT) {
      return { error: `limit must be an integer between 1 and ${SEARCH_MAX_LIMIT}.`, status: 400 };
    }
    limit = parsed;
  }

  return {
    q,
    types,
    country,
    city,
    category,
    limit,
    offset: decodeCursor(url.searchParams.get('cursor')),
  };
}

export function isValidationError(value: unknown): value is SearchValidationError {
  return Boolean(value) && typeof (value as SearchValidationError).error === 'string';
}

/**
 * Authorization-aware oversampling.
 *
 * Some candidates will be dropped by hydration — deleted since indexing, unpublished,
 * authored by someone the viewer blocked. So retrieve more than the page needs, ONCE, and
 * accept a short page rather than looping. There is deliberately no "fetch more and check
 * again" path anywhere in this file: that loop is how a search feature turns into a
 * database incident.
 */
export function candidateBudget(limit: number): number {
  return Math.min(100, Math.max(limit + 10, Math.ceil(limit * 1.8)));
}

export interface SearchDeps {
  /**
   * The ONE database entry point. Injected so tests can count calls; there is exactly one
   * implementation in production (worker/index.ts, via callUserRpc).
   */
  callRpc(fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: unknown }>;
}

export interface SearchOutcome {
  readonly results: RankedResult[];
  readonly groups: Array<{ group: string; results: RankedResult[] }>;
  readonly plan: QueryPlan;
  readonly nextCursor: string | null;
  /** Instrumentation. Asserted by tests — see the contract at the top of this file. */
  readonly roundTrips: number;
  readonly retrievalCalls: number;
  readonly strategy: 'hybrid' | 'lexical';
  readonly degraded: boolean;
}

function asHydratedArray(data: unknown): HydratedResult[] {
  if (!Array.isArray(data)) return [];
  return data.filter((row): row is HydratedResult =>
    Boolean(row) && typeof row === 'object' && isSearchEntityType((row as HydratedResult).type)
    && typeof (row as HydratedResult).id === 'string');
}

export async function executeSearch(
  params: SearchRequestParams,
  env: RetrievalEnv,
  deps: SearchDeps,
  personalization: PersonalizationContext | null = null,
): Promise<SearchOutcome> {
  const plan = planQuery(params.q, {
    aiSearchAvailable: aiSearchAvailable(env),
    requestedTypes: params.types,
  });

  const budget = candidateBudget(params.limit);
  let roundTrips = 0;
  let retrievalCalls = 0;
  let degraded = false;
  let strategy = plan.strategy;
  let hydrated: HydratedResult[] = [];

  if (strategy === 'hybrid') {
    retrievalCalls = 1;
    const retrieval = await retrieveCandidates(env, {
      query: plan.normalizedQuery,
      types: params.types,
      country: params.country ? foldText(params.country) : null,
      city: params.city ? foldText(params.city) : null,
      limit: budget,
    });

    if (!retrieval || retrieval.candidates.length === 0) {
      // Semantic retrieval unavailable or empty. Fall back to the lexical strategy, which
      // is ONE indexed query against ONE projection table — never a fan-out across the
      // source tables. A Cloudflare incident must not become a Supabase incident.
      degraded = retrieval === null;
      strategy = 'lexical';
    } else {
      // Offset pagination is not available through the index (top-K retrieval has no
      // stable seek key), so a paged hybrid request is served by slicing the one bounded
      // candidate set rather than by asking the index again.
      const candidates: SearchCandidate[] = retrieval.candidates.slice(params.offset, params.offset + budget);
      roundTrips += 1;
      const response = await deps.callRpc('search_hydrate_v1', { p_candidates: candidates });
      if (!response.ok) throw new Error(`search_hydrate_failed_${response.status}`);
      hydrated = asHydratedArray(response.data);
    }
  }

  if (strategy === 'lexical') {
    roundTrips += 1;
    const response = await deps.callRpc('search_query_v1', {
      p_query: plan.normalizedQuery,
      p_types: params.types ?? null,
      p_country: params.country,
      p_city: params.city,
      p_category: params.category,
      p_type_weights: plan.typeWeights,
      p_limit: budget,
      p_offset: params.offset,
    });
    if (!response.ok) throw new Error(`search_query_failed_${response.status}`);
    hydrated = asHydratedArray(response.data);
  }

  const ranked = rankResults(withoutSpecialistDuplicates(hydrated), plan, personalization);
  const page = ranked.slice(0, params.limit);

  // A next cursor is offered only when the retrieval tier actually filled its budget — the
  // hydrated count, before a specialist's duplicate row is folded away, is what says so.
  // Offering one on a short page invites a pointless extra request that returns nothing.
  const nextOffset = params.offset + budget;
  const hasMore = hydrated.length >= budget && nextOffset < SEARCH_MAX_OFFSET;

  return {
    results: page,
    groups: groupResults(page, plan),
    plan,
    nextCursor: hasMore ? encodeCursor(nextOffset) : null,
    roundTrips,
    retrievalCalls,
    strategy,
    degraded,
  };
}

/** The normalized wire contract. Nothing private, nothing internal, nothing unbounded. */
export interface SearchResultPayload {
  id: string;
  type: SearchEntityType;
  title: string;
  description?: string;
  thumbnail?: string;
  link: string;
  location?: string;
  category?: string;
  author?: { id: string; name: string; avatar?: string };
  metrics?: Record<string, number>;
  meta?: Record<string, unknown>;
  relevanceScore: number;
  createdAt?: string;
}

function compactMetrics(metrics: Record<string, number | null> | null): Record<string, number> | undefined {
  if (!metrics) return undefined;
  const output: Record<string, number> = {};
  for (const [key, value] of Object.entries(metrics)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) output[key] = value;
  }
  return Object.keys(output).length > 0 ? output : undefined;
}

export function toPayload(result: RankedResult): SearchResultPayload {
  const payload: SearchResultPayload = {
    id: result.id,
    type: result.type,
    title: result.title ?? '',
    link: result.link,
    relevanceScore: result.score,
  };
  if (result.description) payload.description = result.description;
  if (result.thumbnail) payload.thumbnail = result.thumbnail;
  if (result.location) payload.location = result.location;
  if (result.category) payload.category = result.category;
  if (result.createdAt) payload.createdAt = result.createdAt;
  if (result.author?.id) {
    payload.author = {
      id: result.author.id,
      name: result.author.name ?? '',
      ...(result.author.avatar ? { avatar: result.author.avatar } : {}),
    };
  }
  const metrics = compactMetrics(result.metrics);
  if (metrics) payload.metrics = metrics;
  if (result.meta && Object.keys(result.meta).length > 0) payload.meta = result.meta;
  return payload;
}

/** Autocomplete parameter bounds. Tighter than full search, because it runs while typing. */
export function parseSuggestParams(url: URL): { q: string; types?: SearchEntityType[]; limit: number } | SearchValidationError {
  const raw = url.searchParams.get('q') ?? '';
  const q = normalizeQuery(raw);
  if (q.length < SEARCH_MIN_QUERY_LENGTH) {
    return { error: `Query must be at least ${SEARCH_MIN_QUERY_LENGTH} characters.`, status: 400 };
  }
  if (raw.length > 80) return { error: 'Query must be at most 80 characters.', status: 400 };

  let types: SearchEntityType[] | undefined;
  const rawType = url.searchParams.get('type');
  if (rawType) {
    const requested = rawType.split(',').map((value) => value.trim()).filter(Boolean);
    for (const value of requested) {
      if (!isSearchEntityType(value)) return { error: `Unknown type: ${value.slice(0, 40)}`, status: 400 };
    }
    if (requested.length > 0) types = Array.from(new Set(requested as SearchEntityType[]));
  }

  const rawLimit = url.searchParams.get('limit');
  let limit = SUGGEST_DEFAULT_LIMIT;
  if (rawLimit !== null) {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > SUGGEST_MAX_LIMIT) {
      return { error: `limit must be an integer between 1 and ${SUGGEST_MAX_LIMIT}.`, status: 400 };
    }
    limit = parsed;
  }
  return { q, types, limit };
}
