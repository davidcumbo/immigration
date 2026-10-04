/**
 * One PostgREST RPC call made AS THE USER: their JWT goes in Authorization, so auth.uid()
 * inside a SECURITY DEFINER function is the caller and RLS applies to SECURITY INVOKER ones.
 *
 * Shared by the route handlers in worker/index.ts and the AI modules under worker/ai/, so the
 * money paths (consume/refund, begin/settle/release a turn) all go through one implementation
 * with one timeout. Never used with a service-role key — this Worker holds none.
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

export async function callUserRpc(
  fn: string,
  args: Record<string, unknown>,
  token: string,
  env: SupabaseRpcEnv,
): Promise<RpcResult> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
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
