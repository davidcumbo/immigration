/**
 * The indexing pipeline: Postgres projection -> R2 documents -> Cloudflare AI Search.
 *
 * WHY A CRON-DRAINED OUTBOX AND NOT A QUEUE
 * -----------------------------------------
 * This project already has two Cloudflare Queues, and the obvious move would be a third.
 * It would not work, and the reason is architectural rather than a preference:
 *
 *   THE WORKER IS NOT ON THE WRITE PATH FOR MOST CONTENT.
 *
 * 311 of this app's database calls go browser -> Supabase PostgREST directly; only a
 * handful of mutations pass through the Worker. A queue producer can only publish from
 * code that runs, so a queue would silently miss every post, job, listing, profile edit
 * and moderation decision that never touches the Worker — which is nearly all of them.
 *
 * So the durable record of "this document needs indexing" lives where the write actually
 * happens: in Postgres. `search_documents.doc_version` vs `indexed_version` IS the outbox
 * — no second table, no second source of truth, and it is written inside the same
 * transaction as the content change (see the registry triggers in part 1). A Cloudflare
 * Cron Trigger drains it.
 *
 * The user-facing write NEVER waits for any of this. A post is saved, its projection row
 * is updated transactionally, and indexing happens later, out of band.
 *
 * IDEMPOTENCY, ORDERING AND TOMBSTONES
 * ------------------------------------
 * Every document carries a monotonic `doc_version`. The drain claims rows, writes R2
 * objects, then acknowledges with the version it wrote. The acknowledgement only advances
 * `indexed_version` if the row has not changed underneath — so a duplicated or out-of-order
 * run can never mark a newer document as indexed, and a re-run is a no-op rather than a
 * corruption. Deletions are tombstones: the projection row survives its source row
 * precisely so the R2 object can be removed, and only then is the row hard-deleted.
 *
 * CREDENTIALS
 * -----------
 * This is the INDEXING path, and it is the only part of the feature that uses a
 * service-role credential — indexing must see rows without a user session. It is
 * separated from the QUERY path by construction: the query path uses the anon key plus the
 * caller's JWT and never touches this module. If SUPABASE_SERVICE_ROLE_KEY is absent, the
 * drain reports itself disabled and does nothing; search keeps working on the lexical
 * strategy. Nothing here is ever reachable from a browser.
 */

import { SEARCH_DOC_PREFIX } from './retrieval';
import type { SearchEntityType } from './registry';

export interface SearchIndexerEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SEARCH_INDEX?: R2Bucket;
  SEARCH_AI_ENABLED?: string;
}

/** One document as the database hands it over. Mirrors search_index_pending()'s projection. */
export interface PendingSearchDocument {
  entity_type: SearchEntityType;
  entity_id: string;
  doc_version: number;
  deleted: boolean;
  title?: string | null;
  summary?: string | null;
  search_text?: string | null;
  category?: string | null;
  country?: string | null;
  city?: string | null;
  language?: string | null;
  visibility?: string | null;
  updated_at?: string | null;
}

export interface DrainResult {
  readonly enabled: boolean;
  readonly claimed: number;
  readonly written: number;
  readonly removed: number;
  readonly failed: number;
  readonly acknowledged: number;
  readonly reason?: string;
}

/** One drain handles at most this many documents, so a cron tick has a bounded cost. */
export const INDEX_BATCH_SIZE = 100;

export function indexerEnabled(env: SearchIndexerEnv): boolean {
  return Boolean(env.SUPABASE_SERVICE_ROLE_KEY) && Boolean(env.SEARCH_INDEX) && env.SEARCH_AI_ENABLED !== 'false';
}

export function documentKey(type: SearchEntityType, id: string): string {
  return `${SEARCH_DOC_PREFIX}${type}/${id}.md`;
}

/**
 * The indexed document body.
 *
 * Markdown, because that is what AI Search chunks and embeds natively. Only DISCOVERY
 * text goes in — title, summary, and the same accent-folded haystack the projection
 * already assembled. No identifiers beyond the key, no owner id, no contact details, no
 * status, no counters, no moderation notes. Everything a result actually displays is
 * fetched live from Postgres at hydration time, so there is nothing to gain by copying it
 * here and a great deal to lose.
 */
export function buildDocumentBody(doc: PendingSearchDocument): string {
  const lines = [`# ${doc.title ?? ''}`.trim()];
  if (doc.summary) lines.push('', doc.summary);
  const facets = [doc.category, doc.city, doc.country].filter(Boolean);
  if (facets.length > 0) lines.push('', facets.join(' · '));
  if (doc.search_text) lines.push('', doc.search_text);
  return lines.join('\n').slice(0, 20_000);
}

/**
 * Custom metadata. AI Search allows FIVE custom fields per instance and filters on only
 * the first 64 UTF-8 bytes of a string, so each one has to earn its slot:
 *
 *   country, city, category, language  -> the four real discovery filters
 *   visibility                         -> a defence-in-depth marker, never the authority
 *
 * Entity TYPE and entity ID are deliberately NOT here: they live in the object key, where
 * the built-in `folder` and `filename` attributes make them filterable for free.
 *
 * `visibility` is written as a filterable marker so a misconfigured query cannot retrieve
 * non-public documents — but it is not trusted. The index can be stale; hydration
 * re-checks everything against the live row under the caller's RLS.
 */
export function buildDocumentMetadata(doc: PendingSearchDocument): Record<string, string> {
  const metadata: Record<string, string> = { visibility: doc.visibility === 'internal' ? 'internal' : 'public' };
  const put = (key: string, value: string | null | undefined) => {
    if (!value) return;
    // 64 UTF-8 bytes is the filterable prefix; storing more would silently not be matchable.
    const trimmed = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().slice(0, 60);
    if (trimmed) metadata[key] = trimmed;
  };
  put('country', doc.country);
  put('city', doc.city);
  put('category', doc.category);
  put('language', doc.language);
  return metadata;
}

async function serviceRoleRpc(
  env: SearchIndexerEnv,
  fn: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: env.SUPABASE_SERVICE_ROLE_KEY as string,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY as string}`,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${fn}_${response.status}`);
  return response.json();
}

/**
 * One drain pass. Safe to run concurrently with itself: acknowledgement is version-pinned,
 * so two overlapping runs converge rather than corrupt.
 */
export async function drainSearchIndex(env: SearchIndexerEnv): Promise<DrainResult> {
  if (!indexerEnabled(env)) {
    return {
      enabled: false,
      claimed: 0, written: 0, removed: 0, failed: 0, acknowledged: 0,
      reason: !env.SUPABASE_SERVICE_ROLE_KEY ? 'no_service_role_key'
        : !env.SEARCH_INDEX ? 'no_index_bucket' : 'disabled',
    };
  }

  const bucket = env.SEARCH_INDEX as R2Bucket;
  let pending: PendingSearchDocument[];
  try {
    const raw = await serviceRoleRpc(env, 'search_index_pending', { p_limit: INDEX_BATCH_SIZE });
    pending = Array.isArray(raw) ? (raw as PendingSearchDocument[]) : [];
  } catch (error) {
    console.log(JSON.stringify({ msg: 'search_index_claim_failed', error: (error as Error)?.message }));
    return { enabled: true, claimed: 0, written: 0, removed: 0, failed: 1, acknowledged: 0, reason: 'claim_failed' };
  }

  if (pending.length === 0) {
    return { enabled: true, claimed: 0, written: 0, removed: 0, failed: 0, acknowledged: 0 };
  }

  let written = 0;
  let removed = 0;
  let failed = 0;
  const done: Array<{ t: string; id: string; v: number; deleted: boolean }> = [];

  for (const doc of pending) {
    const key = documentKey(doc.entity_type, doc.entity_id);
    try {
      if (doc.deleted) {
        await bucket.delete(key);
        removed += 1;
      } else {
        await bucket.put(key, buildDocumentBody(doc), {
          httpMetadata: { contentType: 'text/markdown; charset=utf-8' },
          customMetadata: buildDocumentMetadata(doc),
        });
        written += 1;
      }
      done.push({ t: doc.entity_type, id: doc.entity_id, v: doc.doc_version, deleted: doc.deleted });
    } catch (error) {
      // One bad document must not abandon the rest of the batch. It stays unacknowledged,
      // so the next drain retries it — the version pin makes that retry safe.
      failed += 1;
      console.log(JSON.stringify({
        msg: 'search_index_document_failed',
        entity_type: doc.entity_type,
        error: (error as Error)?.message,
      }));
    }
  }

  let acknowledged = 0;
  if (done.length > 0) {
    try {
      const ackResult = await serviceRoleRpc(env, 'search_index_ack', { p_done: done });
      acknowledged = typeof ackResult === 'number' ? ackResult : done.length;
    } catch (error) {
      // The R2 writes already happened and are idempotent, so a failed acknowledgement
      // only means the next drain redoes them. That is the correct trade: re-indexing is
      // cheap, losing a deletion is not.
      console.log(JSON.stringify({ msg: 'search_index_ack_failed', error: (error as Error)?.message }));
    }
  }

  console.log(JSON.stringify({
    msg: 'search_index_drain',
    claimed: pending.length, written, removed, failed, acknowledged,
  }));

  return { enabled: true, claimed: pending.length, written, removed, failed, acknowledged };
}
