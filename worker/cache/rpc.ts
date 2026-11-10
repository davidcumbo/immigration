import type { RedisEnv } from './redis';

export interface RpcEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  RATE_LIMITER?: DurableObjectNamespace;
}

/**
 * Shard the shared-read coordinator so page 0 / page 7 / story X do not share one
 * global semaphore of 3. Same function+key still stampede-protects identical misses.
 */
export function sharedReadShardName(functionName: string, body: Record<string, unknown>): string {
  const parts = [functionName];
  for (const key of ['p_page', 'p_turismo_cursor', 'p_story_id', 'p_user_id', 'p_profile_id', 'p_short_id', 'p_path_id'] as const) {
    const value = body[key];
    if (value !== undefined && value !== null && value !== '') parts.push(String(value));
  }
  return `shared-read-rpc:v1:${parts.join(':')}`;
}

/** One authenticated PostgREST round-trip. The caller JWT preserves SECURITY INVOKER RLS. */
export async function callJsonRpc(
  env: RpcEnv,
  token: string,
  functionName: string,
  body: Record<string, unknown>,
  resource: string,
): Promise<unknown> {
  const requestInit: RequestInit = {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  };

  // Production funnels cache-miss RPCs through Durable Object shards (one semaphore
  // per function+key). The JWT stays request-scoped and is never persisted.
  const response = env.RATE_LIMITER
    ? await env.RATE_LIMITER.get(env.RATE_LIMITER.idFromName(sharedReadShardName(functionName, body))).fetch(
        'https://rpc-coordinator/shared-read-rpc',
        {
          ...requestInit,
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ functionName, body }),
        },
      )
    : await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${functionName}`, requestInit);
  if (!response.ok) throw new Error(`${resource}_rpc_${response.status}`);
  return response.json();
}
