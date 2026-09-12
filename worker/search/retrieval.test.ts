import { describe, expect, it, vi } from 'vitest';
import {
  aiSearchAvailable,
  parseDocumentKey,
  retrieveCandidates,
  SEARCH_DOC_PREFIX,
  type RetrievalEnv,
} from './retrieval';

const VALID_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

describe('document key parsing', () => {
  it('extracts type and id from a well-formed key', () => {
    expect(parseDocumentKey(`${SEARCH_DOC_PREFIX}job/${VALID_ID}.md`))
      .toEqual({ t: 'job', id: VALID_ID });
  });

  it('accepts a key without the extension', () => {
    expect(parseDocumentKey(`${SEARCH_DOC_PREFIX}profile/${VALID_ID}`))
      .toEqual({ t: 'profile', id: VALID_ID });
  });

  it.each([
    [undefined, 'undefined'],
    ['', 'empty'],
    [`other/prefix/job/${VALID_ID}.md`, 'foreign prefix'],
    [`${SEARCH_DOC_PREFIX}job/not-a-uuid.md`, 'malformed id'],
    [`${SEARCH_DOC_PREFIX}users/${VALID_ID}.md`, 'unregistered type'],
    [`${SEARCH_DOC_PREFIX}${VALID_ID}.md`, 'missing type segment'],
    [`${SEARCH_DOC_PREFIX}/${VALID_ID}.md`, 'empty type segment'],
  ])('rejects %s (%s)', (key) => {
    expect(parseDocumentKey(key as string | undefined)).toBeNull();
  });
});

describe('availability and kill switch', () => {
  it('is unavailable without the binding', () => {
    expect(aiSearchAvailable({})).toBe(false);
  });

  it('honours the kill switch without a code change', () => {
    const env: RetrievalEnv = { AI_SEARCH: { search: async () => ({}) }, SEARCH_AI_ENABLED: 'false' };
    expect(aiSearchAvailable(env)).toBe(false);
  });

  it('is available with the binding and no kill switch', () => {
    expect(aiSearchAvailable({ AI_SEARCH: { search: async () => ({}) } })).toBe(true);
  });
});

describe('candidate retrieval', () => {
  it('returns candidate references only — never indexed content', async () => {
    const env: RetrievalEnv = {
      AI_SEARCH: {
        search: async () => ({
          chunks: [{
            id: 'chunk-1',
            score: 0.75,
            text: 'SECRET INDEXED TEXT THAT MUST NOT ESCAPE',
            item: { key: `${SEARCH_DOC_PREFIX}job/${VALID_ID}.md`, metadata: { country: 'portugal' } },
          }],
        } as never),
      },
    };

    const outcome = await retrieveCandidates(env, { query: 'cozinheiro', limit: 10 });
    expect(outcome).not.toBeNull();
    expect(outcome!.candidates).toHaveLength(1);
    // Exactly three keys. The index's copy of the text is discarded at this boundary —
    // everything a user sees comes from the live row during hydration.
    expect(Object.keys(outcome!.candidates[0]).sort()).toEqual(['id', 's', 't']);
    expect(JSON.stringify(outcome!.candidates)).not.toContain('SECRET');
  });

  it('keeps only the best-scoring chunk per entity', async () => {
    const env: RetrievalEnv = {
      AI_SEARCH: {
        search: async () => ({
          chunks: [
            { score: 0.9, item: { key: `${SEARCH_DOC_PREFIX}post/${VALID_ID}.md` } },
            { score: 0.4, item: { key: `${SEARCH_DOC_PREFIX}post/${VALID_ID}.md` } },
            { score: 0.3, item: { key: `${SEARCH_DOC_PREFIX}post/${VALID_ID}.md` } },
          ],
        }),
      },
    };
    // A long document is chunked; without de-duplication one post would fill the page.
    const outcome = await retrieveCandidates(env, { query: 'x', limit: 10 });
    expect(outcome!.candidates).toHaveLength(1);
    expect(outcome!.candidates[0].s).toBeCloseTo(7.2, 5);
  });

  it('drops unparseable candidates instead of guessing', async () => {
    const env: RetrievalEnv = {
      AI_SEARCH: {
        search: async () => ({
          chunks: [
            { score: 0.9, item: { key: `${SEARCH_DOC_PREFIX}job/${VALID_ID}.md` } },
            { score: 0.8, item: { key: 'totally/unrelated/object.md' } },
            { score: 0.7, item: {} },
            { score: 0.6 },
          ],
        }),
      },
    };
    const outcome = await retrieveCandidates(env, { query: 'x', limit: 10 });
    expect(outcome!.candidates).toHaveLength(1);
  });

  it('returns null on failure so the caller degrades to lexical', async () => {
    const env: RetrievalEnv = { AI_SEARCH: { search: async () => { throw new Error('boom'); } } };
    expect(await retrieveCandidates(env, { query: 'x', limit: 10 })).toBeNull();
  });

  it('returns null when the binding is absent', async () => {
    expect(await retrieveCandidates({}, { query: 'x', limit: 10 })).toBeNull();
  });

  it('uses hybrid retrieval, not vector-only', async () => {
    const search = vi.fn(async () => ({ chunks: [] }));
    await retrieveCandidates({ AI_SEARCH: { search } }, { query: 'x', limit: 10 });
    const options = search.mock.calls[0][0].ai_search_options;
    // Lexical matching is what gets names, cities and product models right.
    expect(options.retrieval_type).toBe('hybrid');
    expect(options.fusion_method).toBe('rrf');
    // Deterministic: a rewritten query makes an authorization regression untestable.
    expect(options.query_rewrite).toEqual({ enabled: false });
  });

  it('filters by entity type using the built-in folder attribute', async () => {
    const search = vi.fn(async () => ({ chunks: [] }));
    await retrieveCandidates({ AI_SEARCH: { search } }, { query: 'x', types: ['job', 'service'], limit: 10 });
    const filters = JSON.stringify(search.mock.calls[0][0].ai_search_options.filters);
    // `folder` is built-in, so type filtering costs none of the five custom metadata slots.
    expect(filters).toContain('folder');
    expect(filters).toContain(`${SEARCH_DOC_PREFIX}job/`);
    expect(filters).toContain(`${SEARCH_DOC_PREFIX}service/`);
  });

  it('never requests more than the AI Search maximum', async () => {
    const search = vi.fn(async () => ({ chunks: [] }));
    await retrieveCandidates({ AI_SEARCH: { search } }, { query: 'x', limit: 5000 });
    expect(search.mock.calls[0][0].ai_search_options.max_num_results).toBe(50);
  });
});
