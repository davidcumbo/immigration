/**
 * One PostgREST RPC call made AS THE USER: their JWT goes in Authorization, so auth.uid()
 * inside a SECURITY DEFINER function is the caller and RLS applies to SECURITY INVOKER ones.
 *
 * Shared by the route handlers in worker/index.ts and the AI modules under worker/ai/, so the
 * money paths (consume/refund, begin/settle/release a turn) all go through one implementation
 * with one timeout. Never used with a service-role key — this Worker holds none.
 *
 * READ vs WRITE. Default is POST (always hits the Primary, even through the `-all` load
 * balancer). Pass `{ get: true }` for read-only RPCs so Supabase's API load balancer can
 * geo-route them onto a Read Replica (docs/runbooks/read-replicas.md). Writes must stay POST.
 */

export interface SupabaseRpcEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

/** PostgREST RPCs are fast; anything slower than this is treated as unavailable. */
export const RPC_TIMEOUT_MS = 10_000;

export interface RpcResult {
  ok: boolean;
  status: number;
  data: any;
}

export interface CallUserRpcOptions {
  /**
   * Use GET so the Supabase API load balancer (`*-all.supabase.co`) may route the call to a
   * Read Replica. Only for functions that neither write nor must see the Primary's freshest row.
   */
  get?: boolean;
}

/**
 * Encode RPC args the way PostgREST expects on a GET (objects/arrays as JSON text).
 * Nulls are OMITTED (not the string "null"): PostgREST casts query values to the SQL
 * type, so `p_turismo_cursor=null` becomes an invalid timestamptz and 400s. Omitting
 * the key lets the function DEFAULT NULL apply — required for Read Replica GETs.
 */
/**
 * Encode one array element for a PostgREST GET query. PostgREST casts query values to the
 * SQL parameter type, so uuid[] / text[] need a Postgres array literal (`{a,b}`), not JSON
 * (`["a","b"]`) — the latter 400s with "malformed array literal".
 */
function rpcArrayLiteral(value: readonly unknown[]): string {
  const parts = value.map((item) => {
    if (item === null || item === undefined) return "NULL";
    if (typeof item === "number" || typeof item === "boolean") return String(item);
    if (typeof item === "string") {
      // Quote when the element would break the {a,b} grammar.
      if (/[{},"\\\s]/.test(item) || item.length === 0) {
        return `"${item.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
      }
      return item;
    }
    // Nested objects/arrays: JSON text as a single quoted element.
    const json = JSON.stringify(item);
    return `"${json.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  });
  return `{${parts.join(",")}}`;
}

export function rpcArgsAsSearchParams(args: Record<string, unknown>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      params.set(key, String(value));
      continue;
    }
    if (Array.isArray(value)) {
      params.set(key, rpcArrayLiteral(value));
      continue;
    }
    params.set(key, JSON.stringify(value));
  }
  return params;
}

export async function callUserRpc(
  fn: string,
  args: Record<string, unknown>,
  token: string,
  env: SupabaseRpcEnv,
  options: CallUserRpcOptions = {},
): Promise<RpcResult> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    apikey: env.SUPABASE_ANON_KEY,
  };
  let url = `${env.SUPABASE_URL}/rest/v1/rpc/${fn}`;
  let init: RequestInit;
  if (options.get) {
    const query = rpcArgsAsSearchParams(args).toString();
    if (query) url += `?${query}`;
    headers.Accept = "application/json";
    init = { method: "GET", headers, signal: AbortSignal.timeout(RPC_TIMEOUT_MS) };
  } else {
    headers["Content-Type"] = "application/json";
    init = {
      method: "POST",
      headers,
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    };
  }
  const r = await fetch(url, init);
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

/** A PostgREST table read as the user (RLS applies). `query` is everything after /rest/v1/. */
export async function callUserSelect(query: string, token: string, env: SupabaseRpcEnv): Promise<RpcResult> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${query}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
    },
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  const data = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, data };
}

/** A PostgREST write as the user (RLS applies); asks for no representation back. */
export async function callUserWrite(
  method: "POST" | "PATCH" | "DELETE",
  query: string,
  body: unknown,
  token: string,
  env: SupabaseRpcEnv,
): Promise<RpcResult> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${query}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=minimal",
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  await r.body?.cancel().catch(() => {});
  return { ok: r.ok, status: r.status, data: null };
}
