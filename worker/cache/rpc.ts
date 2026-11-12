import type { RedisEnv } from './redis';
import { RPC_TIMEOUT_MS, buildRpcRequest, shouldUseReplicaGet, type RpcResult } from '../supabaseRpc';

export interface RpcEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  RATE_LIMITER?: DurableObjectNamespace;
}

export interface SharedServiceRpcEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RATE_LIMITER?: DurableObjectNamespace;
}

/**
 * The service-role reads the shared-read semaphore runs (worker/index.ts
 * SHARED_READ_SERVICE_RPC_FUNCTIONS): functions granted to service_role only, whose answer is
 * identical for every viewer and therefore shared through the cache.
 */
export type SharedServiceRpcFunction = 'booking_slots_shared';

/** Bounds the queue wait in the semaphore plus the upstream call behind it. */
const SHARED_READ_TIMEOUT_MS = 30_000;

/**
 * Shard the shared-read coordinator so page 0 / page 7 / story X do not share one
 * global semaphore. Same function+key still stampede-protects identical misses.
 */
export function sharedReadShardName(functionName: string, body: Record<string, unknown>): string {
  const parts = [functionName];
  for (const key of ['p_page', 'p_turismo_cursor', 'p_story_id', 'p_user_id', 'p_profile_id', 'p_short_id', 'p_path_id'] as const) {
    const value = body[key];
    if (value !== undefined && value !== null && value !== '') parts.push(String(value));
  }
  return `shared-read-rpc:v1:${parts.join(':')}`;
}

/**
 * Production funnels cache-miss RPCs through Durable Object shards (concurrency 24 per shard).
 * KV has no stampede lock, so this bounds concurrent identical misses across every colo.
 */
function viaSemaphore(namespace: DurableObjectNamespace, functionName: string, body: Record<string, unknown>, token: string | null): Promise<Response> {
  return namespace.get(namespace.idFromName(sharedReadShardName(functionName, body))).fetch('https://rpc-coordinator/shared-read-rpc', {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ functionName, body }),
    signal: AbortSignal.timeout(SHARED_READ_TIMEOUT_MS),
  });
}

/**
 * One PostgREST RPC call with the headers its caller chose: the only direct request this file
 * makes, used where no semaphore object is bound (tests, local dev). Shared reads prefer GET
 * so the `-all` load balancer can route them to a Read Replica.
 */
function directRpc(
  env: { SUPABASE_URL: string },
  functionName: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<Response> {
  const { url, init } = buildRpcRequest(
    env.SUPABASE_URL,
    functionName,
    body,
    headers,
    shouldUseReplicaGet(functionName),
    timeoutMs,
  );
  return fetch(url, init);
}

/** One authenticated PostgREST round-trip. The caller JWT preserves SECURITY INVOKER RLS. */
export async function callJsonRpc(
  env: RpcEnv,
  token: string,
  functionName: string,
  body: Record<string, unknown>,
  resource: string,
): Promise<unknown> {
  // The JWT remains request-scoped and is only forwarded in memory; the object never persists it.
  const response = env.RATE_LIMITER
    ? await viaSemaphore(env.RATE_LIMITER, functionName, body, token)
    : await directRpc(
        env,
        functionName,
        { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
        body,
        SHARED_READ_TIMEOUT_MS,
      );
  if (!response.ok) throw new Error(`${resource}_rpc_${response.status}`);
  return response.json();
}

/**
 * A service-role read through the same semaphore. No caller token travels: the object holds the
 * service key and authenticates upstream itself, so this is the only way the Worker reaches
 * these functions and the key is never used under another name. Without the binding (tests,
 * local dev) it calls PostgREST directly with that key, as callJsonRpc does with the caller's.
 *
 * RESOLVES on a non-2xx (503 queue full or key missing, 504 timeout, PostgREST's own answer):
 * every use checks `ok`. A network failure rejects.
 */
export async function callSharedServiceRpc(
  env: SharedServiceRpcEnv,
  functionName: SharedServiceRpcFunction,
  body: Record<string, unknown>,
): Promise<RpcResult> {
  let response: Response;
  if (env.RATE_LIMITER) {
    response = await viaSemaphore(env.RATE_LIMITER, functionName, body, null);
  } else {
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) return { ok: false, status: 503, data: null };
    // No queue stands in front of this call, so the upstream timeout alone is the plain RPC one;
    // the semaphore's longer budget exists to cover its queue wait.
    response = await directRpc(env, functionName, { apikey: key, Authorization: `Bearer ${key}` }, body, RPC_TIMEOUT_MS);
  }
  const data: unknown = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, data };
}
