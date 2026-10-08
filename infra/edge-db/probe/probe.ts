/**
 * The edge-db probe (docs/runbooks/edge-db.md): a throwaway Worker that opens the SAME Hyperdrive
 * binding the main Worker will use, with the SAME Postgres.js options as worker/db/hyperdrive.ts,
 * and reports what the other end of the connection is — before a single production path is
 * switched to the edge transport. The checklist it answers:
 *
 *   current_user        himmih_edge          (the role, not postgres — the verifier and the Access path work)
 *   statement_timeout   30s                  (the role's own budget, not authenticator's 8 s)
 *   search_path         pg_catalog           (the role setting applied on login)
 *   application_name    himmih-edge          (the client option reached the server)
 *   ranker_keys         feed_ranker_settings()'s keys — EXECUTE on an allowlisted function works
 *
 * It is deliberately NOT part of the main Worker: not in worker/tsconfig.json's include, not under
 * a vitest include pattern, and under infra/ which the security gate's containment scan exempts.
 * It is typed against the DOM lib on purpose (Request, Response, crypto, TextEncoder exist in both
 * the browser lib and workerd) so it type-checks under the repository's root tsconfig as well as
 * under worker/tsconfig.json without touching either.
 *
 * It never returns an error message: a driver error can carry the SQL and the parameters. Only a
 * code (at most eight characters) leaves, so a wrong password is reported as 28P01, a missing
 * grant as 42501, a missing function as 42883, a tunnel that is down as a driver code.
 */

import postgres from 'postgres';

/** What the runtime injects for a `hyperdrive` binding — only the field this probe reads. */
interface HyperdriveBinding {
  readonly connectionString: string;
}

interface Env {
  HYPERDRIVE?: HyperdriveBinding;
  /** `wrangler secret put PROBE_KEY`: the door. Without it the probe answers 404 to everyone. */
  PROBE_KEY?: string;
}

interface Facts {
  current_user: string;
  statement_timeout: string;
  search_path: string;
  application_name: string;
}

/** Postgres.js options identical to worker/db/hyperdrive.ts — the probe must measure the real thing. */
const CLIENT_OPTIONS = {
  max: 1,
  fetch_types: false,
  prepare: true,
  connect_timeout: 10,
  idle_timeout: 5,
  max_lifetime: 60,
  connection: { application_name: 'himmih-edge' },
  // The driver would console.log a server NOTICE verbatim; only its severity and code may reach
  // the log here, as in the main module.
  onnotice: (notice: Record<string, string>): void => {
    console.log(JSON.stringify({ msg: 'edge_db_notice', severity: notice.severity ?? null, code: notice.code ?? null }));
  },
} as const;

/** Seconds Postgres.js waits for in-flight work on end() before it terminates the socket. */
const END_GRACE_SECONDS = 1;

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

/** Constant-time equality over the UTF-8 bytes, so the key cannot be guessed byte by byte. */
function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Only `.code`, cut to eight characters, ever leaves — never `.message`. */
function errorCode(error: unknown): string {
  const raw = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return typeof raw === 'string' && raw.length > 0 ? raw.slice(0, 8) : 'UNKNOWN';
}

function rankerKeys(result: unknown): string[] {
  // jsonb arrives parsed (Postgres.js's built-in json parser applies even with fetch_types off);
  // a text payload would be a surprise worth seeing, so it is parsed rather than hidden.
  const value = typeof result === 'string' ? (JSON.parse(result) as unknown) : result;
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.keys(value).sort() : [];
}

async function probe(binding: HyperdriveBinding): Promise<Response> {
  const startedAt = Date.now();
  // Created inside the handler, never at module scope, and always ended in the finally — exactly
  // like worker/db/hyperdrive.ts, so a hung probe cannot pin a pooled connection either.
  const sql = postgres(binding.connectionString, CLIENT_OPTIONS);
  try {
    const [facts] = await sql<Facts[]>`
      select current_user::text as current_user,
             current_setting('statement_timeout') as statement_timeout,
             current_setting('search_path') as search_path,
             current_setting('application_name') as application_name`;
    const [ranker] = await sql<{ result: unknown }[]>`select public.feed_ranker_settings() as result`;
    const body = {
      ok: true,
      current_user: facts?.current_user ?? null,
      statement_timeout: facts?.statement_timeout ?? null,
      search_path: facts?.search_path ?? null,
      application_name: facts?.application_name ?? null,
      ranker_keys: rankerKeys(ranker?.result),
      ms: Date.now() - startedAt,
    };
    return new Response(JSON.stringify(body), { status: 200, headers: JSON_HEADERS });
  } catch (error) {
    const body = { ok: false, code: errorCode(error), ms: Date.now() - startedAt };
    return new Response(JSON.stringify(body), { status: 502, headers: JSON_HEADERS });
  } finally {
    try {
      await sql.end({ timeout: END_GRACE_SECONDS });
    } catch {
      // Best effort: the answer is already decided and Postgres.js terminates the socket itself.
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Anything but a keyed GET of "/" looks like nothing is there.
    const key = env.PROBE_KEY;
    const given = request.headers.get('x-probe-key');
    if (!key || !given || request.method !== 'GET' || new URL(request.url).pathname !== '/' || !sameSecret(given, key)) {
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
    }
    const binding = env.HYPERDRIVE;
    if (!binding) {
      return new Response(JSON.stringify({ ok: false, code: 'NOBIND', ms: 0 }), { status: 503, headers: JSON_HEADERS });
    }
    return probe(binding);
  },
};
