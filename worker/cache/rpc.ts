import type { RedisEnv } from './redis';

export interface RpcEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  RATE_LIMITER?: DurableObjectNamespace;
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

  // Production funnels all cache-miss RPCs through one Durable Object instance. It is a
  // global, bounded semaphore for these three shared reads. The JWT remains request-scoped
  // and is only forwarded in memory; it is never persisted by the object.
  const response = env.RATE_LIMITER
    ? await env.RATE_LIMITER.get(env.RATE_LIMITER.idFromName('shared-read-rpc:v1')).fetch(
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
