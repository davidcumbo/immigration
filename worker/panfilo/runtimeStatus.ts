/**
 * Admin → Panfilo.ai: live runtime flag + apps/ai health (owner, 2026-11-14).
 * PANFILO_RUNTIME stays on; this surface shows whether the 100k path is healthy.
 */
import { runtimeOwnsTurn } from "./runtimeTurn";

export interface PanfiloRuntimeStatus {
  runtime: "on" | "off" | "unknown";
  owns_turn: boolean;
  queue_bound: boolean;
  ai: {
    reachable: boolean;
    status: string | null;
    graph: string | null;
    graph_error: string | null;
    service: string | null;
  };
}

const DEFAULT_AI_HEALTH_URL = "https://immigration-ai.edximmigration7.workers.dev/healthz";

export async function panfiloRuntimeStatusForStaff(
  env: {
    PANFILO_RUNTIME?: string;
    PANFILO_AI_CHAT_QUEUE?: unknown;
    PANFILO_AI_HEALTH_URL?: string;
    /** Service binding to immigration-ai — preferred (workers.dev same-zone fetch is blocked). */
    AI_RUNTIME?: Fetcher;
  },
  userRpc: (fn: string, args?: Record<string, unknown>) => Promise<{ ok: boolean; data: unknown }>,
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: number; body: { data?: PanfiloRuntimeStatus; error?: string } }> {
  const gate = await userRpc("ai_can_manage", {});
  if (!gate.ok || gate.data !== true) return { status: 404, body: { error: "Not found." } };

  const runtimeRaw = (env.PANFILO_RUNTIME || "").trim().toLowerCase();
  const runtime: PanfiloRuntimeStatus["runtime"] =
    runtimeRaw === "on" ? "on" : runtimeRaw === "off" ? "off" : "unknown";
  const queue_bound = !!env.PANFILO_AI_CHAT_QUEUE;
  const owns_turn = runtimeOwnsTurn(env);

  const healthUrl = (env.PANFILO_AI_HEALTH_URL || DEFAULT_AI_HEALTH_URL).trim();
  let ai: PanfiloRuntimeStatus["ai"] = {
    reachable: false,
    status: null,
    graph: null,
    graph_error: null,
    service: null,
  };
  try {
    const signal = AbortSignal.timeout(8_000);
    const res = env.AI_RUNTIME
      ? await env.AI_RUNTIME.fetch("https://immigration-ai.internal/healthz", { method: "GET", signal })
      : await fetchImpl(healthUrl, { method: "GET", signal });
    const body = (await res.json().catch(() => null)) as {
      status?: unknown;
      graph?: unknown;
      graph_error?: unknown;
      service?: unknown;
    } | null;
    if (res.ok && body) {
      ai = {
        reachable: true,
        status: typeof body.status === "string" ? body.status : null,
        graph: typeof body.graph === "string" ? body.graph : null,
        graph_error: typeof body.graph_error === "string" ? body.graph_error.slice(0, 240) : null,
        service: typeof body.service === "string" ? body.service : null,
      };
    }
  } catch {
    /* leave unreachable */
  }

  return {
    status: 200,
    body: {
      data: { runtime, owns_turn, queue_bound, ai },
    },
  };
}
