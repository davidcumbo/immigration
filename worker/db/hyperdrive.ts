/**
 * The Worker's pooled Postgres connection (Cloudflare Hyperdrive) for the service-role batch
 * paths ONLY: the engagement consumer, the fold/rescore/prune tick, the follower fan-out and the
 * feed-pool refresh (docs/runbooks/edge-db.md). Nothing that runs as a viewer comes here — every
 * per-user call keeps going through PostgREST, where the verified JWT, `role authenticated` and
 * RLS are the authorization. This is the ONLY module allowed to import the driver, read the
 * HYPERDRIVE binding or touch its connectionString (scripts/security-gate.mjs enforces it).
 *
 * WHAT IS ON THE OTHER END. Hyperdrive logs in as `himmih_edge` (supabase/migrations/
 * 20261008160000_edge_db_role.sql): a role that may EXECUTE exactly the functions in
 * EDGE_FUNCTIONS and read no table — strictly less than service_role — under its own 30 s
 * statement budget instead of PostgREST's 8 s ceiling. The origin is Supabase's direct endpoint
 * reached through a Cloudflare Tunnel on a small host with a static IP, the one address the
 * project's network restrictions allow (they stay deny-all otherwise), behind a Cloudflare Access
 * service token; TLS to Supabase is verified against Supabase's own root CA (prod-ca-2021.crt
 * uploaded to Cloudflare) with sslmode verify-ca — verify-full is impossible because the server
 * certificate names Supabase's hostname, not the tunnel's. The Hyperdrive config is created with
 * --caching-disabled: every call here is `select public.fn(…)` on a volatile function, which
 * Hyperdrive's query cache cannot recognise as a write — a cached fold would silently stop
 * folding — and the platform already has the one cache tier it can invalidate (KV).
 *
 * HOW A CALL IS BUILT. The SQL text comes from EDGE_FUNCTIONS and nowhere else: the function
 * name, the parameter order and the explicit casts are the map's; the values are bind parameters
 * of a Postgres.js tagged-template call, never text (sql.unsafe and sql.file are forbidden by the
 * gate). fetch_types is off — one round trip less per fresh connection — which is why every
 * parameter carries a cast and why uuid[] results get their own parser below.
 *
 * WHAT LEAVES THIS MODULE. An answer is `{ ok, data, ms }` or `{ ok: false, kind, code, ms }`,
 * where `code` is at most eight characters of a SQLSTATE or driver code. Never the error text: a
 * driver error can carry the SQL and the parameter values — ids — and the request log, the
 * metrics and the call sites' summaries stay payload-free. The same rule covers server NOTICEs:
 * the driver would print them verbatim, so a handler keeps only their severity and code.
 *
 * WHO FAILED. A server answer is a Postgres.js PostgresError with a SQLSTATE; Hyperdrive's own
 * runtime failures arrive the same way under 58000 ("Server connection attempt failed:
 * connection_refused", "Failed to acquire a connection from the pool", "Internal error" — its
 * troubleshooting page, read 2026-10-08), and are transient like a connection refused by the
 * tunnel host. Anything without a SQLSTATE never reached the server: the driver's connection
 * codes, or the raw errors workerd's socket layer emits. Those are transient too — the circuit
 * counts them, PostgREST does the work — never "the data's fault".
 *
 * TIME. The call answers within `timeoutMs` (35 s by default, ABOVE the role's 30 s statement
 * budget so the Worker never abandons a statement Postgres is still running) even if the driver
 * hangs, and the client is always ended in a finally — a 1 s grace, after which Postgres.js
 * terminates the socket — so a hung call cannot pin a pooled connection.
 */

import postgres from 'postgres';
import { recordDbCall } from '../platform/dbMetrics';

/** Above the role's `statement_timeout` (30 s): the server gives up first, the Worker never. */
export const EDGE_DB_CALL_TIMEOUT_MS = 35_000;
/** Seconds Postgres.js waits for in-flight work on end() before it terminates the socket. */
const END_GRACE_SECONDS = 1;

export type EdgeFunction =
  | 'shorts_ingest_engagement_batch'
  | 'shorts_fold_counter_deltas'
  | 'shorts_rescore_pending_apply'
  | 'engagement_prune'
  | 'feed_ranker_settings'
  | 'feed_pool_posts'
  | 'feed_pool_stories'
  | 'feed_pool_shorts_viral'
  | 'feed_follower_count'
  | 'feed_follower_page';

export type EdgeCast = 'jsonb' | 'int' | 'uuid' | 'text';

export interface EdgeParameter {
  readonly name: string;
  readonly cast: EdgeCast;
}

/**
 * The ten functions `himmih_edge` may execute, with their parameters in declaration order. The
 * security gate requires this set to equal the migration's grants, name for name; a function
 * added here without a grant answers 42501 (config) and the circuit opens.
 */
export const EDGE_FUNCTIONS: Readonly<Record<EdgeFunction, readonly EdgeParameter[]>> = Object.freeze({
  shorts_ingest_engagement_batch: Object.freeze([{ name: 'p_batch', cast: 'jsonb' }, { name: 'p_budget_ms', cast: 'int' }] as const),
  shorts_fold_counter_deltas: Object.freeze([{ name: 'p_limit', cast: 'int' }] as const),
  shorts_rescore_pending_apply: Object.freeze([{ name: 'p_limit', cast: 'int' }] as const),
  engagement_prune: Object.freeze([{ name: 'p_limit', cast: 'int' }] as const),
  feed_ranker_settings: Object.freeze([] as const),
  feed_pool_posts: Object.freeze([{ name: 'p_limit', cast: 'int' }] as const),
  feed_pool_stories: Object.freeze([{ name: 'p_limit', cast: 'int' }] as const),
  feed_pool_shorts_viral: Object.freeze([{ name: 'p_limit', cast: 'int' }] as const),
  feed_follower_count: Object.freeze([{ name: 'p_source', cast: 'text' }, { name: 'p_id', cast: 'uuid' }, { name: 'p_cap', cast: 'int' }] as const),
  feed_follower_page: Object.freeze([
    { name: 'p_source', cast: 'text' }, { name: 'p_id', cast: 'uuid' }, { name: 'p_after', cast: 'uuid' }, { name: 'p_limit', cast: 'int' },
  ] as const),
});

/** Functions that return `setof`: aggregated so every answer is one row with one column, `result`. */
const SET_RETURNING: ReadonlySet<EdgeFunction> = new Set<EdgeFunction>(['feed_follower_page']);

export type EdgeFailureKind = 'config' | 'transient' | 'timeout' | 'statement';

export type EdgeAnswer =
  | { ok: true; data: unknown; ms: number }
  | { ok: false; kind: EdgeFailureKind; code: string | null; ms: number };

export interface EdgeDbEnv {
  HYPERDRIVE?: Hyperdrive;
  DB_METRICS?: AnalyticsEngineDataset;
}

export interface EdgeCallOptions {
  timeoutMs?: number;
  /** Messages, rows or followers this call applies — recorded as the metrics' unit count. */
  units?: number;
  colo?: string;
}

/** True iff the binding exists. Absent (local dev, or before the enablement release) every path uses PostgREST. */
export function edgeDbAvailable(env: EdgeDbEnv): boolean {
  return Boolean(env.HYPERDRIVE);
}

function isEdgeFunction(name: string): name is EdgeFunction {
  return Object.prototype.hasOwnProperty.call(EDGE_FUNCTIONS, name);
}

/**
 * The template pieces the driver joins with $1, $2 …: `select public.fn(` + `::cast, ` … +
 * `) as result`. Exported so the exact SQL is testable without a driver.
 */
export function edgeSqlStrings(fn: EdgeFunction): readonly string[] {
  const params = EDGE_FUNCTIONS[fn];
  const [head, tail] = SET_RETURNING.has(fn)
    ? [`select array_agg(r) as result from public.${fn}(`, ') r']
    : [`select public.${fn}(`, ') as result'];
  if (params.length === 0) return [`${head}${tail}`];
  const strings = [head];
  params.forEach((param, index) => {
    strings.push(`::${param.cast}${index === params.length - 1 ? tail : ', '}`);
  });
  return strings;
}

/** The statement text as Postgres sees it, with numbered placeholders. */
export function buildEdgeSql(fn: EdgeFunction): string {
  return edgeSqlStrings(fn).map((piece, index) => (index === 0 ? piece : `$${index}${piece}`)).join('');
}

function asTemplate(strings: readonly string[]): TemplateStringsArray {
  return Object.freeze(Object.assign([...strings], { raw: Object.freeze([...strings]) })) as unknown as TemplateStringsArray;
}

/**
 * The tagged-template object for each function, built ONCE. Postgres.js keys two module-level
 * caches on the identity of the `strings` object a query is called with (cf/src/query.js:
 * originCache in the Query constructor, originStackCache on the error path) and never evicts
 * them. A template literal at a call site is one frozen object for the life of the isolate; a
 * fresh array built per call would be a new key per call — measured at ~460 bytes retained per
 * query, growing without bound in a long-lived queue-consumer isolate until the memory limit
 * recycles it. Ten objects, ten cache entries, whatever the call count.
 */
const TEMPLATES: Readonly<Record<EdgeFunction, TemplateStringsArray>> = Object.freeze(
  Object.fromEntries(
    (Object.keys(EDGE_FUNCTIONS) as EdgeFunction[]).map((fn) => [fn, asTemplate(edgeSqlStrings(fn))]),
  ) as Record<EdgeFunction, TemplateStringsArray>,
);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Text format of a uuid[] from the server: `{a,b,c}` or `{}`. Registered for oid 2951 because
 * fetch_types is off and Postgres.js would otherwise hand the text back unparsed. Anything that
 * is not a uuid makes the call fail rather than pass through as an id.
 */
export function parseUuidArray(raw: string): string[] {
  const text = raw.trim();
  if (!text.startsWith('{') || !text.endsWith('}')) throw Object.assign(new Error('not an array'), { code: 'BADARRAY' });
  const inner = text.slice(1, -1);
  if (inner === '') return [];
  return inner.split(',').map((item) => {
    const id = item.trim().replace(/^"|"$/g, '');
    if (!UUID.test(id)) throw Object.assign(new Error('not a uuid'), { code: 'BADUUID' });
    return id;
  });
}

type EdgeTypes = { uuidArray: postgres.PostgresType<string[]> };

/**
 * One client per call, `max: 1`: the loops that use this are sequential, the Workers runtime
 * allows six open connections per invocation, and Hyperdrive — not this client — is the pool.
 * `connect_timeout` 10 s sits under Hyperdrive's own 15 s acquire timeout; `idle_timeout` 5 s and
 * `max_lifetime` 60 s make sure a connection this invocation leaves behind dies on its own.
 */
const CLIENT_OPTIONS: postgres.Options<EdgeTypes> = {
  max: 1,
  fetch_types: false,
  prepare: true,
  connect_timeout: 10,
  idle_timeout: 5,
  max_lifetime: 60,
  connection: { application_name: 'himmih-edge' },
  // Without a handler the driver console.log's every NoticeResponse verbatim — the whole server
  // text, which a `raise notice '… %', v_uid` added to a function would turn into ids in the log.
  // Severity and code say everything an operator needs; the text stays on the server.
  onnotice: (notice) => {
    console.log(JSON.stringify({ msg: 'edge_db_notice', severity: notice.severity ?? null, code: notice.code ?? null }));
  },
  types: {
    uuidArray: { to: 2951, from: [2951], serialize: (ids) => `{${ids.join(',')}}`, parse: parseUuidArray },
  },
};

type EdgeSql = postgres.Sql<{ uuidArray: string[] }>;

interface PreparedValue {
  cast: EdgeCast;
  value: string | number | null | postgres.JSONValue;
}

type Prepared = { ok: true; values: readonly PreparedValue[] } | { ok: false; code: string };

function isJsonValue(value: unknown): value is postgres.JSONValue {
  const kind = typeof value;
  return kind !== 'undefined' && kind !== 'function' && kind !== 'symbol' && kind !== 'bigint';
}

/**
 * Checks every argument against its declared cast BEFORE a client exists: an int32, a uuid or
 * null, a string or null, a JSON-serialisable value. A mismatch is a `statement` answer with the
 * code ARGS — the class the server would answer (22P02, 42883) — never a `config` one, so one
 * malformed id from a queued message cannot open the circuit for everyone.
 */
function prepareArguments(fn: EdgeFunction, args: Record<string, unknown>): Prepared {
  const values: PreparedValue[] = [];
  for (const param of EDGE_FUNCTIONS[fn]) {
    const value = Object.prototype.hasOwnProperty.call(args, param.name) ? args[param.name] : undefined;
    switch (param.cast) {
      case 'int':
        if (typeof value !== 'number' || !Number.isInteger(value) || value < -2_147_483_648 || value > 2_147_483_647) return { ok: false, code: 'ARGS' };
        values.push({ cast: 'int', value });
        break;
      case 'uuid':
        if (value !== null && (typeof value !== 'string' || !UUID.test(value))) return { ok: false, code: 'ARGS' };
        values.push({ cast: 'uuid', value: value as string | null });
        break;
      case 'text':
        if (value !== null && typeof value !== 'string') return { ok: false, code: 'ARGS' };
        values.push({ cast: 'text', value: value as string | null });
        break;
      case 'jsonb':
        if (!isJsonValue(value)) return { ok: false, code: 'ARGS' };
        values.push({ cast: 'jsonb', value });
        break;
    }
  }
  return { ok: true, values };
}

const CONFIG_STATES: ReadonlySet<string> = new Set(['28P01', '28000', '42501', '42883', '3D000']);
const TRANSIENT_STATES: ReadonlySet<string> = new Set(['40P01', '40001', '55P03', '53300']);
/** The driver's own codes for a connection that never answered or went away under the query. */
const TRANSIENT_DRIVER_CODES: ReadonlySet<string> = new Set([
  'CONNECT_TIMEOUT', 'CONNECTION_CLOSED', 'CONNECTION_ENDED', 'CONNECTION_DESTROYED',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH',
]);
/** The driver refusing the server's SASL proof, or an auth method it cannot speak: the wrong server, never a blip. */
const CONFIG_DRIVER_CODES: ReadonlySet<string> = new Set(['SASL_SIGNATURE_MISMATCH', 'AUTH_TYPE_NOT_IMPLEMENTED']);
/**
 * Hyperdrive's runtime failures arrive as Postgres ErrorResponses under SQLSTATE 58000 — "errors
 * that do not map 1:1 with an error message code documented by PostgreSQL" (its troubleshooting
 * page, read 2026-10-08) — with these texts: "Failed to acquire a connection from the pool",
 * "Server connection attempt failed: connection_refused" (the tunnel host down, cloudflared not
 * connected, the Supabase allowlist or the Access token wrong) and "Internal error". Its
 * configuration-time codes 2008/2010/2011 name the same conditions.
 */
const HYPERDRIVE_TRANSIENT_TEXT = /failed to acquire|connection attempt failed|connection_refused|internal error|hyperdrive[^\n]{0,60}\b(?:2008|2010|2011)\b|\b(?:2008|2010|2011)\b[^\n]{0,60}hyperdrive/i;
const DRIVER_TRANSIENT_TEXT = /ECONNREFUSED|ECONNRESET|CONNECT_TIMEOUT|ETIMEDOUT/;
const SQLSTATE = /^[0-9A-Z]{5}$/;

/** Postgres.js wraps a server ErrorResponse in its PostgresError class; anything else never came from the server. */
function isServerError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'PostgresError';
}

/**
 * Maps a driver or server error to a failure kind and the only thing allowed out: its code,
 * cut to eight characters. Decided by the error's class, not by the shape of its code:
 *   - the driver's connection codes (CONNECT_TIMEOUT, ECONNRESET, EPIPE …) → transient, looked
 *     at first because EPIPE is five capitals too and is not a SQLSTATE;
 *   - a SQLSTATE: 28P01/28000/42501/42883/3D000 → config (the circuit opens at once); 57014 →
 *     timeout (the role's statement_timeout fired); deadlock, serialization, lock-not-available,
 *     too-many-connections, the 08 class (the connection) and the 58 class (how Hyperdrive reports
 *     its own runtime failures) → transient; any other SQLSTATE → statement;
 *   - another driver code (UNDEFINED_VALUE, NOT_TAGGED_CALL …) is the driver refusing this call →
 *     statement;
 *   - no code at all and not a server answer: the socket layer — on workerd the cloudflare:sockets
 *     polyfill emits its errors raw — so the server was never asked → transient.
 */
export function classifyEdgeError(error: unknown): { ok: false; kind: EdgeFailureKind; code: string | null } {
  const raw = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  const fullCode = typeof raw === 'string' && raw.length > 0 ? raw : null;
  const code = fullCode === null ? null : fullCode.slice(0, 8);
  let text = '';
  try {
    text = String(error);
  } catch {
    // A throwing toString tells us nothing; the code decides.
  }
  if (fullCode !== null && TRANSIENT_DRIVER_CODES.has(fullCode)) return { ok: false, kind: 'transient', code };
  if (fullCode !== null && CONFIG_DRIVER_CODES.has(fullCode)) return { ok: false, kind: 'config', code };
  if (fullCode !== null && SQLSTATE.test(fullCode)) {
    if (CONFIG_STATES.has(fullCode)) return { ok: false, kind: 'config', code };
    if (fullCode === '57014') return { ok: false, kind: 'timeout', code };
    if (TRANSIENT_STATES.has(fullCode) || fullCode.startsWith('08') || fullCode.startsWith('58')) return { ok: false, kind: 'transient', code };
    if (HYPERDRIVE_TRANSIENT_TEXT.test(text)) return { ok: false, kind: 'transient', code };
    return { ok: false, kind: 'statement', code };
  }
  if (HYPERDRIVE_TRANSIENT_TEXT.test(text) || DRIVER_TRANSIENT_TEXT.test(text)) return { ok: false, kind: 'transient', code };
  if (fullCode !== null || isServerError(error)) return { ok: false, kind: 'statement', code };
  return { ok: false, kind: 'transient', code };
}

async function execute(sql: EdgeSql, fn: EdgeFunction, values: readonly PreparedValue[], elapsed: () => number): Promise<EdgeAnswer> {
  try {
    const rows = await sql<{ result: unknown }[]>(
      TEMPLATES[fn],
      ...values.map((item) => (item.cast === 'jsonb' ? sql.json(item.value as postgres.JSONValue) : (item.value as string | number | null))),
    );
    if (rows.length !== 1) return { ok: false, kind: 'statement', code: 'NOROW', ms: elapsed() };
    const data = rows[0].result;
    // array_agg over zero rows is SQL null; a set-returning function answers an empty list.
    return { ok: true, data: data === null && SET_RETURNING.has(fn) ? [] : data, ms: elapsed() };
  } catch (error) {
    return { ...classifyEdgeError(error), ms: elapsed() };
  }
}

/**
 * Runs one allowlisted function over the edge connection and answers — always, within
 * `timeoutMs`. Refuses an unknown name or a missing binding before any client exists, records
 * one metrics point whatever happens, and ends the client in a finally.
 */
export async function edgeDbCall(
  env: EdgeDbEnv,
  fn: EdgeFunction,
  args: Record<string, unknown>,
  options: EdgeCallOptions = {},
): Promise<EdgeAnswer> {
  const startedAt = Date.now();
  const elapsed = (): number => Date.now() - startedAt;
  const settle = (answer: EdgeAnswer): EdgeAnswer => {
    recordDbCall(env, {
      fn,
      transport: 'edge',
      outcome: answer.ok ? 'ok' : answer.kind,
      code: answer.ok ? null : answer.code,
      colo: options.colo,
      ms: answer.ms,
      units: options.units,
    });
    return answer;
  };

  if (!isEdgeFunction(fn)) return settle({ ok: false, kind: 'config', code: 'NOFN', ms: elapsed() });
  const binding = env.HYPERDRIVE;
  if (!binding) return settle({ ok: false, kind: 'config', code: 'NOBIND', ms: elapsed() });
  const prepared = prepareArguments(fn, args);
  if (!prepared.ok) return settle({ ok: false, kind: 'statement', code: prepared.code, ms: elapsed() });

  // Created inside the call, never at module scope: a client that outlived the invocation would
  // hold a pooled connection nobody is using, and an isolate can be evicted at any time. And
  // inside the try: the driver parses the connection string with `new URL()` as it constructs
  // the client, and a value it refuses (local dev: a malformed
  // WRANGLER_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE) must answer, not reject — a rejection
  // here would retry the whole queue delivery and put the raw exception text in the log.
  let sql: EdgeSql | null = null;
  let expiry: ReturnType<typeof setTimeout> | null = null;
  try {
    sql = postgres(binding.connectionString, CLIENT_OPTIONS);
    const timedOut = new Promise<EdgeAnswer>((resolve) => {
      expiry = setTimeout(
        () => resolve({ ok: false, kind: 'timeout', code: 'TIMEOUT', ms: elapsed() }),
        options.timeoutMs ?? EDGE_DB_CALL_TIMEOUT_MS,
      );
    });
    return settle(await Promise.race([execute(sql, fn, prepared.values, elapsed), timedOut]));
  } catch {
    // Only the constructor can throw here (execute answers, never throws): the binding's string
    // is not one the driver accepts — configuration, like a missing binding.
    return settle({ ok: false, kind: 'config', code: 'BADURL', ms: elapsed() });
  } finally {
    clearTimeout(expiry);
    if (sql !== null) {
      try {
        await sql.end({ timeout: END_GRACE_SECONDS });
      } catch {
        // Closing is best effort: the answer is already decided, and Postgres.js terminates the
        // socket itself once the grace is over.
      }
    }
  }
}
