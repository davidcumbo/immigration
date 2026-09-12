import { describe, expect, it, vi } from 'vitest';
import {
  buildDocumentBody,
  buildDocumentMetadata,
  documentKey,
  drainSearchIndex,
  indexerEnabled,
  type PendingSearchDocument,
  type SearchIndexerEnv,
} from './indexer';

const VALID_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

function doc(overrides: Partial<PendingSearchDocument> = {}): PendingSearchDocument {
  return {
    entity_type: 'job',
    entity_id: VALID_ID,
    doc_version: 42,
    deleted: false,
    title: 'Cozinheiro em Chaves',
    summary: 'Restaurante familiar procura cozinheiro',
    search_text: 'cozinheiro em chaves restaurante familiar',
    category: 'Restauração',
    country: 'Portugal',
    city: 'Chaves',
    language: 'pt',
    visibility: 'public',
    ...overrides,
  };
}

function fakeBucket() {
  const puts: Array<{ key: string; value: string; options: R2PutOptions }> = [];
  const deletes: string[] = [];
  return {
    puts,
    deletes,
    bucket: {
      put: vi.fn(async (key: string, value: string, options: R2PutOptions) => {
        puts.push({ key, value, options });
      }),
      delete: vi.fn(async (key: string) => { deletes.push(key); }),
    } as unknown as R2Bucket,
  };
}

describe('indexer enablement', () => {
  it('is disabled without a service-role key', () => {
    expect(indexerEnabled({ SUPABASE_URL: '', SUPABASE_ANON_KEY: '', SEARCH_INDEX: {} as R2Bucket })).toBe(false);
  });

  it('is disabled without an index bucket', () => {
    expect(indexerEnabled({ SUPABASE_URL: '', SUPABASE_ANON_KEY: '', SUPABASE_SERVICE_ROLE_KEY: 'k' })).toBe(false);
  });

  it('reports why it is disabled instead of failing', async () => {
    const result = await drainSearchIndex({ SUPABASE_URL: '', SUPABASE_ANON_KEY: '' });
    expect(result.enabled).toBe(false);
    expect(result.reason).toBe('no_service_role_key');
    expect(result.claimed).toBe(0);
  });

  it('honours the kill switch', () => {
    expect(indexerEnabled({
      SUPABASE_URL: '', SUPABASE_ANON_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: 'k', SEARCH_INDEX: {} as R2Bucket, SEARCH_AI_ENABLED: 'false',
    })).toBe(false);
  });
});

describe('document shape', () => {
  it('puts identity in the key, where folder and filename are filterable for free', () => {
    expect(documentKey('job', VALID_ID)).toBe(`search/v1/job/${VALID_ID}.md`);
  });

  it('indexes only discovery text', () => {
    const body = buildDocumentBody(doc());
    expect(body).toContain('Cozinheiro em Chaves');
    expect(body).toContain('Restaurante familiar');
    // Nothing the record is, only what it says.
    for (const forbidden of [VALID_ID, 'owner', 'status', 'email', 'phone', '42']) {
      expect(body).not.toContain(forbidden);
    }
  });

  it('bounds the document body', () => {
    const body = buildDocumentBody(doc({ search_text: 'x'.repeat(100_000) }));
    expect(body.length).toBeLessThanOrEqual(20_000);
  });

  it('stays within the five-custom-field metadata limit', () => {
    const metadata = buildDocumentMetadata(doc());
    // AI Search allows at most 5 custom fields per instance. Exceeding it is a silent
    // configuration failure, so the ceiling is asserted rather than assumed.
    expect(Object.keys(metadata).length).toBeLessThanOrEqual(5);
    expect(Object.keys(metadata).sort()).toEqual(['category', 'city', 'country', 'language', 'visibility']);
  });

  it('does not spend a metadata slot on type or id', () => {
    const metadata = buildDocumentMetadata(doc());
    expect(metadata).not.toHaveProperty('entity_type');
    expect(metadata).not.toHaveProperty('entity_id');
  });

  it('accent-folds and truncates metadata to the filterable prefix', () => {
    const metadata = buildDocumentMetadata(doc({ country: 'Moçambique', city: 'São Paulo' }));
    expect(metadata.country).toBe('mocambique');
    expect(metadata.city).toBe('sao paulo');
    // Only the first 64 UTF-8 bytes of a string are filterable; storing more is useless.
    const long = buildDocumentMetadata(doc({ category: 'a'.repeat(500) }));
    expect(long.category.length).toBeLessThanOrEqual(60);
  });

  it('omits absent facets rather than writing empty strings', () => {
    const metadata = buildDocumentMetadata(doc({ country: null, city: null, category: null, language: null }));
    expect(Object.keys(metadata)).toEqual(['visibility']);
  });
});

describe('drain behaviour', () => {
  function envWith(pending: PendingSearchDocument[], bucket: R2Bucket, ack = vi.fn()) {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).endsWith('/search_index_pending')) {
        return new Response(JSON.stringify(pending), { status: 200 });
      }
      ack();
      return new Response(JSON.stringify(pending.length), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return {
      env: {
        SUPABASE_URL: 'https://db.example',
        SUPABASE_ANON_KEY: 'anon',
        SUPABASE_SERVICE_ROLE_KEY: 'service',
        SEARCH_INDEX: bucket,
      } as SearchIndexerEnv,
      fetchMock,
    };
  }

  it('writes a document per pending row and acknowledges it', async () => {
    const { bucket, puts } = fakeBucket();
    const { env } = envWith([doc()], bucket);
    const result = await drainSearchIndex(env);

    expect(result.enabled).toBe(true);
    expect(result.written).toBe(1);
    expect(result.failed).toBe(0);
    expect(puts[0].key).toBe(`search/v1/job/${VALID_ID}.md`);
    vi.unstubAllGlobals();
  });

  it('deletes the object for a tombstone instead of writing it', async () => {
    const { bucket, deletes, puts } = fakeBucket();
    const { env } = envWith([doc({ deleted: true })], bucket);
    const result = await drainSearchIndex(env);

    expect(result.removed).toBe(1);
    expect(puts).toHaveLength(0);
    expect(deletes).toEqual([`search/v1/job/${VALID_ID}.md`]);
    vi.unstubAllGlobals();
  });

  it('acknowledges with the version it actually wrote, so a newer edit stays pending', async () => {
    const { bucket } = fakeBucket();
    const { env, fetchMock } = envWith([doc({ doc_version: 99 })], bucket);
    await drainSearchIndex(env);

    const ackCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/search_index_ack'));
    expect(ackCall).toBeDefined();
    const body = JSON.parse((ackCall![1] as RequestInit).body as string);
    expect(body.p_done[0]).toEqual({ t: 'job', id: VALID_ID, v: 99, deleted: false });
    vi.unstubAllGlobals();
  });

  it('one failing document does not abandon the rest of the batch', async () => {
    const { bucket } = fakeBucket();
    let call = 0;
    (bucket.put as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      call += 1;
      if (call === 1) throw new Error('R2 write failed');
    });
    const { env, fetchMock } = envWith(
      [doc({ entity_id: VALID_ID }), doc({ entity_id: '11111111-2222-4333-8444-555555555555' })],
      bucket,
    );
    const result = await drainSearchIndex(env);

    expect(result.failed).toBe(1);
    expect(result.written).toBe(1);
    // The failed one is NOT acknowledged, so the next drain retries it.
    const ackCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/search_index_ack'));
    expect(JSON.parse((ackCall![1] as RequestInit).body as string).p_done).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it('does nothing when there is nothing pending', async () => {
    const { bucket, puts } = fakeBucket();
    const { env } = envWith([], bucket);
    const result = await drainSearchIndex(env);

    expect(result.claimed).toBe(0);
    expect(puts).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  it('survives a claim failure without throwing', async () => {
    const { bucket } = fakeBucket();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    const result = await drainSearchIndex({
      SUPABASE_URL: 'https://db.example',
      SUPABASE_ANON_KEY: 'anon',
      SUPABASE_SERVICE_ROLE_KEY: 'service',
      SEARCH_INDEX: bucket,
    });
    expect(result.reason).toBe('claim_failed');
    expect(result.failed).toBe(1);
    vi.unstubAllGlobals();
  });
});
