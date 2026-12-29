/**
 * Edge entry for Panfilo case messages.
 * Auth + rate limit + DO coordination + optional queue enqueue.
 * Never runs LangGraph here.
 */

import { normalizeUserText } from "../../src/lib/textSecurity";
import {
  CASE_SESSION_TENANT_HEADER,
  CASE_SESSION_USER_HEADER,
} from "./caseSession";
import {
  isPanfiloChatEventV1,
  isUuid,
  type PanfiloAgentName,
  type PanfiloChatEventV1,
} from "./types";
import { panfiloLimitResponse, releasePanfiloTurn, reservePanfiloTurn } from "./usage";

export interface PanfiloMessageEnv {
  CASE_SESSION?: DurableObjectNamespace;
  PANFILO_AI_CHAT_QUEUE?: Queue<PanfiloChatEventV1>;
  /** Document analysis. Separate from chat so OCR cannot stall live messages. */
  PANFILO_AI_DOC_QUEUE?: Queue<PanfiloChatEventV1>;
  /** "off" | "on" — routes 404 while off. */
  PANFILO_CASE_AGENT?: string;
  RATE_LIMITER?: DurableObjectNamespace;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
}

export type GetUserId = (token: string | null) => Promise<string | null>;
export type GetBearerToken = (request: Request) => string | null;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/** Matches worker/index.ts allowRateLimit contract (windowSeconds + max + cost). */
async function enforceRateLimit(env: PanfiloMessageEnv, userId: string): Promise<boolean> {
  if (!env.RATE_LIMITER) return false;
  try {
    const id = env.RATE_LIMITER.idFromName(`panfilo-msg:${userId}`);
    const response = await env.RATE_LIMITER.get(id).fetch("https://rate-limit/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ windowSeconds: 60, max: 30, cost: 1 }),
    });
    return response.ok && (await response.json() as { allowed?: boolean }).allowed === true;
  } catch (error) {
    console.error("Panfilo rate limiter unavailable:", error);
    return false;
  }
}

const ASSISTANT_INTENTS = new Set([
  "answer", "extract", "request_doc",
  "search_regulations", "get_case", "create_case", "extract_document", "validate_document",
  "request_document", "generate_form_draft", "check_deadlines", "search_flights", "search_hotels",
  "create_booking_draft", "send_client_message", "create_invoice", "request_payment",
  "create_calendar_event", "escalate_to_human",
]);

const DOCUMENT_INTENTS = new Set(["extract", "extract_document", "validate_document"]);

/** Chat and document analysis do not share a queue. A passport scan must not stall live messages. */
export function assistantLane(intent: string | undefined): "documents" | "chat" {
  return intent && DOCUMENT_INTENTS.has(intent) ? "documents" : "chat";
}

export function queueForIntent<T>(
  env: { PANFILO_AI_DOC_QUEUE?: T; PANFILO_AI_CHAT_QUEUE?: T },
  intent: string | undefined,
): T | undefined {
  return assistantLane(intent) === "documents"
    ? env.PANFILO_AI_DOC_QUEUE ?? env.PANFILO_AI_CHAT_QUEUE
    : env.PANFILO_AI_CHAT_QUEUE;
}

const SAFE_CONVERSATION = /^[A-Za-z0-9:_-]{1,200}$/;

export function stableConversationId(caseId: string, requested: unknown): string {
  const text = typeof requested === "string" ? requested.trim() : "";
  if (SAFE_CONVERSATION.test(text)) return text;
  return `case:${caseId}`;
}

export function assistantIntent(value: unknown): NonNullable<PanfiloChatEventV1["payload"]["intent"]> {
  return typeof value === "string" && ASSISTANT_INTENTS.has(value)
    ? value as NonNullable<PanfiloChatEventV1["payload"]["intent"]>
    : "answer";
}

/** Only short scalars. The model never receives a document body through the queue. */
export function toolArgs(value: unknown): Record<string, string | number | boolean> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, item] of Object.entries(value).slice(0, 12)) {
    if (key.length > 40) continue;
    if (typeof item === "string" && item.trim()) out[key] = item.trim().slice(0, 240);
    else if (typeof item === "number" && Number.isFinite(item)) out[key] = item;
    else if (typeof item === "boolean") out[key] = item;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function sessionStub(env: PanfiloMessageEnv, caseId: string) {
  if (!env.CASE_SESSION) return null;
  const id = env.CASE_SESSION.idFromName(`case:${caseId}`);
  return env.CASE_SESSION.get(id);
}

/** The case accepted the turn but the queue did not. Free the lock so the same question can be tried again. */
export async function releaseQueuedTurn(
  stub: { fetch: (input: RequestInfo, init?: RequestInit) => Promise<Response> },
  event: PanfiloChatEventV1,
): Promise<void> {
  await stub.fetch("https://panfilo.internal/event", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [CASE_SESSION_USER_HEADER]: event.user_id,
      [CASE_SESSION_TENANT_HEADER]: event.tenant_id,
    },
    body: JSON.stringify({
      event_id: event.event_id,
      type: "agent_error",
      payload: { lane: assistantLane(event.payload.intent), text: null },
    }),
  }).catch((error) => {
    // A failed release used to be swallowed: the lock then stayed held for
    // 3 minutes with no record. Log it — the member can still retry.
    console.error(JSON.stringify({
      msg: "panfilo_release_queued_turn_failed",
      event_id: event.event_id,
      error: error instanceof Error ? error.message.slice(0, 120) : "unknown",
    }));
  });
}

/** RLS hides a case this member cannot read. Missing config refuses the stream. */
async function memberCanReadCase(env: PanfiloMessageEnv, token: string, caseId: string, tenantId?: string): Promise<boolean> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return false;
  const tenant = tenantId && isUuid(tenantId) ? `&tenant_id=eq.${tenantId}` : "";
  const response = await fetch(
    `${env.SUPABASE_URL}/rest/v1/panfilo_cases?id=eq.${caseId}${tenant}&select=id`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        apikey: env.SUPABASE_ANON_KEY,
        accept: "application/json",
      },
    },
  );
  if (!response.ok) return false;
  const rows = await response.json().catch(() => null);
  return Array.isArray(rows) && rows.length === 1;
}

export async function handlePanfiloCaseMessage(
  request: Request,
  env: PanfiloMessageEnv,
  deps: { getUserId: GetUserId; getBearerToken: GetBearerToken },
): Promise<Response> {
  if ((env.PANFILO_CASE_AGENT || "off") !== "on") {
    return json(404, { error: "PANFILO_CASE_AGENT_OFF" });
  }

  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId) return json(401, { error: "UNAUTHORIZED" });

  if (!(await enforceRateLimit(env, userId))) {
    return json(429, { error: "RATE_LIMIT" });
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json(400, { error: "INVALID_JSON" });
  }
  const body = raw as Record<string, unknown>;
  const caseId = typeof body.caseId === "string" ? body.caseId : "";
  const tenantId = typeof body.tenantId === "string" ? body.tenantId : "";
  const conversationId = stableConversationId(caseId, body.conversationId);
  const agent = (body.agent === "business_agent" ? "business_agent" : "trip_agent") as PanfiloAgentName;
  const messageRaw = typeof body.message === "string" ? body.message : "";
  const message = normalizeUserText(messageRaw).slice(0, 8000);

  if (!isUuid(caseId) || !isUuid(tenantId) || !message) {
    return json(400, { error: "INVALID_PAYLOAD" });
  }
  if (!token || !(await memberCanReadCase(env, token, caseId, tenantId))) {
    return json(404, { error: "NOT_FOUND" });
  }

  const eventId = crypto.randomUUID();
  const requestedId = typeof body.clientMessageId === "string" ? body.clientMessageId : "";
  const clientKey = isUuid(requestedId) ? requestedId : eventId;
  const event: PanfiloChatEventV1 = {
    version: 1,
    event_id: eventId,
    tenant_id: tenantId,
    case_id: caseId,
    user_id: userId,
    idempotency_key: `${tenantId}:${caseId}:${clientKey}`,
    priority: "high",
    retry_count: 0,
    created_at: new Date().toISOString(),
    agent,
    payload: {
      message,
      conversation_id: conversationId,
      jurisdiction: typeof body.jurisdiction === "string" ? body.jurisdiction : undefined,
      visa_category: typeof body.visaCategory === "string" ? body.visaCategory : undefined,
      intent: assistantIntent(body.intent),
      tool_args: toolArgs(body.toolArgs),
      document_id: typeof body.documentId === "string" && isUuid(body.documentId) ? body.documentId : undefined,
    },
  };

  if (!isPanfiloChatEventV1(event)) {
    return json(400, { error: "EVENT_SHAPE" });
  }

  const stub = sessionStub(env, caseId);
  if (!stub) {
    return json(503, {
      error: "CASE_SESSION_UNBOUND",
      degraded: true,
      hint: "Case checklist and documents remain available without generative AI.",
    });
  }

  const doRes = await stub.fetch("https://panfilo.internal/message", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [CASE_SESSION_USER_HEADER]: userId,
      [CASE_SESSION_TENANT_HEADER]: tenantId,
    },
    body: JSON.stringify(event),
  });
  if (!doRes.ok) {
    const errBody = await doRes.text();
    return new Response(errBody || JSON.stringify({ error: "SESSION_REJECTED" }), {
      status: doRes.status,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
  const accepted = await doRes.json().catch(() => null) as { duplicate?: boolean; event_id?: string } | null;
  if (accepted?.duplicate) {
    return json(202, {
      status: "queued",
      duplicate: true,
      lane: assistantLane(assistantIntent(body.intent)),
      eventId: accepted.event_id || eventId,
      clientMessageId: clientKey,
      conversationId,
      threadId: `tenant:${tenantId}:case:${caseId}:thread:${conversationId}`,
    });
  }

  const lane = assistantLane(event.payload.intent);
  const queue = queueForIntent(env, event.payload.intent);
  if (!queue) {
    await releaseQueuedTurn(stub, event);
    return json(202, {
      status: "accepted_local",
      eventId,
      conversationId,
      degraded: true,
      hint: "AI queue not bound; message coordinated on edge only. Checklist/docs remain available.",
    });
  }
  // Fase 0, C-2: reserve the turn's cost BEFORE the model can run. No
  // reservation, no enqueue — the same gate the v2 chat applies.
  const opened = await reservePanfiloTurn(token, env, { message });
  if (!opened.ok) {
    await releaseQueuedTurn(stub, event);
    return panfiloLimitResponse(opened);
  }
  event.reservation_id = opened.reservationId;
  try {
    await queue.send(event);
  } catch {
    await releasePanfiloTurn(event, env, "Panfilo queue unavailable");
    await releaseQueuedTurn(stub, event);
    return json(503, { error: "ASSISTANT_QUEUE_UNAVAILABLE", degraded: true });
  }
  return json(202, { status: "queued", lane, eventId, clientMessageId: clientKey, conversationId, threadId: `tenant:${tenantId}:case:${caseId}:thread:${conversationId}` });
}

export async function handlePanfiloCaseStream(
  request: Request,
  env: PanfiloMessageEnv,
  deps: { getUserId: GetUserId; getBearerToken: GetBearerToken },
): Promise<Response> {
  if ((env.PANFILO_CASE_AGENT || "off") !== "on") {
    return json(404, { error: "PANFILO_CASE_AGENT_OFF" });
  }
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId) return json(401, { error: "UNAUTHORIZED" });
  if (!(await enforceRateLimit(env, userId))) return json(429, { error: "RATE_LIMIT" });

  const url = new URL(request.url);
  const caseId = url.searchParams.get("caseId") || "";
  if (!isUuid(caseId)) return json(400, { error: "INVALID_CASE" });
  if (!token || !(await memberCanReadCase(env, token, caseId))) return json(404, { error: "NOT_FOUND" });

  const stub = sessionStub(env, caseId);
  if (!stub) return json(503, { error: "CASE_SESSION_UNBOUND", degraded: true });

  return stub.fetch("https://panfilo.internal/stream", {
    method: "GET",
    headers: { [CASE_SESSION_USER_HEADER]: userId },
  });
}
