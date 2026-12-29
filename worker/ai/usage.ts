import { PREMIUM_CHAT_MODEL, PREMIUM_LONG_CONTEXT_TOKENS } from "./premiumChat";
import { callUserRpc, type SupabaseRpcEnv } from "../supabaseRpc";

/**
 * Typed wrappers for the token-metered turn RPCs (supabase/migrations/…_ai_token_metering.sql).
 *
 *   beginTurn    → ai_begin_turn    (reserve the most the turn can cost, before the model runs)
 *   settleTurn   → ai_settle_turn   (charge what the provider reported, never above the hold)
 *   releaseTurn  → ai_release_turn  (the model produced nothing: return the whole hold)
 *
 * Every call runs as the user (their JWT), so the database scopes it with auth.uid().
 * Anything this module does not recognise FAILS CLOSED: an unknown error from beginTurn is
 * "unavailable", never "go ahead" — a broken money path must stop paid calls, not let them
 * through. Settle and release are idempotent in the database, so they are retried on
 * transient failures. A turn's hold is kept with its lock (assistant.ts, /turn/reserved): if the
 * turn dies before settling it, the member's next turn RELEASES it — in the member's favour, even
 * when some text had been shown. Only a hold no turn ever reclaims expires, settled at the
 * reserved amount.
 */

/**
 * The ledger's `feature` values (ai_usage_events.feature and the ai price rows), by what they
 * meter: the chat, a one-shot generation and a vision call. The stored values are fixed by the
 * database; the code names them here.
 */
export const AI_FEATURE = { chat: "glm_chat", generate: "gemini_generate", vision: "gemini_vision" } as const;
export type AIFeature = (typeof AI_FEATURE)[keyof typeof AI_FEATURE];

export interface BeginTurnInput {
  feature: string;
  modelId: string;
  estimatedInputTokens: number;
  maxOutputTokens: number;
}

export interface TurnLimit {
  type: "session" | "week" | "advanced" | "credits";
  resetsAt: string | null;
  planCode: string | null;
  planName: string | null;
  sessionLimit: number;
  weeklyLimit: number;
  weeklyAdvancedLimit: number;
  cost: number;
  balance: number;
}

export type BeginTurnResult =
  | { ok: true; reservationId: string; heldUnits: number; source: "plan" | "credits"; limitHit: string | null; usage: unknown }
  | { ok: false; kind: "limit"; status: 429; limit: TurnLimit }
  | { ok: false; kind: "compliance"; status: 423 }
  | { ok: false; kind: "auth"; status: 401 }
  | { ok: false; kind: "invalid"; status: 400 }
  | { ok: false; kind: "unavailable"; status: 503 };

export interface SettleTurnInput {
  reservationId: string;
  inputTokens: number;
  outputTokens: number;
  /** The model that actually answered, when a fallback replaced the reserved one. */
  modelId?: string | null;
  /** True when the provider reported no usage and the counts are estimates. */
  tokensEstimated?: boolean;
  promptVersion?: string | null;
}

export type SettleTurnResult =
  | { ok: true; settledUnits: number; returnedUnits: number; alreadySettled: boolean; usage: unknown }
  | { ok: false; status: number };

export type ReleaseTurnResult =
  | { ok: true; returnedUnits: number; alreadySettled: boolean; usage: unknown }
  | { ok: false; status: number };

const LIMIT_TYPES = new Set(["session", "week", "advanced", "credits"]);

/** A D0005 refusal's DETAIL, read the same way for a member and for an organization (worker/business/panfilo/usage.ts). */
export function parseLimit(details: unknown): TurnLimit {
  let detail: Record<string, unknown> = {};
  try {
    // PostgREST returns the D0005 DETAIL as a parsed JSON object (callUserRpc
    // does r.json()); a string is only the defensive case. An object used to
    // fall through to {} here, so every limit read back as "credits".
    if (typeof details === "string") detail = JSON.parse(details);
    else if (details && typeof details === "object" && !Array.isArray(details)) {
      detail = details as Record<string, unknown>;
    }
  } catch {
    // A malformed DETAIL still means "limit reached"; report it with empty numbers.
  }
  const type = LIMIT_TYPES.has(String(detail.limit_type)) ? (String(detail.limit_type) as TurnLimit["type"]) : "credits";
  return {
    type,
    resetsAt: typeof detail.resets_at === "string" ? detail.resets_at : null,
    planCode: typeof detail.plan_code === "string" ? detail.plan_code : null,
    planName: typeof detail.plan_name === "string" ? detail.plan_name : null,
    sessionLimit: Number(detail.session_limit ?? 0),
    weeklyLimit: Number(detail.weekly_limit ?? 0),
    weeklyAdvancedLimit: Number(detail.weekly_advanced_limit ?? 0),
    cost: Number(detail.cost ?? 0),
    balance: Number(detail.balance ?? 0),
  };
}

/** Tokens are integers within what the database accepts; anything else is clamped to 0. */
export function tokenCount(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.min(Math.trunc(value), 2_000_000) : 0;
}

/**
 * Input tokens the hold is priced on. A prompt already near the long-context threshold is held at
 * that rate, so a count that lands just over it is covered; the settlement still uses the real count.
 */
export function reservedInputTokens(modelId: string, estimated: number): number {
  const count = tokenCount(estimated);
  if (modelId === PREMIUM_CHAT_MODEL && count > PREMIUM_LONG_CONTEXT_TOKENS * 0.8) {
    return Math.max(count, PREMIUM_LONG_CONTEXT_TOKENS + 1);
  }
  return count;
}

export async function beginTurn(token: string, input: BeginTurnInput, env: SupabaseRpcEnv): Promise<BeginTurnResult> {
  let result;
  try {
    result = await callUserRpc("ai_begin_turn", {
      p_feature: input.feature,
      p_model_id: input.modelId,
      p_estimated_input_tokens: reservedInputTokens(input.modelId, input.estimatedInputTokens),
      p_max_output_tokens: Math.max(1, tokenCount(input.maxOutputTokens)),
    }, token, env);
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
    case "42501":
      return { ok: false, kind: "auth", status: 401 };
    case "P0002":
    case "22023":
      return { ok: false, kind: "invalid", status: 400 };
    default:
      console.error(JSON.stringify({ event: "ai_begin_turn_failed", status: result.status, code: data?.code ?? null }));
      return { ok: false, kind: "unavailable", status: 503 };
  }
}

const RETRY_DELAYS_MS = [250, 1_000, 3_000] as const;
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Retries only failures that can succeed later: network errors, 408/429 and 5xx. */
async function withRetry(
  call: () => Promise<{ ok: boolean; status: number; data: any }>,
  sleep: (ms: number) => Promise<void>,
): Promise<{ ok: boolean; status: number; data: any }> {
  let last: { ok: boolean; status: number; data: any } = { ok: false, status: 0, data: null };
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      last = await call();
      if (last.ok) return last;
      const transient = last.status === 408 || last.status === 429 || last.status >= 500;
      if (!transient) return last;
    } catch {
      last = { ok: false, status: 0, data: null };
    }
    if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
  }
  return last;
}

export async function settleTurn(
  token: string,
  input: SettleTurnInput,
  env: SupabaseRpcEnv,
  sleep: (ms: number) => Promise<void> = defaultSleep,
): Promise<SettleTurnResult> {
  const result = await withRetry(() => callUserRpc("ai_settle_turn", {
    p_reservation_id: input.reservationId,
    p_input_tokens: tokenCount(input.inputTokens),
    p_output_tokens: tokenCount(input.outputTokens),
    p_model_id: input.modelId ?? null,
    p_tokens_estimated: input.tokensEstimated === true,
    p_prompt_version: input.promptVersion ? String(input.promptVersion).slice(0, 64) : null,
  }, token, env), sleep);

  if (result.ok && result.data?.success) {
    return {
      ok: true,
      settledUnits: Number(result.data.settled_units ?? 0),
      returnedUnits: Number(result.data.returned_units ?? 0),
      alreadySettled: result.data.already_settled === true,
      usage: result.data.usage ?? null,
    };
  }
  console.error(JSON.stringify({ event: "ai_settle_turn_failed", status: result.status, code: result.data?.code ?? null }));
  return { ok: false, status: result.status };
}

export async function releaseTurn(
  token: string,
  reservationId: string,
  reason: string,
  env: SupabaseRpcEnv,
  sleep: (ms: number) => Promise<void> = defaultSleep,
): Promise<ReleaseTurnResult> {
  const result = await withRetry(() => callUserRpc("ai_release_turn", {
    p_reservation_id: reservationId,
    p_reason: reason.slice(0, 200),
  }, token, env), sleep);

  if (result.ok && result.data?.success) {
    return {
      ok: true,
      returnedUnits: Number(result.data.returned_units ?? 0),
      alreadySettled: result.data.already_settled === true,
      usage: result.data.usage ?? null,
    };
  }
  console.error(JSON.stringify({ event: "ai_release_turn_failed", status: result.status, code: result.data?.code ?? null }));
  return { ok: false, status: result.status };
}
