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

export interface PanfiloMessageEnv {
  CASE_SESSION?: DurableObjectNamespace;
  PANFILO_AI_CHAT_QUEUE?: Queue<PanfiloChatEventV1>;
  /** "off" | "on" — routes 404 while off. */
  PANFILO_CASE_AGENT?: string;
  RATE_LIMITER?: DurableObjectNamespace;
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

function sessionStub(env: PanfiloMessageEnv, caseId: string) {
  if (!env.CASE_SESSION) return null;
  const id = env.CASE_SESSION.idFromName(`case:${caseId}`);
  return env.CASE_SESSION.get(id);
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
  const conversationId =
    typeof body.conversationId === "string" && body.conversationId.length > 0
      ? body.conversationId
      : crypto.randomUUID();
  const agent = (body.agent === "business_agent" ? "business_agent" : "trip_agent") as PanfiloAgentName;
  const messageRaw = typeof body.message === "string" ? body.message : "";
  const message = normalizeUserText(messageRaw).slice(0, 8000);

  if (!isUuid(caseId) || !isUuid(tenantId) || !message) {
    return json(400, { error: "INVALID_PAYLOAD" });
  }

  const eventId = crypto.randomUUID();
  const event: PanfiloChatEventV1 = {
    version: 1,
    event_id: eventId,
    tenant_id: tenantId,
    case_id: caseId,
    user_id: userId,
    idempotency_key: `${tenantId}:${caseId}:${eventId}`,
    priority: "high",
    retry_count: 0,
    created_at: new Date().toISOString(),
    agent,
    payload: {
      message,
      conversation_id: conversationId,
      jurisdiction: typeof body.jurisdiction === "string" ? body.jurisdiction : undefined,
      visa_category: typeof body.visaCategory === "string" ? body.visaCategory : undefined,
      intent: body.intent === "extract" || body.intent === "request_doc" ? body.intent : "answer",
      document_id: typeof body.documentId === "string" && isUuid(body.documentId) ? body.documentId : undefined,
      r2_key: typeof body.r2Key === "string" && body.r2Key.length > 0 && body.r2Key.length < 500
        ? body.r2Key
        : undefined,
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

  if (env.PANFILO_AI_CHAT_QUEUE) {
    await env.PANFILO_AI_CHAT_QUEUE.send(event);
    return json(202, { status: "queued", eventId, conversationId });
  }

  // Queue not bound yet: accept into the DO and report degraded AI path.
  return json(202, {
    status: "accepted_local",
    eventId,
    conversationId,
    degraded: true,
    hint: "AI queue not bound; message coordinated on edge only. Checklist/docs remain available.",
  });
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

  const url = new URL(request.url);
  const caseId = url.searchParams.get("caseId") || "";
  if (!isUuid(caseId)) return json(400, { error: "INVALID_CASE" });

  const stub = sessionStub(env, caseId);
  if (!stub) return json(503, { error: "CASE_SESSION_UNBOUND", degraded: true });

  return stub.fetch("https://panfilo.internal/stream", {
    method: "GET",
    headers: { [CASE_SESSION_USER_HEADER]: userId },
  });
}
