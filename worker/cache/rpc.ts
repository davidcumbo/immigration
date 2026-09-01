import type { RedisEnv } from './redis';

export interface RpcEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

/** One authenticated PostgREST round-trip. The caller JWT preserves SECURITY INVOKER RLS. */
export async function callJsonRpc(
  env: RpcEnv,
  token: string,
  functionName: string,
  body: Record<string, unknown>,
  resource: string,
): Promise<unknown> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${functionName}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`${resource}_rpc_${response.status}`);
  return response.json();
}
