/**
 * THE DATABASE-LOAD REGRESSION TEST.
 *
 * This is the test the whole feature exists to make passable. It proves, by counting, that
 * a search request makes a FIXED number of Supabase round trips that does not grow with:
 *
 *   - the number of results
 *   - the number of distinct content types in the results
 *   - the number of distinct authors in the results
 *   - the requested page size
 *
 * If someone later adds a per-result lookup, a per-type query, a separate author fetch, a
 * separate block check or a "fetch more and re-check" loop, these assertions fail. That is
 * the point: the guarantee is enforced here, not promised in a comment.
 *
 * The counter is incremented inside executeSearch at the one place a database call is made,
 * and the fake below records every call it receives — so a second call site would be caught
 * even if it forgot to increment the counter.
 */

import { describe, expect, it, vi } from 'vitest';
import { executeSearch, candidateBudget, type SearchRequestParams } from './api';
import { SEARCH_ENTITY_TYPES, type SearchEntityType } from './registry';
import type { RetrievalEnv } from './retrieval';

interface RecordedCall { fn: string; args: Record<string, unknown> }

function makeDeps(rows: unknown[]) {
  const calls: RecordedCall[] = [];
  return {
    calls,
    deps: {
      callRpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args });
        return { ok: true, status: 200, data: rows };
      },
    },
  };
}

/** Builds N hydrated rows spread across every content type and N distinct authors. */
function buildRows(count: number): unknown[] {
  return Array.from({ length: count }, (_, index) => {
    const type = SEARCH_ENTITY_TYPES[index % SEARCH_ENTITY_TYPES.length] as SearchEntityType;
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    return {
      type,
      id,
      title: `Result ${index}`,
      description: 'x',
      thumbnail: null,
      link: `/x/${id}`,
      location: 'Porto, Portugal',
      category: null,
      createdAt: new Date().toISOString(),
      relevance: 10 - index * 0.01,
      metrics: { likes: index, comments: index },
      meta: {},
      // A DISTINCT author per row: if authors were resolved one-by-one this is where the
      // call count would explode.
      author: { id: `11111111-0000-4000-8000-${String(index).padStart(12, '0')}`, name: `Author ${index}`, avatar: null },
    };
  });
}

const baseParams: SearchRequestParams = {
  q: 'trabalho como cozinheiro em chaves',
  types: undefined,
  country: null,
  city: null,
  category: null,
  limit: 20,
  offset: 0,
};

const noAiEnv: RetrievalEnv = {};

describe('search database load', () => {
  it('makes exactly ONE Supabase round trip for a broad 20-result search', async () => {
    const { calls, deps } = makeDeps(buildRows(40));
    const outcome = await executeSearch(baseParams, noAiEnv, deps);

    expect(outcome.roundTrips).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe('search_query_v1');
    expect(outcome.results).toHaveLength(20);
  });

  it('does not add a round trip as the result count grows', async () => {
    const counts = [1, 5, 20, 50, 100];
    for (const count of counts) {
      const { calls, deps } = makeDeps(buildRows(count));
      const outcome = await executeSearch({ ...baseParams, limit: 50 }, noAiEnv, deps);
      expect(calls.length, `result count ${count}`).toBe(1);
      expect(outcome.roundTrips, `result count ${count}`).toBe(1);
    }
  });

  it('does not add a round trip per content type', async () => {
    // 15 rows = one of every registered content type.
    const { calls, deps } = makeDeps(buildRows(SEARCH_ENTITY_TYPES.length));
    const outcome = await executeSearch(baseParams, noAiEnv, deps);

    const typesReturned = new Set(outcome.results.map((result) => result.type));
    expect(typesReturned.size).toBeGreaterThan(5);
    expect(calls).toHaveLength(1);
  });

  it('does not add a round trip per author', async () => {
    const rows = buildRows(30);
    const authors = new Set(rows.map((row) => (row as { author: { id: string } }).author.id));
    expect(authors.size).toBe(30); // 30 distinct authors...

    const { calls, deps } = makeDeps(rows);
    await executeSearch(baseParams, noAiEnv, deps);
    expect(calls).toHaveLength(1); // ...and still one call.
  });

  it("folds a specialist's duplicate profile row inside the one round trip — no lookup, no second query", async () => {
    // buildRows: index 3 is a `business` row whose author is this owner. Their profile row
    // comes back from the same hydration call and is dropped before ranking, in memory.
    const owner = '11111111-0000-4000-8000-000000000003';
    const rows = buildRows(10);
    const duplicate = { ...(rows[0] as Record<string, unknown>), type: 'profile', id: owner, title: 'The same person' };
    const { calls, deps } = makeDeps([...rows, duplicate]);

    const outcome = await executeSearch(baseParams, noAiEnv, deps);

    expect(calls).toHaveLength(1);
    expect(outcome.results.some((r) => r.type === 'profile' && r.id === owner)).toBe(false);
    expect(outcome.results.some((r) => r.type === 'business' && r.author?.id === owner)).toBe(true);
  });

  it('never issues a second query to backfill an under-filled page', async () => {
    // Authorization removed almost everything: 2 rows survived for a 20-result request.
    // The correct behaviour is a short page, NOT a re-query loop.
    const { calls, deps } = makeDeps(buildRows(2));
    const outcome = await executeSearch(baseParams, noAiEnv, deps);

    expect(calls).toHaveLength(1);
    expect(outcome.results).toHaveLength(2);
    expect(outcome.nextCursor).toBeNull();
  });

  it('oversamples once, within a hard bound', () => {
    expect(candidateBudget(20)).toBe(36);
    expect(candidateBudget(1)).toBe(11);
    // Bounded: a caller asking for the maximum page cannot make retrieval unbounded.
    expect(candidateBudget(50)).toBe(90);
    expect(candidateBudget(1000)).toBe(100);
  });

  it('hybrid search is exactly 1 retrieval call + 1 Supabase round trip', async () => {
    const aiEnv: RetrievalEnv = {
      AI_SEARCH: {
        search: vi.fn(async () => ({
          chunks: Array.from({ length: 30 }, (_, index) => ({
            score: 0.9 - index * 0.01,
            item: { key: `search/v1/job/00000000-0000-4000-8000-${String(index).padStart(12, '0')}.md` },
          })),
        })),
      },
    };
    const { calls, deps } = makeDeps(buildRows(30));

    const outcome = await executeSearch(
      { ...baseParams, q: 'onde posso encontrar trabalho de cozinha na zona norte' },
      aiEnv,
      deps,
    );

    expect(outcome.strategy).toBe('hybrid');
    expect(outcome.retrievalCalls).toBe(1);
    expect(outcome.roundTrips).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe('search_hydrate_v1');
    expect(aiEnv.AI_SEARCH!.search).toHaveBeenCalledTimes(1);
  });

  it('an AI Search outage falls back to ONE lexical query, never a table fan-out', async () => {
    const aiEnv: RetrievalEnv = {
      AI_SEARCH: { search: vi.fn(async () => { throw new Error('upstream exploded'); }) },
    };
    const { calls, deps } = makeDeps(buildRows(20));

    const outcome = await executeSearch(
      { ...baseParams, q: 'onde posso encontrar trabalho de cozinha na zona norte' },
      aiEnv,
      deps,
    );

    expect(outcome.degraded).toBe(true);
    expect(outcome.strategy).toBe('lexical');
    // THE CRITICAL ASSERTION: a Cloudflare outage must not become a Supabase incident.
    expect(outcome.roundTrips).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].fn).toBe('search_query_v1');
  });

  it('passes candidate references, not content, into hydration', async () => {
    const aiEnv: RetrievalEnv = {
      AI_SEARCH: {
        search: async () => ({
          chunks: [{
            score: 0.8,
            item: {
              key: 'search/v1/job/00000000-0000-4000-8000-000000000000.md',
              metadata: { country: 'portugal' },
            },
          }],
        }),
      },
    };
    const { calls, deps } = makeDeps(buildRows(1));
    await executeSearch({ ...baseParams, q: 'quero encontrar trabalho de cozinha no norte' }, aiEnv, deps);

    const candidates = calls[0].args.p_candidates as Array<Record<string, unknown>>;
    expect(candidates).toHaveLength(1);
    // Exactly three keys: type, id, score. No text from the index reaches the database,
    // and nothing the index says about the record is treated as authoritative.
    expect(Object.keys(candidates[0]).sort()).toEqual(['id', 's', 't']);
  });
});
