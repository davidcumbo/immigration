/**
 * One PostgREST RPC call made AS THE USER: their JWT goes in Authorization, so auth.uid()
 * inside a SECURITY DEFINER function is the caller and RLS applies to SECURITY INVOKER ones.
 *
 * Shared by the route handlers in worker/index.ts and the AI modules under worker/ai/, so the
 * money paths (consume/refund, begin/settle/release a turn) all go through one implementation
 * with one timeout. Never used with a service-role key — this Worker holds none.
 *
 * READ vs WRITE. Default is POST (always hits the Primary, even through the `-all` load
 * balancer). Read-only RPCs listed in `REPLICA_SAFE_READ_RPCS` (or `{ get: true }`) use GET so
 * Supabase's API load balancer can geo-route them onto a Read Replica
 * (docs/runbooks/read-replicas.md). Writes and read-your-writes paths must stay POST.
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
   * Omit to follow `REPLICA_SAFE_READ_RPCS`; pass `false` to force Primary POST.
   */
  get?: boolean;
}

/**
 * Read-only RPCs that tolerate replica lag. Auto-GET unless `{ get: false }`.
 * Do NOT add money paths, upload completion, entitlement consume, or anything that must
 * see a row just written on Primary.
 */
export const REPLICA_SAFE_READ_RPCS: ReadonlySet<string> = new Set([
  // Shared cache leaves / feed
  'get_cached_feed_page',
  'get_cached_profile_view',
  'get_cached_business_suggestions',
  'get_story_comments',
  'get_cached_short_context',
  'get_cached_short_hub',
  'booking_slots_shared',
  'feed_ranker_settings',
  'feed_pool_posts',
  'feed_pool_stories',
  'feed_pool_shorts_viral',
  'feed_viewer_vector',
  'feed_hydrate_posts',
  'feed_page_overlay',
  'feed_viewer_overlay',
  'feed_follower_page',
  'feed_follower_count',
  // Blocks / playback / search
  'rec_blocked_among',
  'users_are_blocked',
  'shorts_playback_facts',
  'shorts_get_one',
  'search_query_v1',
  'search_hydrate_v1',
  'search_suggest_v1',
  'search_candidates_v1',
  // Session / authz reads
  'session_pulse',
  'session_bootstrap',
  'has_pending_compliance',
  'is_admin',
  'worker_has_permission',
  'ai_can_manage',
  'ai_source_facts_admin_list',
  'ai_source_refresh_status',
  'fin_ads_revenue_summary',
  'fin_ads_revenue_timeseries',
  'shorts_can_manage_page',
  'shorts_can_moderate',
  'rec_get_config',
  'rec_similar_to_seed',
  'feed_group_topics',
  'profile_stories_page',
  // Product reads
  'mentoring_upcoming',
  'immitrip_entitlements',
  'immigration_assessment_get',
  'relocation_dashboard_v1',
  'relocation_case_invitations',
  'panfilo_requests_mine',
  'panfilo_requests_export_mine',
  'talent_list_open_jobs',
  'messages_inbox',
  'group_stories_page',
  'group_content_page',
]);

/** Whether this RPC should use GET against the `-all` load balancer. */
export function shouldUseReplicaGet(fn: string, options: CallUserRpcOptions = {}): boolean {
  if (options.get === false) return false;
  if (options.get === true) return true;
  return REPLICA_SAFE_READ_RPCS.has(fn);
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

/** Build a PostgREST RPC request (GET → replica-eligible; POST → Primary). */
export function buildRpcRequest(
  baseUrl: string,
  fn: string,
  args: Record<string, unknown>,
  headers: Record<string, string>,
  useGet: boolean,
  timeoutMs: number = RPC_TIMEOUT_MS,
): { url: string; init: RequestInit } {
  if (useGet) {
    const query = rpcArgsAsSearchParams(args).toString();
    return {
      url: `${baseUrl}/rest/v1/rpc/${fn}${query ? `?${query}` : ''}`,
      init: {
        method: 'GET',
        headers: { ...headers, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      },
    };
  }
  return {
    url: `${baseUrl}/rest/v1/rpc/${fn}`,
    init: {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(timeoutMs),
    },
  };
}

export async function callUserRpc(
  fn: string,
  args: Record<string, unknown>,
  token: string,
  env: SupabaseRpcEnv,
  options: CallUserRpcOptions = {},
): Promise<RpcResult> {
  const { url, init } = buildRpcRequest(
    env.SUPABASE_URL,
    fn,
    args,
    {
      Authorization: `Bearer ${token}`,
      apikey: env.SUPABASE_ANON_KEY,
    },
    shouldUseReplicaGet(fn, options),
  );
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
