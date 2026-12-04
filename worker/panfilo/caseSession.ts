/**
 * CaseSessionDO — ephemeral per-case session coordination.
 *
 * Holds last inbound message, a short event ring for SSE clients, and a simple
 * operation lock. Does NOT run LangGraph, OCR, or LLM work. Durable truth lives
 * in Supabase; AI work is enqueued to Cloudflare Queues for the AI Runtime.
 */

import { CASE_SESSION_TOOL_AUTH_HEADER } from "./caseTools";
import { isUuid, type PanfiloChatEventV1 } from "./types";

/** Org id encoded in the business conversation id (`biz:{uuid}`). Kept here to avoid a runtimeTurn import cycle. */
function orgIdFromBusinessConversation(conversationId: string | null | undefined): string | null {
  if (!conversationId || !conversationId.startsWith("biz:")) return null;
  const orgId = conversationId.slice(4).trim().toLowerCase();
  return isUuid(orgId) ? orgId : null;
}

export const CASE_SESSION_USER_HEADER = "x-panfilo-user";
export const CASE_SESSION_TENANT_HEADER = "x-panfilo-tenant";
export { CASE_SESSION_TOOL_AUTH_HEADER };

interface StreamClient {
  id: string;
  controller: ReadableStreamDefaultController<Uint8Array>;
}

interface SessionMeta {
  caseId: string;
  tenantId: string | null;
  ownerUserId: string | null;
  lastEventId: string | null;
  lockUntil: number;
  turnKey: string | null;
  turnDone: boolean;
}

const MAX_RING = 32;
const LOCK_MS = 180_000;
const TERMINAL_EVENTS = new Set(["agent_response", "approval_required", "agent_error"]);
const DOCUMENT_INTENTS = new Set(["extract", "extract_document", "validate_document"]);

function isDocumentWork(intent: string | undefined): boolean {
  return !!intent && DOCUMENT_INTENTS.has(intent);
}

function releasesChatLock(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return true;
  return (payload as { lane?: unknown }).lane !== "documents";
}

interface SessionEvent {
  id: string;
  at: number;
  type: string;
  payload: unknown;
}

export class CaseSessionDO {
  private readonly encoder = new TextEncoder();
  private clients = new Map<string, StreamClient>();
  private ring: SessionEvent[] = [];

  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const userId = request.headers.get(CASE_SESSION_USER_HEADER);
    const tenantId = request.headers.get(CASE_SESSION_TENANT_HEADER);

    try {
      if (url.pathname === "/message" && request.method === "POST") {
        return await this.handleMessage(request, userId, tenantId);
      }
      if (url.pathname === "/stream" && request.method === "GET") {
        return this.handleStream(userId);
      }
      if (url.pathname === "/event" && request.method === "POST") {
        return await this.handleInboundEvent(request, userId);
      }
      if (url.pathname === "/tool-auth" && request.method === "GET") {
        return await this.handleToolAuth(userId);
      }
      if (url.pathname === "/latest" && request.method === "GET") {
        if (!userId) return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });
        return Response.json({ event: await this.readLatest() });
      }
      if (url.pathname === "/health" && request.method === "GET") {
        const meta = await this.readMeta();
        return Response.json({
          ok: true,
          caseId: meta.caseId,
          clients: this.clients.size,
          ring: this.ring.length,
          locked: meta.lockUntil > Date.now(),
        });
      }
      return new Response("Not found", { status: 404 });
    } catch (error) {
      console.error(
        JSON.stringify({
          msg: "panfilo_case_session_error",
          path: url.pathname,
          error: error instanceof Error ? error.message : "unknown",
        }),
      );
      return Response.json({ error: "SESSION_ERROR" }, { status: 500 });
    }
  }

  private async readMeta(): Promise<SessionMeta> {
    const stored = (await this.state.storage.get<SessionMeta>("meta")) || {
      caseId: this.state.id.toString(),
      tenantId: null,
      ownerUserId: null,
      lastEventId: null,
      lockUntil: 0,
      turnKey: null,
      turnDone: false,
    };
    return {
      ...stored,
      turnKey: stored.turnKey ?? null,
      turnDone: stored.turnDone ?? false,
    };
  }

  private async writeMeta(meta: SessionMeta): Promise<void> {
    await this.state.storage.put("meta", meta);
  }

  private async handleMessage(
    request: Request,
    userId: string | null,
    tenantId: string | null,
  ): Promise<Response> {
    if (!userId) return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });

    const body = (await request.json()) as PanfiloChatEventV1;
    const meta = await this.readMeta();
    // Membership is checked at the edge. More than one staff member of the same
    // tenant can send. A different tenant cannot.
    if (meta.tenantId && tenantId && meta.tenantId !== tenantId) {
      return Response.json({ error: "TENANT_MISMATCH" }, { status: 403 });
    }

    const now = Date.now();
    const documentWork = isDocumentWork(body.payload?.intent);
    const turnKey = body.idempotency_key || "";
    if (!documentWork && turnKey && meta.turnKey === turnKey && (meta.lockUntil > now || meta.turnDone)) {
      return Response.json({ status: "accepted", event_id: meta.lastEventId, duplicate: true }, { status: 202 });
    }
    if (!documentWork && meta.lockUntil > now) {
      return Response.json({ error: "CASE_LOCKED", retryAfterMs: meta.lockUntil - now }, { status: 409 });
    }

    meta.ownerUserId = meta.ownerUserId || userId;
    meta.tenantId = meta.tenantId || tenantId;
    meta.caseId = body.case_id || meta.caseId;
    meta.lastEventId = body.event_id;
    if (!documentWork) {
      meta.lockUntil = now + LOCK_MS;
      meta.turnKey = turnKey || null;
      meta.turnDone = false;
    }
    await this.writeMeta(meta);
    const toolAuth = request.headers.get(CASE_SESSION_TOOL_AUTH_HEADER)?.trim() || "";
    const orgId = orgIdFromBusinessConversation(body.payload?.conversation_id);
    if (!documentWork && toolAuth.length >= 20 && toolAuth.length <= 8_000) {
      await this.state.storage.put("toolAuth", {
        token: toolAuth,
        until: now + LOCK_MS,
        userId,
        agent: typeof body.agent === "string" ? body.agent : null,
        orgId,
      });
    } else if (!documentWork) {
      await this.state.storage.delete("toolAuth");
    }
    await this.state.storage.put("lastMessage", {
      event_id: body.event_id,
      at: now,
      agent: body.agent,
      // Store length only — never persist full message text in DO long-term beyond last turn.
      message_chars: body.payload?.message?.length ?? 0,
      conversation_id: body.payload?.conversation_id,
      org_id: orgId,
    });

    // A new chat turn must not replay a previous terminal on the case stream — that made the
    // browser treat the new ask as already done (empty / stale answer) before apps/ai replied.
    if (!documentWork) {
      await this.state.storage.delete("latestEvent");
      this.ring = this.ring.filter((item) => !TERMINAL_EVENTS.has(item.type));
    }

    this.pushEvent({
      id: body.event_id,
      at: now,
      type: "message_queued",
      payload: {
        case_id: body.case_id,
        agent: body.agent,
        conversation_id: body.payload?.conversation_id,
        turn_event_id: body.event_id,
      },
    });

    return Response.json({ status: "accepted", event_id: body.event_id }, { status: 202 });
  }

  private async handleInboundEvent(request: Request, userId: string | null): Promise<Response> {
    // AI Runtime / queue consumer pushes redacted status events for SSE fan-out.
    if (!userId) return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });
    const body = (await request.json()) as { type?: string; payload?: unknown; event_id?: string };
    const type = typeof body.type === "string" ? body.type : "agent_update";
    const id = typeof body.event_id === "string" ? body.event_id : crypto.randomUUID();
    const item = { id, at: Date.now(), type, payload: body.payload ?? {} };
    this.pushEvent(item);
    const closesChat = TERMINAL_EVENTS.has(type) && releasesChatLock(body.payload);
    if (closesChat) await this.state.storage.put("latestEvent", item);

    const meta = await this.readMeta();
    if (closesChat) {
      meta.lockUntil = 0;
      meta.turnDone = type !== "agent_error";
      await this.writeMeta(meta);
      await this.state.storage.delete("toolAuth");
    } else if (type === "token" && meta.lockUntil - Date.now() < 60_000 && meta.lockUntil > Date.now()) {
      meta.lockUntil = Date.now() + LOCK_MS;
      await this.writeMeta(meta);
      const auth = await this.state.storage.get<{ token: string; until: number; userId: string }>("toolAuth");
      if (auth?.token) {
        await this.state.storage.put("toolAuth", { ...auth, until: meta.lockUntil });
      }
    }
    return Response.json({ status: "ok" });
  }

  /** The member JWT for this open turn only. Cleared when the answer ends. */
  private async handleToolAuth(userId: string | null): Promise<Response> {
    if (!userId) return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });
    const meta = await this.readMeta();
    if (meta.lockUntil <= Date.now() || meta.turnDone) {
      return Response.json({ error: "CASE_UNLOCKED" }, { status: 409 });
    }
    const auth = await this.state.storage.get<{
      token: string;
      until: number;
      userId: string;
      agent?: string | null;
      orgId?: string | null;
    }>("toolAuth");
    if (!auth?.token || auth.userId !== userId || auth.until <= Date.now()) {
      return Response.json({ error: "TOOL_AUTH_MISSING" }, { status: 404 });
    }
    return Response.json({
      token: auth.token,
      ...(auth.orgId ? { org_id: auth.orgId } : {}),
      ...(auth.agent ? { agent: auth.agent } : {}),
    });
  }

  private handleStream(userId: string | null): Response {
    if (!userId) return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });

    const clientId = crypto.randomUUID();
    const stream = new ReadableStream<Uint8Array>({
      start: async (controller) => {
        this.clients.set(clientId, { id: clientId, controller });
        controller.enqueue(this.encoder.encode(`event: ready\ndata: ${JSON.stringify({ clientId })}\n\n`));
        const meta = await this.readMeta();
        const openTurnId = meta.lockUntil > Date.now() && !meta.turnDone ? meta.lastEventId : null;
        const replay = this.ring.slice(-8).filter((item) => {
          if (!TERMINAL_EVENTS.has(item.type)) return true;
          // While a turn is open, never replay an older terminal — wait for this turn's answer.
          if (openTurnId) return item.id === openTurnId || item.id.startsWith(`${openTurnId}:`);
          return true;
        });
        for (const item of replay) {
          controller.enqueue(
            this.encoder.encode(`event: ${item.type}\ndata: ${JSON.stringify(item.payload)}\n\n`),
          );
        }
        if (!openTurnId && !replay.some((item) => TERMINAL_EVENTS.has(item.type))) {
          const stored = await this.state.storage.get<SessionEvent>("latestEvent");
          if (stored) {
            controller.enqueue(
              this.encoder.encode(`event: ${stored.type}\ndata: ${JSON.stringify(stored.payload)}\n\n`),
            );
          }
        }
      },
      cancel: () => {
        this.clients.delete(clientId);
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        connection: "keep-alive",
      },
    });
  }

  private async readLatest(): Promise<SessionEvent | null> {
    const live = [...this.ring].reverse().find((item) => TERMINAL_EVENTS.has(item.type));
    if (live) return live;
    return (await this.state.storage.get<SessionEvent>("latestEvent")) ?? null;
  }

  private pushEvent(item: SessionEvent): void {
    this.ring.push(item);
    if (this.ring.length > MAX_RING) this.ring.splice(0, this.ring.length - MAX_RING);
    const chunk = this.encoder.encode(`event: ${item.type}\ndata: ${JSON.stringify(item.payload)}\n\n`);
    for (const [id, client] of this.clients) {
      try {
        client.controller.enqueue(chunk);
      } catch {
        this.clients.delete(id);
      }
    }
  }
}
