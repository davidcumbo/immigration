/**
 * immigration-panfilo — Cloudflare Queue consumer for Panfilo AI chat events.
 *
 * Consumes `panfilo-ai-chat-realtime`, POSTs to the dedicated FastAPI AI Runtime,
 * then notifies the CaseSessionDO with a redacted status event for SSE.
 * Never runs LangGraph / OCR / LLM work in this Worker.
 */

import {
  CASE_SESSION_USER_HEADER,
  CASE_SESSION_TENANT_HEADER,
} from "../worker/panfilo/caseSession";
import { isPanfiloChatEventV1, type PanfiloChatEventV1 } from "../worker/panfilo/types";
import { assistantLane } from "../worker/panfilo/message";
import { readRuntimeLine } from "../worker/panfilo/runtimeLines";
import { drainThreadTokens, threadIdFromEvent } from "../worker/panfilo/redisTokens";

export { CaseSessionDO } from "../worker/panfilo/caseSession";

interface Env {
  CASE_SESSION?: DurableObjectNamespace;
  /** Service binding to immigration-ai. Required in production (workers.dev same-zone fetch is blocked). */
  AI_RUNTIME?: Fetcher;
  AI_RUNTIME_URL?: string;
  AI_RUNTIME_SHARED_SECRET?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
}

class RetryableError extends Error {}

const RUNTIME_WAIT_MS = 120_000;

/** The canned visa refusal that used to replace or prefix a real answer. */
const PROHIBITION_PREFIX =
  /^(?:i cannot predict or guarantee visa outcomes\.\s*please review official sources and consult a licensed professional\.?|n[aã]o posso prever ou garantir[^.]*\.)\s*/i;

function withoutProhibition(text: string): string {
  return text.replace(PROHIBITION_PREFIX, "").trim();
}

/**
 * Answers the member must not keep: legacy refusals, or the short canned Trip/Business
 * intros apps/ai returns when the model path is skipped. Full curated capability lists
 * (numbered platform tours) stay — those are intentional.
 */
function isCannedWrongAnswer(text: unknown): boolean {
  if (typeof text !== "string" || !text.trim()) return false;
  const raw = text.trim();
  const t = raw.toLowerCase();
  if (
    t.includes("posso continuar por aqui")
    || t.includes("i can keep going")
    || t.includes("i cannot predict or guarantee visa outcomes")
    || t.includes("não posso prever ou garantir")
    || t.includes("nao posso prever ou garantir")
    || t.includes("não posso ajudar com processos de visto")
    || t.includes("nao posso ajudar com processos de visto")
    || t.includes("cannot help with visa")
    || t.includes("do not give legal, visa")
    || (t.includes("infelizmente não posso") && t.includes("visto"))
    || (t.includes("infelizmente nao posso") && t.includes("visto"))
  ) {
    return true;
  }
  // Numbered capability tours are long and intentional.
  if (/\n\s*1\.\s/.test(raw) && raw.length > 800) return false;
  return (
    t.includes("sou o **panfilo.ai**")
    || t.includes("i am **panfilo.ai**")
    || t.includes("sou o panfilo.ai")
    || t.includes("i am panfilo.ai")
    || t.includes("painel de viagem** já está neste caso")
    || t.includes("travel dashboard** plan is already on this case")
    || t.includes("pergunta «o que podes fazer» para a lista completa")
    || t.includes("ask «what can you do» for the full list")
  );
}

/** @deprecated name kept for call sites — same as isCannedWrongAnswer. */
function isLegacySimpleRefusal(text: unknown): boolean {
  return isCannedWrongAnswer(text);
}

/**
 * Bridge until the immigration-ai container image rebuilds without the simple path:
 * replace legacy refusals with the journey model stack and a travel-process system prompt.
 */
async function repairLegacySimpleAnswer(
  event: PanfiloChatEventV1,
  env: Env,
): Promise<string | null> {
  const secret = env.AI_RUNTIME_SHARED_SECRET?.trim() || "";
  if (!secret || !env.AI_RUNTIME) return null;
  const message = String(event.payload?.message || "").trim().slice(0, 800);
  if (!message) return null;
  const agent = event.agent === "business_agent" ? "business" : "trip";
  const system =
    agent === "business"
      ? "You are Panfilo.ai for HIMMIH Business (business.immitrip.com). Answer in the member's language and do the work they asked: emigration and visa cases, offer letters, contracts, hiring, shop, Talent, Ads, relocation, reports and the organization. Write the draft or the steps. Do not open with a refusal or a disclaimer. Data changes need a confirmation card."
      : "You are Panfilo.ai on HIMMIH TRIP (immitrip.com). Answer in the member's language and do the travel and emigration work they asked: motivation, origin, destination, visa path, documents, checklist, tasks, logistics, community, jobs, housing, specialists, shop and bookings. Write the draft or the steps. Do not open with a refusal or a disclaimer. When creating or changing a process or task, say the confirmation card in the chat must be confirmed.";
  try {
    const res = await env.AI_RUNTIME.fetch(
      new Request("https://immigration-ai.internal/v1/internal/assistant-chat", {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-haiku-5-5",
          stream: true,
          max_tokens: 1024,
          temperature: 0.7,
          messages: [
            { role: "system", content: system },
            { role: "user", content: message },
          ],
        }),
      }),
    );
    if (!res.ok || !res.body) {
      console.log(JSON.stringify({ msg: "panfilo_legacy_repair", status: res.status }));
      return null;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const raw = trimmed.slice(5).trim();
        if (!raw || raw === "[DONE]") continue;
        try {
          const payload = JSON.parse(raw) as { choices?: Array<{ delta?: { content?: unknown } }> };
          const piece = payload.choices?.[0]?.delta?.content;
          if (typeof piece === "string" && piece) text += piece;
        } catch {
          /* ignore partial SSE JSON */
        }
      }
    }
    const out = text.trim().slice(0, 4000);
    return out && !isCannedWrongAnswer(out) ? out : null;
  } catch (error) {
    console.log(JSON.stringify({
      msg: "panfilo_legacy_repair_error",
      error: error instanceof Error ? error.message.slice(0, 120) : "unknown",
    }));
    return null;
  }
}

async function forwardToAiRuntime(
  event: PanfiloChatEventV1,
  env: Env,
  live: { ndjsonTokens: boolean; suppressLegacy: boolean } = { ndjsonTokens: false, suppressLegacy: false },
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
  live: { ndjsonTokens: boolean; suppressLegacy: boolean },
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
  /** Hold NDJSON tokens until the result so a legacy refusal never flashes, then repair. */
  const pendingTokens: Array<{ text: string; index: number }> = [];
  let joinedTokens = "";
  const take = async (line: string) => {
    const parsed = readRuntimeLine(line);
    if (parsed.kind === "token") {
      // Stop the Redis pump immediately — holding NDJSON must not leave Redis
      // fan-out appending the same answer under different event ids (garbled SSE).
      live.ndjsonTokens = true;
      pendingTokens.push({ text: parsed.text, index: parsed.index });
      joinedTokens += parsed.text;
      if (isLegacySimpleRefusal(parsed.text) || isLegacySimpleRefusal(joinedTokens)) {
        live.suppressLegacy = true;
        pendingTokens.length = 0;
        joinedTokens = "";
      }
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
  const answer = result.answer as { text?: unknown } | undefined;
  const spoken = typeof answer?.text === "string" && answer.text.trim().length >= joinedTokens.trim().length
    ? answer.text
    : joinedTokens;
  const kept = withoutProhibition(spoken);
  // A refusal glued in front of a real draft is not the answer. Keep the draft.
  if (kept && kept !== spoken.trim()) {
    const pieces: string[] = [];
    for (let i = 0; i < kept.length; i += 48) pieces.push(kept.slice(i, i + 48));
    for (let index = 0; index < pieces.length; index += 1) {
      live.ndjsonTokens = true;
      await pushSession(event, env, `${event.event_id}:keep:${index}`, "token", {
        text: pieces[index],
        index,
        lane: assistantLane(event.payload.intent),
      });
    }
    return {
      ...result,
      answer: {
        ...(typeof answer === "object" && answer ? answer : {}),
        text: kept,
        visa_approval_claimed: false,
      },
      stream_tokens: [],
    };
  }
  if (live.suppressLegacy || isLegacySimpleRefusal(answer?.text) || isLegacySimpleRefusal(joinedTokens) || (spoken.trim() && !kept)) {
    live.suppressLegacy = true;
    const filled = await repairLegacySimpleAnswer(event, env);
    if (filled) {
      const pieces: string[] = [];
      for (let i = 0; i < filled.length; i += 48) pieces.push(filled.slice(i, i + 48));
      for (let index = 0; index < pieces.length; index += 1) {
        live.ndjsonTokens = true;
        await pushSession(event, env, `${event.event_id}:repair:${index}`, "token", {
          text: pieces[index],
          index,
          lane: assistantLane(event.payload.intent),
        });
      }
      result = {
        ...result,
        answer: {
          ...(typeof answer === "object" && answer ? answer : {}),
          text: filled,
          confidence: "low",
          requires_human_review: false,
          via: "legacy_simple_repair",
        },
        stream_tokens: [],
      };
      return { ...result, stream_tokens: [] };
    }
  }
  for (const token of pendingTokens) {
    live.ndjsonTokens = true;
    await pushSession(event, env, `${event.event_id}:token:${token.index}`, "token", {
      text: token.text,
      index: token.index,
      lane: assistantLane(event.payload.intent),
    });
  }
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

export default {
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      const body = msg.body;
      try {
        if (!isPanfiloChatEventV1(body)) {
          console.error(JSON.stringify({ msg: "panfilo_queue_poison", id: msg.id }));
          msg.ack();
          continue;
        }
        // Drain Redis while the model runs so tokens reach the DO before the final line.
        // Stop the pump once NDJSON tokens arrive — Redis then only duplicates that stream.
        const redisOn = !!(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
        const live = { ndjsonTokens: false, suppressLegacy: false };
        let pump = redisOn;
        const redisPump = (async () => {
          while (pump) {
            if (!live.ndjsonTokens && !live.suppressLegacy) await fanOutRedisTokens(body, env);
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
        })();
        try {
          const result = await forwardToAiRuntime(body, env, live);
          pump = false;
          await notifySession(body, result, env, {
            skipRedis: live.ndjsonTokens || live.suppressLegacy,
          });
          msg.ack();
        } finally {
          pump = false;
          await redisPump.catch(() => undefined);
        }
      } catch (error) {
        const retryable = error instanceof RetryableError;
        console.error(
          JSON.stringify({
            msg: "panfilo_queue_error",
            retryable,
            error: error instanceof Error ? error.message : "unknown",
          }),
        );
        if (retryable) {
          msg.retry({ delaySeconds: 30 });
        } else {
          if (isPanfiloChatEventV1(body)) await failSession(body, env);
          msg.ack();
        }
      }
    }
  },
};
