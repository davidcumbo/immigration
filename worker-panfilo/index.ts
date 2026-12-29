/**
 * immigration-panfilo — Cloudflare Queue consumer for Panfilo AI chat events.
 *
 * Consumes `panfilo-ai-chat-realtime`, POSTs to the dedicated FastAPI AI Runtime,
 * then notifies the CaseSessionDO with a redacted status event for SSE.
 * Never runs LangGraph / OCR / LLM work in this Worker.
 *
 * Fase 0 notes:
 * - The runtime's answer is delivered as returned. The edge no longer strips
 *   the visa non-guarantee warning or rewrites refusals (C-9): the warning
 *   is a safety guard of ADR 001 §5, not a defect to repair.
 * - A turn that exhausts its retries, or fails without retry, notifies the
 *   case with a visible `agent_error` and releases its cost reservation
 *   instead of dying in silence (C-3, C-2).
 * - Poison events are logged with a shape diagnostic and retried so they
 *   land in the DLQ for inspection instead of being acked away (C-3).
 * - The DLQs have their own consumers (wrangler.panfilo.jsonc): a well-formed
 *   dead letter notifies the case; anything else is logged and acked.
 */

import {
  CASE_SESSION_USER_HEADER,
  CASE_SESSION_TENANT_HEADER,
} from "../worker/panfilo/caseSession";
import { isPanfiloChatEventV1, type PanfiloChatEventV1 } from "../worker/panfilo/types";
import { assistantLane } from "../worker/panfilo/message";
import { readRuntimeLine } from "../worker/panfilo/runtimeLines";
import { drainThreadTokens, threadIdFromEvent } from "../worker/panfilo/redisTokens";
import { releasePanfiloTurn, settlePanfiloTurn } from "../worker/panfilo/usage";

export { CaseSessionDO } from "../worker/panfilo/caseSession";

interface Env {
  CASE_SESSION?: DurableObjectNamespace;
  /** Service binding to immigration-ai. Required in production (workers.dev same-zone fetch is blocked). */
  AI_RUNTIME?: Fetcher;
  AI_RUNTIME_URL?: string;
  AI_RUNTIME_SHARED_SECRET?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  /** Cost settlement (ai_settle_turn / ai_release_turn) runs as the member. */
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

class RetryableError extends Error {}

const RUNTIME_WAIT_MS = 120_000;

/** Retries configured per queue in wrangler.panfilo.jsonc. */
const MAX_RETRIES_BY_QUEUE: Record<string, number> = {
  "panfilo-ai-chat-realtime": 10,
  "panfilo-ai-documents": 5,
};
const DEFAULT_MAX_RETRIES = 10;

const DLQ_QUEUES = new Set(["panfilo-ai-chat-realtime-dlq", "panfilo-ai-documents-dlq"]);

function logError(msg: string, extra: Record<string, unknown> = {}): void {
  console.error(JSON.stringify({ msg, ...extra }));
}

/** Which shape check a poison event failed — a code, never content. */
function poisonReason(body: unknown): string {
  if (!body || typeof body !== "object") return "not_an_object";
  const b = body as Record<string, unknown>;
  if (b.version !== 1) return "bad_version";
  if (typeof b.event_id !== "string") return "bad_event_id";
  if (typeof b.tenant_id !== "string") return "bad_tenant_id";
  if (typeof b.case_id !== "string") return "bad_case_id";
  if (typeof b.user_id !== "string") return "bad_user_id";
  if (typeof b.idempotency_key !== "string") return "bad_idempotency_key";
  if (typeof b.created_at !== "string") return "bad_created_at";
  if (b.agent !== "trip_agent" && b.agent !== "business_agent") return "bad_agent";
  const p = b.payload;
  if (!p || typeof p !== "object") return "bad_payload";
  const payload = p as Record<string, unknown>;
  if (typeof payload.message !== "string" || !payload.message) return "bad_message";
  if (typeof payload.conversation_id !== "string" || !payload.conversation_id) return "bad_conversation_id";
  return "unknown_shape";
}

async function forwardToAiRuntime(
  event: PanfiloChatEventV1,
  env: Env,
  live: { ndjsonTokens: boolean } = { ndjsonTokens: false },
): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RUNTIME_WAIT_MS);
  try {
    return await readRuntime(event, env, controller.signal, live);
  } catch (error) {
    if (error instanceof RetryableError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new RetryableError("ai_runtime_timeout");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function callAiRuntime(env: Env, path: string, init: RequestInit): Promise<Response> {
  if (env.AI_RUNTIME) {
    return env.AI_RUNTIME.fetch(`https://immigration-ai.internal${path}`, init);
  }
  const base = (env.AI_RUNTIME_URL || "").replace(/\/$/, "");
  if (!base) {
    throw new Error("AI_RUNTIME_UNBOUND");
  }
  return fetch(`${base}${path}`, init);
}

async function readRuntime(
  event: PanfiloChatEventV1,
  env: Env,
  signal: AbortSignal,
  live: { ndjsonTokens: boolean },
): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (env.AI_RUNTIME_SHARED_SECRET) {
    headers.authorization = `Bearer ${env.AI_RUNTIME_SHARED_SECRET}`;
  }
  const res = await callAiRuntime(env, "/v1/queue/ai-chat-realtime", {
    method: "POST",
    headers,
    body: JSON.stringify(event),
    signal,
  });
  // 403/404: same-zone workers.dev block or cold container — retry, do not fail the case.
  if (res.status === 403 || res.status === 404 || res.status === 429 || res.status >= 500) {
    throw new RetryableError(`ai_runtime_${res.status}`);
  }
  if (!res.ok) {
    throw new Error(`ai_runtime_${res.status}`);
  }
  const type = res.headers.get("content-type") || "";
  if (!type.includes("ndjson") || !res.body) {
    return (await res.json().catch(() => ({}))) as Record<string, unknown>;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: Record<string, unknown> | null = null;
  const take = async (line: string) => {
    const parsed = readRuntimeLine(line);
    if (parsed.kind === "token") {
      // Stream tokens to the case as they arrive. The answer is delivered
      // exactly as the runtime wrote it — including any safety refusal or
      // visa non-guarantee warning (C-9: the edge rewrites nothing).
      live.ndjsonTokens = true;
      await pushSession(event, env, `${event.event_id}:token:${parsed.index}`, "token", {
        text: parsed.text,
        index: parsed.index,
        lane: assistantLane(event.payload.intent),
      });
      return;
    }
    if (parsed.kind === "result") {
      result = parsed.payload;
      return;
    }
    if (parsed.kind === "error") {
      if (parsed.retryable) throw new RetryableError("ai_runtime_stream");
      throw new Error("ai_runtime_stream");
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) await take(line);
  }
  if (buffer.trim()) await take(buffer);
  if (!result) throw new RetryableError("ai_runtime_empty");
  // Tokens already reached the case above; keep stream_tokens empty here so
  // notifySession does not deliver them a second time.
  return { ...result, stream_tokens: [] };
}

async function pushSession(
  event: PanfiloChatEventV1,
  env: Env,
  eventId: string,
  type: string,
  payload: Record<string, unknown>,
): Promise<void> {
  if (!env.CASE_SESSION) return;
  const stub = env.CASE_SESSION.get(env.CASE_SESSION.idFromName(`case:${event.case_id}`));
  await stub.fetch("https://panfilo.internal/event", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [CASE_SESSION_USER_HEADER]: event.user_id,
      [CASE_SESSION_TENANT_HEADER]: event.tenant_id,
    },
    body: JSON.stringify({ event_id: eventId, type, payload }),
  });
}

async function fanOutRedisTokens(event: PanfiloChatEventV1, env: Env): Promise<void> {
  const threadId = threadIdFromEvent({
    tenant_id: event.tenant_id,
    case_id: event.case_id,
    conversation_id: event.payload.conversation_id,
  });
  const pieces = await drainThreadTokens(env, threadId);
  for (const piece of pieces) {
    await pushSession(event, env, `${event.event_id}:redis:${piece.index}`, "token", {
      text: piece.text,
      index: piece.index,
      lane: assistantLane(event.payload.intent),
      via: "redis",
    });
  }
}

async function notifySession(
  event: PanfiloChatEventV1,
  payload: Record<string, unknown>,
  env: Env,
  opts: { skipRedis: boolean } = { skipRedis: false },
): Promise<void> {
  const answer = payload.answer as
    | { text?: string; requires_human_review?: boolean; confidence?: string }
    | undefined;
  // When NDJSON already streamed tokens, Redis leftovers are the same answer re-chunked
  // (apps/ai publish_token_pieces after on_token) — pushing them duplicates the SSE text.
  if (!opts.skipRedis) {
    await fanOutRedisTokens(event, env);
  }
  const pieces = Array.isArray(payload.stream_tokens) ? payload.stream_tokens : [];
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index];
    if (typeof piece !== "string" || !piece) continue;
    await pushSession(event, env, `${event.event_id}:token:${index}`, "token", {
      text: piece,
      index,
      lane: assistantLane(event.payload.intent),
    });
  }
  const type =
    payload.pending_approval_id || answer?.requires_human_review
      ? "approval_required"
      : "agent_response";
  // 8000 matches apps/ai ANSWER_TEXT_MAX — Business capability lists are ~2.7k and must finish.
  const text = typeof answer?.text === "string" ? answer.text.slice(0, 8000) : undefined;
  await pushSession(event, env, event.event_id, type, {
    case_id: event.case_id,
    agent: event.agent,
    turn_event_id: event.event_id,
    pending_approval_id: payload.pending_approval_id ?? null,
    requires_human_review: Boolean(answer?.requires_human_review),
    confidence: answer?.confidence ?? null,
    text: text ?? null,
    lane: assistantLane(event.payload.intent),
  });
}

async function failSession(event: PanfiloChatEventV1, env: Env): Promise<void> {
  await pushSession(event, env, event.event_id, "agent_error", {
    case_id: event.case_id,
    agent: event.agent,
    turn_event_id: event.event_id,
    lane: assistantLane(event.payload.intent),
    text: null,
  });
}

/** The answer text of a runtime result, for the settlement estimate. */
function resultAnswerText(result: Record<string, unknown>): string {
  const answer = result.answer as { text?: unknown } | undefined;
  return typeof answer?.text === "string" ? answer.text : "";
}

/**
 * A dead letter: the turn already failed everywhere it could. Tell the case
 * (visible `agent_error`, so the member is not left waiting) and record it.
 * Never throws and always acks — a DLQ handler that retries would loop.
 */
async function handleDeadLetter(batch: MessageBatch<unknown>, env: Env): Promise<void> {
  for (const msg of batch.messages) {
    try {
      const body = msg.body;
      if (isPanfiloChatEventV1(body)) {
        await failSession(body, env);
        logError("panfilo_dlq_received", {
          id: msg.id,
          queue: batch.queue,
          event_id: body.event_id,
          retry_count: body.retry_count,
        });
      } else {
        logError("panfilo_dlq_poison", {
          id: msg.id,
          queue: batch.queue,
          reason: poisonReason(body),
          keys:
            body && typeof body === "object" ? Object.keys(body as Record<string, unknown>).slice(0, 12) : [],
        });
      }
    } catch (error) {
      logError("panfilo_dlq_handler_failed", {
        id: msg.id,
        queue: batch.queue,
        error: error instanceof Error ? error.message.slice(0, 120) : "unknown",
      });
    } finally {
      msg.ack();
    }
  }
}

export default {
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    if (DLQ_QUEUES.has(batch.queue)) {
      await handleDeadLetter(batch, env);
      return;
    }
    for (const msg of batch.messages) {
      const body = msg.body;
      try {
        if (!isPanfiloChatEventV1(body)) {
          // Poison: record the shape failure and retry so the event lands in
          // the DLQ for inspection instead of being acked away unseen.
          logError("panfilo_queue_poison", {
            id: msg.id,
            queue: batch.queue,
            reason: poisonReason(body),
            keys:
              body && typeof body === "object" ? Object.keys(body as Record<string, unknown>).slice(0, 12) : [],
          });
          msg.retry({ delaySeconds: 30 });
          continue;
        }
        // Drain Redis while the model runs so tokens reach the DO before the final line.
        // Stop the pump once NDJSON tokens arrive — Redis then only duplicates that stream.
        const redisOn = !!(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
        const live = { ndjsonTokens: false };
        let pump = redisOn;
        const redisPump = (async () => {
          while (pump) {
            if (!live.ndjsonTokens) await fanOutRedisTokens(body, env);
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
        })();
        try {
          const result = await forwardToAiRuntime(body, env, live);
          pump = false;
          // Settle the turn's cost reservation before the terminal event
          // closes the DO lock (the member token lives in the DO until then).
          // Best-effort: a missed settlement is deferred to the database's
          // lazy expiry, never faked, and never drops the answer.
          await settlePanfiloTurn(body, env, resultAnswerText(result));
          await notifySession(body, result, env, {
            skipRedis: live.ndjsonTokens,
          });
          msg.ack();
        } finally {
          pump = false;
          await redisPump.catch(() => undefined);
        }
      } catch (error) {
        const retryable = error instanceof RetryableError;
        logError("panfilo_queue_error", {
          retryable,
          error: error instanceof Error ? error.message : "unknown",
        });
        if (retryable) {
          // Retries are finite (wrangler.panfilo.jsonc). On the last one the
          // turn ends visibly instead of sliding into the DLQ in silence.
          const attempts = typeof msg.attempts === "number" ? msg.attempts : 0;
          const maxRetries = MAX_RETRIES_BY_QUEUE[batch.queue] ?? DEFAULT_MAX_RETRIES;
          if (attempts >= maxRetries && isPanfiloChatEventV1(body)) {
            await releasePanfiloTurn(body, env, "Panfilo retries exhausted");
            await failSession(body, env);
            logError("panfilo_queue_retries_exhausted", {
              id: msg.id,
              event_id: body.event_id,
              attempts,
            });
            msg.ack();
          } else {
            msg.retry({ delaySeconds: 30 });
          }
        } else {
          if (isPanfiloChatEventV1(body)) {
            await releasePanfiloTurn(body, env, "Panfilo turn failed");
            await failSession(body, env);
          }
          msg.ack();
        }
      }
    }
  },
};
