/**
 * The 100k path. The Worker does not call a model and does not wait for one.
 * It records the case, enqueues the message, and returns. The browser streams
 * the answer from the case session.
 */
import { CASE_SESSION_TENANT_HEADER, CASE_SESSION_TOOL_AUTH_HEADER, CASE_SESSION_USER_HEADER } from "./caseSession";
import { contextForQueue, memberContextSnapshot } from "./memberContext";
import { queueForIntent, releaseQueuedTurn } from "./message";
import { isUuid, type PanfiloAgentName, type PanfiloChatEventV1 } from "./types";
import { panfiloLimitResponse, releasePanfiloTurn, reservePanfiloTurn } from "./usage";

export interface RuntimeEnv {
  PANFILO_RUNTIME?: string;
  PANFILO_AI_CHAT_QUEUE?: Queue<PanfiloChatEventV1>;
  PANFILO_AI_DOC_QUEUE?: Queue<PanfiloChatEventV1>;
  CASE_SESSION?: DurableObjectNamespace;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY?: string;
}

export function runtimeOwnsTurn(env: { PANFILO_RUNTIME?: string; PANFILO_AI_CHAT_QUEUE?: unknown }): boolean {
  return env.PANFILO_RUNTIME === "on" && !!env.PANFILO_AI_CHAT_QUEUE;
}

export function threadIdFor(tenantId: string, caseId: string, conversationId: string): string {
  return `tenant:${tenantId}:case:${caseId}:thread:${conversationId}`;
}

/** One thread per member journey, not one thread per question. */
export function tripConversationId(userId: string): string {
  return `journey:${userId}`;
}

/** One thread per organization, not one thread per question. */
export function businessConversationId(orgId: string): string {
  return `biz:${orgId}`;
}

/** Org id encoded in the business conversation id (`biz:{uuid}`). */
export function orgIdFromBusinessConversation(conversationId: string | null | undefined): string | null {
  if (!conversationId || !conversationId.startsWith("biz:")) return null;
  const orgId = conversationId.slice(4).trim().toLowerCase();
  return isUuid(orgId) ? orgId : null;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function userHeaders(env: RuntimeEnv, token: string): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    apikey: env.SUPABASE_ANON_KEY || token,
  };
}

/** The business tenant has no case of its own. The chat reuses the latest case, or opens one desk case. */
async function businessCaseId(env: RuntimeEnv, token: string, tenantId: string): Promise<string> {
  if (!isUuid(tenantId)) return "";
  const headers = { ...userHeaders(env, token), accept: "application/json" };
  const listed = await fetch(
    `${env.SUPABASE_URL}/rest/v1/panfilo_cases?tenant_id=eq.${tenantId}&select=id&order=updated_at.desc&limit=1`,
    { headers },
  );
  if (listed.ok) {
    const rows = await listed.json().catch(() => null);
    const id = Array.isArray(rows) && typeof rows[0]?.id === "string" ? rows[0].id : "";
    if (isUuid(id)) return id;
  }
  const created = await fetch(`${env.SUPABASE_URL}/rest/v1/panfilo_cases`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json", prefer: "return=representation" },
    body: JSON.stringify({ tenant_id: tenantId, case_type: "other", status: "intake", title: "Organization desk" }),
  });
  if (!created.ok) return "";
  const rows = await created.json().catch(() => null);
  const id = Array.isArray(rows) && typeof rows[0]?.id === "string" ? rows[0].id : "";
  return isUuid(id) ? id : "";
}

async function asUser(env: RuntimeEnv, token: string, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      ...userHeaders(env, token),
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null;
}

export async function delegateAgentTurn(input: {
  env: RuntimeEnv;
  token: string;
  userId: string;
  message: string;
  agent: PanfiloAgentName;
  conversationId: string;
  clientMessageId?: string | null;
  orgId?: string;
  intent?: PanfiloChatEventV1["payload"]["intent"];
}): Promise<Response> {
  const ensured = input.agent === "business_agent"
    ? await asUser(input.env, input.token, "panfilo_ensure_business_tenant", { p_org_id: input.orgId })
    : await asUser(input.env, input.token, "panfilo_ensure_personal_case", {
      p_case_type: "other",
      p_destination_country: null,
      p_nationality: null,
      p_visa_category: null,
      p_title: null,
    });
  const tenantId = typeof ensured?.tenant_id === "string" ? ensured.tenant_id : "";
  const caseId = typeof ensured?.case_id === "string" && isUuid(ensured.case_id)
    ? ensured.case_id
    : input.agent === "business_agent"
      ? await businessCaseId(input.env, input.token, tenantId)
      : "";
  if (!input.env.PANFILO_AI_CHAT_QUEUE || !input.env.CASE_SESSION || !tenantId || !caseId) {
    return json(503, { error: "ASSISTANT_QUEUE_UNAVAILABLE", degraded: true });
  }
  const eventId = crypto.randomUUID();
  const requestedId = input.clientMessageId || "";
  const clientKey = isUuid(requestedId) ? requestedId : eventId;
  const intent = input.intent && input.intent !== "answer" ? input.intent : "answer";
  let memberContext: Record<string, unknown> | undefined;
  if (input.agent === "trip_agent") {
    memberContext = contextForQueue(await memberContextSnapshot(
      (fn, args) => asUser(input.env, input.token, fn, args).then((data) => ({ ok: data !== null, data })),
      async (query) => {
        const response = await fetch(`${input.env.SUPABASE_URL}/rest/v1/${query}`, {
          headers: { ...userHeaders(input.env, input.token), accept: "application/json" },
        });
        if (!response.ok) return { ok: false, data: null };
        return { ok: true, data: await response.json().catch(() => null) };
      },
    ));
  } else if (input.agent === "business_agent" && input.orgId) {
    const biz = await asUser(input.env, input.token, "business_panfilo_context", { p_org_id: input.orgId });
    const orgName =
      (typeof biz?.organization_name === "string" && biz.organization_name.trim())
      || (typeof biz?.name === "string" && biz.name.trim())
      || (biz?.organization && typeof biz.organization === "object" && !Array.isArray(biz.organization)
        && typeof (biz.organization as { name?: unknown }).name === "string"
        && String((biz.organization as { name: string }).name).trim())
      || "";
    const displayName =
      (typeof biz?.display_name === "string" && biz.display_name.trim())
      || (typeof biz?.member_display_name === "string" && biz.member_display_name.trim())
      || "";
    memberContext = {
      ...(displayName ? { display_name: displayName } : {}),
      ...(orgName ? { organization_name: orgName } : {}),
    };
  }
  const event: PanfiloChatEventV1 = {
    version: 1,
    event_id: eventId,
    tenant_id: tenantId,
    case_id: caseId,
    user_id: input.userId,
    idempotency_key: `${tenantId}:${caseId}:${clientKey}`,
    priority: "high",
    retry_count: 0,
    created_at: new Date().toISOString(),
    agent: input.agent,
    payload: {
      message: input.message.slice(0, 8000),
      conversation_id: input.conversationId,
      intent,
      ...(memberContext ? { member_context: memberContext } : {}),
    },
  };
  const stub = input.env.CASE_SESSION.get(input.env.CASE_SESSION.idFromName(`case:${caseId}`));
  const accepted = await stub.fetch("https://panfilo.internal/message", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [CASE_SESSION_USER_HEADER]: input.userId,
      [CASE_SESSION_TENANT_HEADER]: tenantId,
      [CASE_SESSION_TOOL_AUTH_HEADER]: input.token,
    },
    body: JSON.stringify(event),
  });
  if (!accepted.ok) return json(accepted.status, { error: "SESSION_REJECTED" });
  const sessionBody = await accepted.json().catch(() => null) as { duplicate?: boolean; event_id?: string } | null;
  const answerId = sessionBody?.duplicate && sessionBody.event_id ? sessionBody.event_id : eventId;
  const queued = {
    status: "queued" as const,
    caseId,
    tenantId,
    conversationId: input.conversationId,
    clientMessageId: clientKey,
    eventId: answerId,
    threadId: threadIdFor(tenantId, caseId, input.conversationId),
  };
  if (sessionBody?.duplicate) {
    return json(202, { ...queued, duplicate: true });
  }
  const queue = queueForIntent(input.env, intent);
  if (!queue) {
    await releaseQueuedTurn(stub, event);
    return json(503, { error: "ASSISTANT_QUEUE_UNAVAILABLE", degraded: true });
  }
  // Fase 0, C-2: reserve the turn's cost BEFORE the model can run. No
  // reservation, no enqueue — the same gate the v2 chat applies. The member
  // context is part of the priced prompt.
  const opened = await reservePanfiloTurn(input.token, input.env, {
    message: input.message,
    memberContext,
  });
  if (!opened.ok) {
    await releaseQueuedTurn(stub, event);
    return panfiloLimitResponse(opened);
  }
  event.reservation_id = opened.reservationId;
  try {
    await queue.send(event);
  } catch {
    await releasePanfiloTurn(event, input.env, "Panfilo queue unavailable");
    await releaseQueuedTurn(stub, event);
    return json(503, { error: "ASSISTANT_QUEUE_UNAVAILABLE", degraded: true });
  }
  return json(202, queued);
}
