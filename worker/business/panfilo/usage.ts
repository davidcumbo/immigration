import { parseLimit, tokenCount, type BeginTurnInput, type BeginTurnResult, type ReleaseTurnResult, type SettleTurnInput, type SettleTurnResult } from "../../ai/usage";

/**
 * The money of a Panfilo.ai for business turn (20261106160100_himmih_business_panfilo.sql), in the
 * shapes worker/ai/turn.ts expects — so a business turn is reserved, settled and given back exactly
 * like a member's, on the ORGANIZATION's allowance:
 *
 *   begin   → business_ai_begin_turn    (the platform's session and weekly caps of the plan, then the organization's credits)
 *   settle  → business_ai_settle_turn   (what the provider reported, never above the hold)
 *   release → business_ai_release_turn  (nothing produced: the whole hold back)
 *
 * Every call runs with the member's own Business token: the database checks the role, the switch,
 * the plan and that the reservation is the caller's. Anything unrecognised FAILS CLOSED — a broken
 * money path stops paid calls, it never lets them through.
 */

export type BusinessRpc = (fn: string, args: Record<string, unknown>) => Promise<{ ok: boolean; status: number; data: any }>;

/**
 * What a refused begin means. The route reads the organization's context before the turn starts
 * (business_panfilo_context runs the same checks), so a refusal here is a switch turned off in
 * between or a misconfiguration: "temporarily unavailable", never "your session expired".
 */
export async function beginBusinessTurn(orgId: string, input: BeginTurnInput, rpc: BusinessRpc): Promise<BeginTurnResult> {
  let result: { ok: boolean; status: number; data: any };
  try {
    result = await rpc("business_ai_begin_turn", {
      p_org_id: orgId,
      p_feature: input.feature,
      p_model_id: input.modelId,
      p_estimated_input_tokens: tokenCount(input.estimatedInputTokens),
      p_max_output_tokens: Math.max(1, tokenCount(input.maxOutputTokens)),
    });
  } catch {
    return { ok: false, kind: "unavailable", status: 503 };
  }
  const { ok, data } = result;
  if (ok && data?.success && typeof data.reservation_id === "string") {
    return {
      ok: true,
      reservationId: data.reservation_id,
      heldUnits: Number(data.held_units),
      source: data.source === "plan" ? "plan" : "credits",
      limitHit: typeof data.limit_hit === "string" ? data.limit_hit : null,
      usage: data.status ?? null,
    };
  }
  switch (data?.code) {
    case "D0005":
      return { ok: false, kind: "limit", status: 429, limit: parseLimit(data.details) };
    case "D0006":
      return { ok: false, kind: "compliance", status: 423 };
    case "PGRST301":
      return { ok: false, kind: "auth", status: 401 };
    default:
      if (result.status === 401) return { ok: false, kind: "auth", status: 401 };
      console.error(JSON.stringify({ event: "business_ai_begin_turn_failed", status: result.status, code: data?.code ?? null }));
      return { ok: false, kind: "unavailable", status: 503 };
  }
}

const RETRY_DELAYS_MS = [250, 1_000, 3_000] as const;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Answers that will be the same however often they are asked (PostgREST reports a P0002 as a 500). */
const FINAL_CODES = new Set(["P0002", "42501", "22023", "PGRST301"]);

/** Retries only what can succeed later: a network error, 408, 429 or a 5xx that is not a final answer. */
async function withRetry(call: () => Promise<{ ok: boolean; status: number; data: any }>, sleep: (ms: number) => Promise<void>): Promise<{ ok: boolean; status: number; data: any }> {
  let last: { ok: boolean; status: number; data: any } = { ok: false, status: 0, data: null };
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      last = await call();
      if (last.ok) return last;
      const transient = (last.status === 408 || last.status === 429 || last.status >= 500) && !FINAL_CODES.has(String(last.data?.code ?? ""));
      if (!transient) return last;
    } catch {
      last = { ok: false, status: 0, data: null };
    }
    if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
  }
  return last;
}

export async function settleBusinessTurn(input: SettleTurnInput, rpc: BusinessRpc, sleep: (ms: number) => Promise<void> = defaultSleep): Promise<SettleTurnResult> {
  const result = await withRetry(() => rpc("business_ai_settle_turn", {
    p_reservation_id: input.reservationId,
    p_input_tokens: tokenCount(input.inputTokens),
    p_output_tokens: tokenCount(input.outputTokens),
    p_model_id: input.modelId ?? null,
    p_tokens_estimated: input.tokensEstimated === true,
    p_prompt_version: input.promptVersion ? String(input.promptVersion).slice(0, 64) : null,
  }), sleep);
  if (result.ok && result.data?.success) {
    return {
      ok: true,
      settledUnits: Number(result.data.settled_units ?? 0),
      returnedUnits: Number(result.data.returned_units ?? 0),
      alreadySettled: result.data.already_settled === true,
      usage: result.data.usage ?? null,
    };
  }
  console.error(JSON.stringify({ event: "business_ai_settle_turn_failed", status: result.status, code: result.data?.code ?? null }));
  return { ok: false, status: result.status };
}

export async function releaseBusinessTurn(reservationId: string, reason: string, rpc: BusinessRpc, sleep: (ms: number) => Promise<void> = defaultSleep): Promise<ReleaseTurnResult> {
  const result = await withRetry(() => rpc("business_ai_release_turn", { p_reservation_id: reservationId, p_reason: reason.slice(0, 200) }), sleep);
  if (result.ok && result.data?.success) {
    return {
      ok: true,
      returnedUnits: Number(result.data.returned_units ?? 0),
      alreadySettled: result.data.already_settled === true,
      usage: result.data.usage ?? null,
    };
  }
  console.error(JSON.stringify({ event: "business_ai_release_turn_failed", status: result.status, code: result.data?.code ?? null }));
  return { ok: false, status: result.status };
}

/** The three calls runAssistantTurn makes, for one organization. */
export function businessTurnUsage(orgId: string, rpc: BusinessRpc, sleep: (ms: number) => Promise<void> = defaultSleep) {
  return {
    begin: (input: BeginTurnInput) => beginBusinessTurn(orgId, input, rpc),
    settle: (input: SettleTurnInput) => settleBusinessTurn(input, rpc, sleep),
    release: (reservationId: string, reason: string) => releaseBusinessTurn(reservationId, reason, rpc, sleep),
  };
}
