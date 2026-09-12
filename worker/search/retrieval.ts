/**
 * Cloudflare AI Search adapter — the semantic/hybrid candidate-retrieval tier.
 *
 * WHAT THIS LAYER IS ALLOWED TO PRODUCE
 * -------------------------------------
 * Candidate REFERENCES and relevance scores. Nothing else. The text AI Search holds is a
 * copy, written by the indexer from the search projection, and it is stale the moment the
 * source row changes. So this module deliberately throws away every field of a match
 * except the entity type, the entity id and the score — even though the index also returns
 * the indexed text. Anything a user actually sees comes from `search_hydrate_v1`, under
 * their own RLS, from the live row.
 *
 * That is the rule the whole design rests on: THE INDEX IS NOT THE AUTHORITY. It cannot be
 * the authority for visibility, deletion, ownership, privacy, membership or engagement,
 * because it is a cache of a projection of the truth.
 *
 * IDENTITY LIVES IN THE OBJECT KEY, NOT IN METADATA
 * -------------------------------------------------
 * AI Search allows a maximum of FIVE custom metadata fields per instance, and only the
 * first 64 UTF-8 bytes of a string field are filterable. Spending two of those five slots
 * on "entity type" and "entity id" would be wasteful, because the built-in `folder` and
 * `filename` attributes already carry exactly that, for free and filterably:
 *
 *   search/v1/<entity_type>/<entity_id>.md
 *   └─ folder ──────────────┘ └ filename ┘
 *
 * So type filtering is a `folder` filter, identity is parsed from `item.key`, and all five
 * custom slots stay available for the discovery dimensions that actually need them
 * (country, city, category, language, visibility). See worker/search/indexer.ts.
 *
 * FAIL SOFT, NEVER FAIL OVER INTO THE DATABASE
 * --------------------------------------------
 * If AI Search is slow, erroring or unconfigured, this returns null and the caller falls
 * back to the LEXICAL strategy — which is ONE indexed query against ONE projection table.
 * It must never fall back to querying the source tables, because a Cloudflare incident
 * would then become a Supabase incident. That is the single most important property here.
 */

import { isSearchEntityType, type SearchEntityType } from './registry';

/** A candidate reference. Deliberately tiny — this is all that crosses into hydration. */
export interface SearchCandidate {
  /** `t` and `id` are the shape search_hydrate_v1(jsonb) expects. Do not rename. */
  readonly t: SearchEntityType;
  readonly id: string;
  /** Retrieval score, normalized to 0..~10 to sit alongside the lexical tier's scale. */
  readonly s: number;
}

/** The subset of the AI Search binding this Worker uses. */
export interface AiSearchInstance {
  search(input: {
    query: string;
    ai_search_options?: {
      retrieval_type?: 'vector' | 'keyword' | 'hybrid';
      match_threshold?: number;
      max_num_results?: number;
      filters?: unknown;
      fusion_method?: 'rrf' | 'max';
      keyword_match_mode?: 'and' | 'or';
      reranking?: { enabled: boolean };
      query_rewrite?: { enabled: boolean };
    };
  }): Promise<AiSearchResponse>;
}

export interface AiSearchResponse {
  search_query?: string;
  chunks?: Array<{
    id?: string;
    score?: number;
    item?: { key?: string; metadata?: Record<string, unknown> };
  }>;
}

export interface RetrievalEnv {
  AI_SEARCH?: AiSearchInstance;
  /** Kill switch: the string "false" disables the semantic tier without a code deploy. */
  SEARCH_AI_ENABLED?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** AI Search caps max_num_results at 50; oversampling is bounded by that, not by us. */
export const AI_SEARCH_MAX_RESULTS = 50;
const AI_SEARCH_TIMEOUT_MS = 2_500;

export const SEARCH_DOC_PREFIX = 'search/v1/';

export function aiSearchAvailable(env: RetrievalEnv): boolean {
  return Boolean(env.AI_SEARCH) && env.SEARCH_AI_ENABLED !== 'false';
}

/**
 * `search/v1/job/2b0f….md` -> { t: 'job', id: '2b0f…' }
 *
 * Returns null for anything that is not a document this platform wrote: an unknown type, a
 * malformed id, a key from another prefix. A retrieval layer is untrusted input like any
 * other — a candidate reference that does not parse is dropped, never guessed at.
 */
export function parseDocumentKey(key: string | undefined): { t: SearchEntityType; id: string } | null {
  if (!key || !key.startsWith(SEARCH_DOC_PREFIX)) return null;
  const rest = key.slice(SEARCH_DOC_PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const type = rest.slice(0, slash);
  const id = rest.slice(slash + 1).replace(/\.md$/i, '');
  if (!isSearchEntityType(type) || !UUID_RE.test(id)) return null;
  return { t: type, id };
}

/**
 * Builds the metadata filter. `folder` is a built-in attribute, so restricting to a set of
 * entity types costs no custom metadata slot.
 */
function buildFilters(types: readonly SearchEntityType[] | undefined, country: string | null, city: string | null) {
  const clauses: Array<Record<string, unknown>> = [];

  if (types && types.length > 0 && types.length < 15) {
    clauses.push({
      type: 'or',
      filters: types.map((type) => ({
        type: 'eq',
        key: 'folder',
        value: `${SEARCH_DOC_PREFIX}${type}/`,
      })),
    });
  }
  // Both are indexed as custom metadata by the indexer, already accent-folded there so the
  // comparison here does not depend on how the caller typed it.
  if (country) clauses.push({ type: 'eq', key: 'country', value: country });
  if (city) clauses.push({ type: 'eq', key: 'city', value: city });

  if (clauses.length === 0) return undefined;
  if (clauses.length === 1) return clauses[0];
  return { type: 'and', filters: clauses };
}

export interface RetrieveOptions {
  readonly query: string;
  readonly types?: readonly SearchEntityType[];
  readonly country?: string | null;
  readonly city?: string | null;
  readonly limit: number;
}

export interface RetrievalOutcome {
  readonly candidates: SearchCandidate[];
  readonly latencyMs: number;
  readonly retrievedCount: number;
}

/**
 * One AI Search call. Returns null on ANY failure so the caller degrades to lexical.
 *
 * Note the timeout: a search request that waits four seconds for semantic retrieval has
 * already failed the user, and the lexical path answers the same query in milliseconds.
 */
export async function retrieveCandidates(
  env: RetrievalEnv,
  options: RetrieveOptions,
): Promise<RetrievalOutcome | null> {
  if (!aiSearchAvailable(env) || !env.AI_SEARCH) return null;

  const startedAt = Date.now();
  try {
    const response = await Promise.race([
      env.AI_SEARCH.search({
        query: options.query,
        ai_search_options: {
          // Hybrid, not vector-only: names, cities, company names, acronyms and product
          // models are exactly what BM25 gets right and embeddings blur. Reciprocal rank
          // fusion keeps one tier from swamping the other.
          retrieval_type: 'hybrid',
          fusion_method: 'rrf',
          keyword_match_mode: 'or',
          max_num_results: Math.min(AI_SEARCH_MAX_RESULTS, Math.max(1, options.limit)),
          match_threshold: 0.3,
          filters: buildFilters(options.types, options.country ?? null, options.city ?? null),
          // Both deliberately OFF. Reranking adds a second model pass and latency for a
          // set that one database call is about to re-rank anyway; query rewriting makes
          // results non-reproducible, which makes an authorization regression untestable.
          reranking: { enabled: false },
          query_rewrite: { enabled: false },
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('ai_search_timeout')), AI_SEARCH_TIMEOUT_MS),
      ),
    ]);

    const chunks = Array.isArray(response?.chunks) ? response.chunks : [];
    const seen = new Set<string>();
    const candidates: SearchCandidate[] = [];

    for (const chunk of chunks) {
      const reference = parseDocumentKey(chunk?.item?.key);
      if (!reference) continue;
      // A document is chunked, so the same entity can appear several times. Keep the best
      // scoring chunk per entity — otherwise one long post would crowd out the page.
      const dedupeKey = `${reference.t}:${reference.id}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const rawScore = typeof chunk.score === 'number' && Number.isFinite(chunk.score) ? chunk.score : 0;
      candidates.push({
        t: reference.t,
        id: reference.id,
        // AI Search scores are 0..1. Scaled to the same order of magnitude as the lexical
        // tier's scores so downstream ranking weights mean the same thing in both paths.
        s: Math.round(Math.min(1, Math.max(0, rawScore)) * 8 * 1e5) / 1e5,
      });
    }

    return { candidates, latencyMs: Date.now() - startedAt, retrievedCount: chunks.length };
  } catch (error) {
    // Logged without the query text: a search term can contain personal information, and
    // this platform's logging policy keeps raw terms out of the log pipeline.
    console.log(JSON.stringify({
      msg: 'search_retrieval_error',
      reason: (error as Error)?.message === 'ai_search_timeout' ? 'timeout' : 'error',
      latency_ms: Date.now() - startedAt,
    }));
    return null;
  }
}
