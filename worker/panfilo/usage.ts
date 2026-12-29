/**
 * Cost accounting for the Panfilo case path (Fase 0, C-2).
 *
 * The v2 journey chat reserves before the model runs (worker/ai/usage.ts:
 * ai_begin_turn → ai_settle_turn / ai_release_turn). The Panfilo path
 * enqueued LLM turns with no reservation at all, so one authenticated user
 * could spend without a ceiling. This module gives the two Panfilo entries
 * (POST /api/panfilo/case/message and POST /api/ai/turn → delegateAgentTurn)
 * the same shape:
 *
 *   reservePanfiloTurn  — BEFORE the queue send. No reservation, no model call.
 *   settlePanfiloTurn   — after the runtime answers, from the queue consumer.
 *   releasePanfiloTurn  — when the turn dies without an answer.
 *
 * The consumer settles with the member's JWT, read from the CaseSessionDO
 * (/tool-auth) while the turn lock is still held. That token is only stored
 * for the runtime path (delegateAgentTurn passes it as tool-auth); when it
 * is not there the settlement is DEFERRED, never faked: the database
 * lazily settles the expired hold at the reserved amount on the member's
 * next ai_begin_turn (ai_settle_expired_turns). The hold is sized to the
 * real turn (~1 credit at Haiku rates), so the deferred case overcharges
 * by at most that. Settle/release are best-effort and never throw: a
 * settlement failure must not drop a delivered answer.
 */

import { AI_FEATURE, beginTurn, releaseTurn, settleTurn, type BeginTurnResult } from "../ai/usage";
import { CASE_SESSION_USER_HEADER } from "./caseSession";
import type { PanfiloChatEventV1 } from "./types";

export interface PanfiloUsageEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  CASE_SESSION?: DurableObjectNamespace;
}

/** The model the AI Runtime calls for a Panfilo turn (worker-ai/index.ts default). */
export const PANFILO_MODEL_ID = "claude-haiku-5-5";
/** The runtime caps one model answer at 1 024 output tokens. */
export const PANFILO_MAX_OUTPUT_TOKENS = 1_024;

/**
 * Input tokens the hold is priced on: the member's message, the queued member
 * context, and ~1 500 chars of system prompt. Same /3 sizing the v2 chat uses.
 */
export function estimatePanfiloInputTokens(message: string, memberContext?: unknown): number {
  const contextChars = memberContext === undefined ? 0 : JSON.stringify(memberContext).length;
  return Math.max(1, Math.ceil((message.length + contextChars + 1_500) / 3));
}

function log(msg: string, extra: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ msg, ...extra }));
}

/** Reserve the most this turn can cost, before it is enqueued. Fail-closed. */
export async function reservePanfiloTurn(
  token: string,
  env: PanfiloUsageEnv,
  input: { message: string; memberContext?: unknown },
): Promise<BeginTurnResult> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !token) {
    return { ok: false, kind: "unavailable", status: 503 };
  }
  return beginTurn(
    token,
    {
      feature: AI_FEATURE.chat,
      modelId: PANFILO_MODEL_ID,
      estimatedInputTokens: estimatePanfiloInputTokens(input.message, input.memberContext),
      maxOutputTokens: PANFILO_MAX_OUTPUT_TOKENS,
    },
    { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY },
  );
}

/** Map a failed reservation to the HTTP answer the entry points return. */
export function panfiloLimitResponse(result: Extract<BeginTurnResult, { ok: false }>): Response {
  const headers = { "content-type": "application/json; charset=utf-8" };
  if (result.kind === "limit") {
    return new Response(
      JSON.stringify({
        error: "AI_LIMIT",
        limit_type: result.limit.type,
        resets_at: result.limit.resetsAt,
        plan: result.limit.planName,
      }),
      { status: 429, headers: { ...headers, "Retry-After": "3600" } },
    );
  }
  if (result.kind === "compliance") {
    return new Response(
      JSON.stringify({ error: "O assistente de IA está temporariamente indisponível." }),
      { status: 423, headers },
    );
  }
  if (result.kind === "auth") {
    return new Response(JSON.stringify({ error: "UNAUTHORIZED" }), { status: 401, headers });
  }
  if (result.kind === "invalid") {
    return new Response(JSON.stringify({ error: "INVALID_PAYLOAD" }), { status: 400, headers });
  }
  return new Response(
    JSON.stringify({ error: "O assistente de IA está temporariamente indisponível." }),
    { status: 503, headers },
  );
}

/**
 * The member JWT for this open turn, from the CaseSessionDO. Null when the
 * turn did not store one (the /api/panfilo/case/message entry does not pass
 * tool-auth) or the lock already closed. Never throws.
 */
async function fetchMemberToken(event: PanfiloChatEventV1, env: PanfiloUsageEnv): Promise<string | null> {
  try {
    if (!env.CASE_SESSION) return null;
    const stub = env.CASE_SESSION.get(env.CASE_SESSION.idFromName(`case:${event.case_id}`));
    const res = await stub.fetch("https://panfilo.internal/tool-auth", {
      method: "GET",
      headers: { [CASE_SESSION_USER_HEADER]: event.user_id },
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { token?: unknown } | null;
    return typeof data?.token === "string" && data.token.length >= 20 ? data.token : null;
  } catch {
    return null;
  }
}

/** Rough token counts from text length; the settlement is marked estimated. */
function estimatedUsage(event: PanfiloChatEventV1, answerText: string): { inputTokens: number; outputTokens: number } {
  const contextChars =
    event.payload.member_context === undefined ? 0 : JSON.stringify(event.payload.member_context).length;
  return {
    inputTokens: Math.max(1, Math.ceil((event.payload.message.length + contextChars + 1_500) / 4)),
    outputTokens: Math.max(1, Math.ceil(answerText.length / 4)),
  };
}

/**
 * Settle the turn's hold from what was delivered. Best-effort: when the
 * member token is unavailable the hold is left for the database's lazy
 * expiry (ai_settle_expired_turns settles it at the reserved amount on the
 * member's next turn). Never throws.
 */
export async function settlePanfiloTurn(
  event: PanfiloChatEventV1,
  env: PanfiloUsageEnv,
  answerText: string,
): Promise<boolean> {
  try {
    if (!event.reservation_id) return false;
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
      log("panfilo_turn_settle_deferred", { event_id: event.event_id, reason: "supabase_unbound" });
      return false;
    }
    const token = await fetchMemberToken(event, env);
    if (!token) {
      log("panfilo_turn_settle_deferred", { event_id: event.event_id, reason: "tool_auth_missing" });
      return false;
    }
    const counted = estimatedUsage(event, answerText);
    const settled = await settleTurn(
      token,
      {
        reservationId: event.reservation_id,
        inputTokens: counted.inputTokens,
        outputTokens: counted.outputTokens,
        modelId: PANFILO_MODEL_ID,
        tokensEstimated: true,
        promptVersion: "panfilo-case@1",
      },
      { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY },
    );
    if (!settled.ok) {
      log("panfilo_turn_settle_failed", { event_id: event.event_id, status: settled.status });
    }
    return settled.ok;
  } catch {
    log("panfilo_turn_settle_failed", { event_id: event.event_id });
    return false;
  }
}

/** Return the whole hold when the turn produced nothing. Best-effort, never throws. */
export async function releasePanfiloTurn(
  event: PanfiloChatEventV1,
  env: PanfiloUsageEnv,
  reason: string,
): Promise<boolean> {
  try {
    if (!event.reservation_id) return false;
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
      log("panfilo_turn_release_deferred", { event_id: event.event_id, reason: "supabase_unbound" });
      return false;
    }
    const token = await fetchMemberToken(event, env);
    if (!token) {
      log("panfilo_turn_release_deferred", { event_id: event.event_id, reason: "tool_auth_missing" });
      return false;
    }
    const released = await releaseTurn(
      token,
      event.reservation_id,
      reason,
      { SUPABASE_URL: env.SUPABASE_URL, SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY },
    );
    if (!released.ok) {
      log("panfilo_turn_release_failed", { event_id: event.event_id, status: released.status });
    }
    return released.ok;
  } catch {
    log("panfilo_turn_release_failed", { event_id: event.event_id });
    return false;
  }
}
