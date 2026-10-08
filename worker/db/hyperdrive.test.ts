import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The driver is replaced by a scriptable fake: what is under test is this module's contract —
 * the SQL it builds, what it refuses before a client exists, how it classifies failures, what it
 * lets out, and that the client is always ended — never Postgres.js itself.
 */
const driver = vi.hoisted(() => {
  interface FakeClient {
    url: string;
    options: Record<string, unknown>;
    queries: { strings: readonly string[]; args: unknown[] }[];
    endCalls: unknown[];
    endSettled: boolean;
  }
  return {
    clients: [] as FakeClient[],
    behaviour: { mode: 'resolve' as 'resolve' | 'reject' | 'hang' | 'throw', rows: [] as unknown[], error: null as unknown },
    reset() {
      this.clients.length = 0;
      this.behaviour = { mode: 'resolve', rows: [{ result: { ok: true } }], error: null };
    },
  };
});

vi.mock('postgres', () => ({
  default: (url: string, options: Record<string, unknown>) => {
    // What Postgres.js does with a connection string `new URL()` refuses: throws before any client exists.
    if (driver.behaviour.mode === 'throw') throw new TypeError('Invalid URL');
    const client = { url, options, queries: [] as { strings: readonly string[]; args: unknown[] }[], endCalls: [] as unknown[], endSettled: false };
    driver.clients.push(client);
    const sql = (strings: readonly string[], ...args: unknown[]) => {
      client.queries.push({ strings, args });
      if (driver.behaviour.mode === 'hang') return new Promise(() => undefined);
      if (driver.behaviour.mode === 'reject') return Promise.reject(driver.behaviour.error);
      return Promise.resolve(driver.behaviour.rows);
    };
    sql.json = (value: unknown) => ({ type: 3802, value });
    sql.end = async (options: unknown) => {
      client.endCalls.push(options);
      await Promise.resolve();
      client.endSettled = true;
    };
    return sql;
  },
}));

import {
  EDGE_DB_CALL_TIMEOUT_MS,
  EDGE_FUNCTIONS,
  buildEdgeSql,
  classifyEdgeError,
  edgeDbAvailable,
  edgeDbCall,
  edgeSqlStrings,
  parseUuidArray,
  type EdgeFunction,
} from './hyperdrive';

const UUID_A = '0b9c7f4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';
const UUID_B = '1c8d6e5f-2e3b-4d4c-8f9a-6b7c8d9e0f1a';

function recorder() {
  const points: AnalyticsEngineDataPoint[] = [];
  return { points, DB_METRICS: { writeDataPoint: (point?: AnalyticsEngineDataPoint) => { if (point) points.push(point); } } };
}

function env(overrides: Record<string, unknown> = {}) {
  const metrics = recorder();
  return {
    env: { HYPERDRIVE: { connectionString: 'postgres://hyperdrive.local/postgres' }, DB_METRICS: metrics.DB_METRICS, ...overrides } as any,
    points: metrics.points,
  };
}

const EXPECTED_SQL: Record<EdgeFunction, string> = {
  shorts_ingest_engagement_batch: 'select public.shorts_ingest_engagement_batch($1::jsonb, $2::int) as result',
  shorts_fold_counter_deltas: 'select public.shorts_fold_counter_deltas($1::int) as result',
  shorts_rescore_pending_apply: 'select public.shorts_rescore_pending_apply($1::int) as result',
  engagement_prune: 'select public.engagement_prune($1::int) as result',
  feed_ranker_settings: 'select public.feed_ranker_settings() as result',
  feed_pool_posts: 'select public.feed_pool_posts($1::int) as result',
  feed_pool_stories: 'select public.feed_pool_stories($1::int) as result',
  feed_pool_shorts_viral: 'select public.feed_pool_shorts_viral($1::int) as result',
  feed_follower_count: 'select public.feed_follower_count($1::text, $2::uuid, $3::int) as result',
  feed_follower_page: 'select array_agg(r) as result from public.feed_follower_page($1::text, $2::uuid, $3::uuid, $4::int) r',
};

const SAMPLE_ARGS: Record<EdgeFunction, Record<string, unknown>> = {
  shorts_ingest_engagement_batch: { p_batch: [{ id: UUID_A }], p_budget_ms: 7000 },
  shorts_fold_counter_deltas: { p_limit: 10_000 },
  shorts_rescore_pending_apply: { p_limit: 500 },
  engagement_prune: { p_limit: 50_000 },
  feed_ranker_settings: {},
  feed_pool_posts: { p_limit: 300 },
  feed_pool_stories: { p_limit: 100 },
  feed_pool_shorts_viral: { p_limit: 50 },
  feed_follower_count: { p_source: 'user', p_id: UUID_A, p_cap: 10_001 },
  feed_follower_page: { p_source: 'business', p_id: UUID_A, p_after: null, p_limit: 1000 },
};

beforeEach(() => {
  driver.reset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the allowlist and its SQL', () => {
  it('is exactly the ten functions the migration grants to himmih_edge', () => {
    expect(Object.keys(EDGE_FUNCTIONS).sort()).toEqual(Object.keys(EXPECTED_SQL).sort());
    expect(Object.isFrozen(EDGE_FUNCTIONS)).toBe(true);
    for (const params of Object.values(EDGE_FUNCTIONS)) expect(Object.isFrozen(params)).toBe(true);
  });

  it('builds each statement from the map with explicit casts and one result column', () => {
    for (const [fn, text] of Object.entries(EXPECTED_SQL) as [EdgeFunction, string][]) {
      expect(buildEdgeSql(fn), fn).toBe(text);
      // The pieces the driver joins with $n: one more than the parameters, never a value inside.
      expect(edgeSqlStrings(fn)).toHaveLength(EDGE_FUNCTIONS[fn].length + 1);
      expect(edgeSqlStrings(fn).join('')).not.toMatch(/\$\d/);
    }
  });

  it('hands the driver the map’s pieces and the values as parameters, never interpolated', async () => {
    for (const fn of Object.keys(EXPECTED_SQL) as EdgeFunction[]) {
      driver.reset();
      const { env: e } = env();
      const answer = await edgeDbCall(e, fn, SAMPLE_ARGS[fn]);
      expect(answer.ok, fn).toBe(true);
      const [query] = driver.clients[0].queries;
      const joined = query.strings.map((piece, index) => (index === 0 ? piece : `$${index}${piece}`)).join('');
      expect(joined, fn).toBe(EXPECTED_SQL[fn]);
      expect((query.strings as unknown as { raw?: unknown }).raw, 'a tagged call needs .raw').toEqual([...query.strings]);
      expect(query.args, fn).toHaveLength(EDGE_FUNCTIONS[fn].length);
      for (const piece of query.strings) {
        expect(piece, fn).not.toContain(UUID_A);
        expect(piece, fn).not.toContain('7000');
      }
    }
  });

  it('sends jsonb through sql.json and the rest as primitives with the cast in the text', async () => {
    const { env: e } = env();
    await edgeDbCall(e, 'shorts_ingest_engagement_batch', { p_batch: [{ id: UUID_A, n: 1 }], p_budget_ms: 7000 });
    expect(driver.clients[0].queries[0].args).toEqual([{ type: 3802, value: [{ id: UUID_A, n: 1 }] }, 7000]);
    await edgeDbCall(e, 'feed_follower_page', { p_source: 'user', p_id: UUID_A, p_after: UUID_B, p_limit: 1000 });
    expect(driver.clients[1].queries[0].args).toEqual(['user', UUID_A, UUID_B, 1000]);
  });

  it('hands the driver the SAME frozen template object for a function on every call — Postgres.js caches by its identity, forever', async () => {
    const { env: e } = env();
    await edgeDbCall(e, 'feed_pool_posts', { p_limit: 10 });
    await edgeDbCall(e, 'feed_pool_posts', { p_limit: 20 });
    await edgeDbCall(e, 'feed_pool_stories', { p_limit: 10 });
    const [first] = driver.clients[0].queries;
    const [second] = driver.clients[1].queries;
    const [other] = driver.clients[2].queries;
    expect(first.strings).toBe(second.strings);
    expect(other.strings).not.toBe(first.strings);
    expect(Object.isFrozen(first.strings)).toBe(true);
    expect(Object.isFrozen((first.strings as unknown as { raw: unknown }).raw)).toBe(true);
  });
});

describe('what is refused before the driver is touched', () => {
  it('refuses a function name outside the allowlist as config, with zero clients', async () => {
    const { env: e, points } = env();
    const answer = await edgeDbCall(e, 'drop_everything' as EdgeFunction, {});
    expect(answer).toMatchObject({ ok: false, kind: 'config', code: 'NOFN' });
    expect(driver.clients).toHaveLength(0);
    expect(points[0].blobs?.slice(0, 3)).toEqual(['drop_everything', 'edge', 'config']);
    expect(await edgeDbCall(e, '__proto__' as EdgeFunction, {})).toMatchObject({ ok: false, kind: 'config', code: 'NOFN' });
  });

  it('answers NOBIND when the binding is absent, and edgeDbAvailable says so', async () => {
    expect(edgeDbAvailable({})).toBe(false);
    expect(edgeDbAvailable({ HYPERDRIVE: { connectionString: 'x' } as unknown as Hyperdrive })).toBe(true);
    const answer = await edgeDbCall({}, 'feed_ranker_settings', {});
    expect(answer).toEqual({ ok: false, kind: 'config', code: 'NOBIND', ms: expect.any(Number) });
    expect(driver.clients).toHaveLength(0);
  });

  it('refuses an argument that does not fit its cast as a statement failure, not a config one', async () => {
    const { env: e } = env();
    for (const [fn, args] of [
      ['feed_pool_posts', { p_limit: '300' }],
      ['feed_pool_posts', { p_limit: 1.5 }],
      ['feed_pool_posts', { p_limit: 2 ** 31 }],
      ['feed_pool_posts', {}],
      ['feed_follower_count', { p_source: 'user', p_id: 'not-a-uuid', p_cap: 1 }],
      ['feed_follower_count', { p_source: 7, p_id: UUID_A, p_cap: 1 }],
      ['shorts_ingest_engagement_batch', { p_batch: undefined, p_budget_ms: 7000 }],
      ['shorts_ingest_engagement_batch', { p_batch: 10n, p_budget_ms: 7000 }],
    ] as [EdgeFunction, Record<string, unknown>][]) {
      expect(await edgeDbCall(e, fn, args), `${fn} ${JSON.stringify(args, (_, v) => (typeof v === 'bigint' ? 'bigint' : v))}`)
        .toMatchObject({ ok: false, kind: 'statement', code: 'ARGS' });
    }
    expect(driver.clients).toHaveLength(0);
    // null is a value for uuid and text parameters (the first page has no p_after).
    expect(await edgeDbCall(e, 'feed_follower_page', { p_source: 'user', p_id: UUID_A, p_after: null, p_limit: 10 })).toMatchObject({ ok: true });
  });
});

describe('the client', () => {
  it('is created per call with the Hyperdrive connection string and the fixed options', async () => {
    const { env: e } = env();
    await edgeDbCall(e, 'feed_ranker_settings', {});
    await edgeDbCall(e, 'feed_ranker_settings', {});
    expect(driver.clients).toHaveLength(2);
    expect(driver.clients[0].url).toBe('postgres://hyperdrive.local/postgres');
    expect(driver.clients[0].options).toMatchObject({ max: 1, fetch_types: false, prepare: true, connect_timeout: 10, idle_timeout: 5, max_lifetime: 60 });
    const types = driver.clients[0].options.types as Record<string, { to: number; from: number[] }>;
    expect(types.uuidArray).toMatchObject({ to: 2951, from: [2951] });
  });

  it('is ended, awaited, with a 1 s grace — after a success and after a failure', async () => {
    const { env: e } = env();
    await edgeDbCall(e, 'feed_ranker_settings', {});
    expect(driver.clients[0].endCalls).toEqual([{ timeout: 1 }]);
    expect(driver.clients[0].endSettled).toBe(true);

    driver.behaviour = { mode: 'reject', rows: [], error: Object.assign(new Error('boom'), { code: '22023' }) };
    await edgeDbCall(e, 'feed_ranker_settings', {});
    expect(driver.clients[1].endCalls).toEqual([{ timeout: 1 }]);
    expect(driver.clients[1].endSettled).toBe(true);
  });

  it('answers within the timeout when the driver hangs, and still ends the client', async () => {
    vi.useFakeTimers();
    driver.behaviour = { mode: 'hang', rows: [], error: null };
    const { env: e, points } = env();
    const pending = edgeDbCall(e, 'feed_pool_posts', { p_limit: 10 }, { timeoutMs: 100 });
    let settled = false;
    void pending.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(99);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const answer = await pending;
    expect(answer).toMatchObject({ ok: false, kind: 'timeout', code: 'TIMEOUT' });
    expect(driver.clients[0].endCalls).toEqual([{ timeout: 1 }]);
    expect(points[0].blobs?.slice(0, 3)).toEqual(['feed_pool_posts', 'edge', 'timeout']);
  });

  it('uses EDGE_DB_CALL_TIMEOUT_MS by default, above the role’s 30 s statement budget', async () => {
    expect(EDGE_DB_CALL_TIMEOUT_MS).toBe(35_000);
    expect(EDGE_DB_CALL_TIMEOUT_MS).toBeGreaterThan(30_000);
    vi.useFakeTimers();
    driver.behaviour = { mode: 'hang', rows: [], error: null };
    const { env: e } = env();
    const pending = edgeDbCall(e, 'feed_pool_posts', { p_limit: 10 });
    await vi.advanceTimersByTimeAsync(EDGE_DB_CALL_TIMEOUT_MS);
    expect(await pending).toMatchObject({ ok: false, kind: 'timeout' });
  });

  it('clears the timer when the query answers first', async () => {
    vi.useFakeTimers();
    const { env: e } = env();
    expect(await edgeDbCall(e, 'feed_ranker_settings', {})).toMatchObject({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('tells the driver to log a server NOTICE by severity and code only — never its text', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      const { env: e } = env();
      await edgeDbCall(e, 'feed_ranker_settings', {});
      const onnotice = driver.clients[0].options.onnotice as (notice: Record<string, string>) => void;
      expect(onnotice).toBeTypeOf('function');
      onnotice({ severity: 'NOTICE', code: '00000', message: `budget charged to ${UUID_A}`, detail: 'select public.fn($1)' });
      expect(log).toHaveBeenCalledTimes(1);
      const line = String(log.mock.calls[0][0]);
      expect(JSON.parse(line)).toEqual({ msg: 'edge_db_notice', severity: 'NOTICE', code: '00000' });
      expect(line).not.toContain(UUID_A);
      expect(line).not.toContain('select public');
    } finally {
      log.mockRestore();
    }
  });

  it('answers BADURL (config) when the driver refuses the connection string — no client to end, one metrics point, no rejection', async () => {
    driver.behaviour = { mode: 'throw', rows: [], error: null };
    const { env: e, points } = env();
    expect(await edgeDbCall(e, 'feed_ranker_settings', {})).toEqual({ ok: false, kind: 'config', code: 'BADURL', ms: expect.any(Number) });
    expect(driver.clients).toHaveLength(0);
    expect(points[0].blobs?.slice(0, 3)).toEqual(['feed_ranker_settings', 'edge', 'config']);
  });
});

describe('answers', () => {
  it('returns the single result column, and an empty list for a set-returning function with no rows', async () => {
    const { env: e } = env();
    driver.behaviour = { mode: 'resolve', rows: [{ result: { weights: { recency: 1 } } }], error: null };
    expect(await edgeDbCall(e, 'feed_ranker_settings', {})).toEqual({ ok: true, data: { weights: { recency: 1 } }, ms: expect.any(Number) });

    driver.behaviour = { mode: 'resolve', rows: [{ result: null }], error: null };
    expect((await edgeDbCall(e, 'feed_follower_page', SAMPLE_ARGS.feed_follower_page)) as { data: unknown }).toMatchObject({ ok: true, data: [] });
    expect((await edgeDbCall(e, 'feed_ranker_settings', {})) as { data: unknown }).toMatchObject({ ok: true, data: null });

    driver.behaviour = { mode: 'resolve', rows: [], error: null };
    expect(await edgeDbCall(e, 'feed_ranker_settings', {})).toMatchObject({ ok: false, kind: 'statement', code: 'NOROW' });
  });

  it('parses a uuid[] in text format and refuses anything that is not a uuid', () => {
    expect(parseUuidArray('{}')).toEqual([]);
    expect(parseUuidArray(`{${UUID_A},${UUID_B}}`)).toEqual([UUID_A, UUID_B]);
    expect(parseUuidArray(` {"${UUID_A}"} `)).toEqual([UUID_A]);
    expect(() => parseUuidArray(`{${UUID_A},robert'); drop table users;--}`)).toThrow();
    expect(() => parseUuidArray('not an array')).toThrow();
  });
});

describe('failure classification', () => {
  function failing(code: string | undefined, message = 'select public.fn($1) with 0b9c7f4e-secret parameters'): unknown {
    const error = new Error(message);
    if (code !== undefined) Object.assign(error, { code });
    return error;
  }

  it('maps SQLSTATEs and driver codes to the four kinds', () => {
    for (const [code, kind] of [
      ['28P01', 'config'], ['28000', 'config'], ['42501', 'config'], ['42883', 'config'], ['3D000', 'config'],
      ['SASL_SIGNATURE_MISMATCH', 'config'],
      ['57014', 'timeout'],
      ['40P01', 'transient'], ['40001', 'transient'], ['55P03', 'transient'], ['53300', 'transient'], ['08006', 'transient'], ['08001', 'transient'],
      ['58000', 'transient'], ['58030', 'transient'],
      ['CONNECT_TIMEOUT', 'transient'], ['CONNECTION_CLOSED', 'transient'], ['ECONNREFUSED', 'transient'], ['ECONNRESET', 'transient'],
      ['EPIPE', 'transient'], // five capitals, yet a socket code — must never read as a SQLSTATE
      ['22023', 'statement'], ['22P02', 'statement'], ['P0001', 'statement'], ['XX000', 'statement'],
      ['UNDEFINED_VALUE', 'statement'], ['NOT_TAGGED_CALL', 'statement'],
    ] as [string, string][]) {
      expect(classifyEdgeError(failing(code)).kind, code).toBe(kind);
    }
    expect(classifyEdgeError(failing(undefined, 'Failed to acquire a connection from the pool')).kind).toBe('transient');
    expect(classifyEdgeError(failing('XX000', 'Hyperdrive error 2008: Failed to connect to origin')).kind).toBe('transient');
    expect(classifyEdgeError(failing(undefined, 'connect ECONNREFUSED 10.0.0.1:5432')).kind).toBe('transient');
  });

  it('reads Hyperdrive’s own runtime failures — SQLSTATE 58000 with its documented texts — as transient, so a tunnel outage falls back and opens the circuit', () => {
    for (const text of ['Server connection attempt failed: connection_refused', 'Internal error.', 'Failed to acquire a connection from the pool.']) {
      expect(classifyEdgeError(failing('58000', text)), text).toEqual({ ok: false, kind: 'transient', code: '58000' });
    }
    expect(classifyEdgeError(failing('XX000', 'Server connection attempt failed: connection_refused')).kind).toBe('transient');
  });

  it('treats an error with no code and no server answer as the socket layer — transient — and a coded server answer as the statement’s', () => {
    // On workerd the cloudflare:sockets polyfill emits its errors raw, without a Node-style code.
    expect(classifyEdgeError(failing(undefined, 'Network connection lost.'))).toEqual({ ok: false, kind: 'transient', code: null });
    expect(classifyEdgeError(new TypeError('The socket was closed'))).toEqual({ ok: false, kind: 'transient', code: null });
    expect(classifyEdgeError(failing(undefined, 'something else entirely'))).toEqual({ ok: false, kind: 'transient', code: null });
    expect(classifyEdgeError(null)).toEqual({ ok: false, kind: 'transient', code: null });
    expect(classifyEdgeError('a string')).toEqual({ ok: false, kind: 'transient', code: null });
    // The server answered: Postgres.js wraps the ErrorResponse in PostgresError, with a SQLSTATE.
    const server = Object.assign(new Error('division by zero'), { name: 'PostgresError', code: '22012' });
    expect(classifyEdgeError(server)).toEqual({ ok: false, kind: 'statement', code: '22012' });
    const codeless = Object.assign(new Error('odd'), { name: 'PostgresError' });
    expect(classifyEdgeError(codeless)).toEqual({ ok: false, kind: 'statement', code: null });
  });

  it('lets out only an 8-character code — never the message, the query or the parameters', async () => {
    const { env: e, points } = env();
    driver.behaviour = { mode: 'reject', rows: [], error: failing('ECONNREFUSED') };
    const answer = await edgeDbCall(e, 'feed_follower_count', SAMPLE_ARGS.feed_follower_count, { colo: 'LIS', units: 3 });
    expect(answer).toEqual({ ok: false, kind: 'transient', code: 'ECONNREF', ms: expect.any(Number) });
    const serialised = JSON.stringify({ answer, points });
    expect(serialised).not.toContain('secret');
    expect(serialised).not.toContain('select public');
    expect(serialised).not.toContain(UUID_A);
    expect(points[0]).toEqual({ indexes: ['feed_follower_count'], blobs: ['feed_follower_count', 'edge', 'transient', '', 'LIS'], doubles: [expect.any(Number), 3, 1] });

    driver.behaviour = { mode: 'reject', rows: [], error: failing('42501') };
    expect(await edgeDbCall(e, 'feed_follower_count', SAMPLE_ARGS.feed_follower_count)).toMatchObject({ ok: false, kind: 'config', code: '42501' });
    expect(points[1].blobs?.[3]).toBe('42');
  });

  it('records one metrics point for every outcome, including a success with its units', async () => {
    const { env: e, points } = env();
    await edgeDbCall(e, 'shorts_ingest_engagement_batch', SAMPLE_ARGS.shorts_ingest_engagement_batch, { units: 100, colo: 'MAD' });
    expect(points).toHaveLength(1);
    expect(points[0].blobs).toEqual(['shorts_ingest_engagement_batch', 'edge', 'ok', '', 'MAD']);
    expect(points[0].doubles?.[1]).toBe(100);
    // A dataset that throws never turns a good answer into a bad one.
    const throwing = { ...e, DB_METRICS: { writeDataPoint: () => { throw new Error('AE down'); } } };
    expect(await edgeDbCall(throwing, 'feed_ranker_settings', {})).toMatchObject({ ok: true });
  });
});
