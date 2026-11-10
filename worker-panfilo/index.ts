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

export { CaseSessionDO } from "../worker/panfilo/caseSession";

interface Env {
  CASE_SESSION?: DurableObjectNamespace;
  AI_RUNTIME_URL?: string;
  AI_RUNTIME_SHARED_SECRET?: string;
}

class RetryableError extends Error {}

async function forwardToAiRuntime(event: PanfiloChatEventV1, env: Env): Promise<Record<string, unknown>> {
  const base = (env.AI_RUNTIME_URL || "").replace(/\/$/, "");
  if (!base) {
    throw new Error("AI_RUNTIME_URL_UNSET");
  }
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (env.AI_RUNTIME_SHARED_SECRET) {
    headers.authorization = `Bearer ${env.AI_RUNTIME_SHARED_SECRET}`;
  }
  const res = await fetch(`${base}/v1/queue/ai-chat-realtime`, {
    method: "POST",
    headers,
    body: JSON.stringify(event),
  });
  if (res.status === 429 || res.status >= 500) {
    throw new RetryableError(`ai_runtime_${res.status}`);
  }
  if (!res.ok) {
    throw new Error(`ai_runtime_${res.status}`);
  }
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

async function notifySession(event: PanfiloChatEventV1, payload: Record<string, unknown>, env: Env): Promise<void> {
  if (!env.CASE_SESSION) return;
  const id = env.CASE_SESSION.idFromName(`case:${event.case_id}`);
  const stub = env.CASE_SESSION.get(id);
  const answer = payload.answer as
    | { text?: string; requires_human_review?: boolean; confidence?: string }
    | undefined;
  const type =
    payload.pending_approval_id || answer?.requires_human_review
      ? "approval_required"
      : "agent_response";
  const text =
    typeof answer?.text === "string" ? answer.text.slice(0, 2000) : undefined;
  await stub.fetch("https://panfilo.internal/event", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [CASE_SESSION_USER_HEADER]: event.user_id,
      [CASE_SESSION_TENANT_HEADER]: event.tenant_id,
    },
    body: JSON.stringify({
      event_id: event.event_id,
      type,
      payload: {
        case_id: event.case_id,
        agent: event.agent,
        pending_approval_id: payload.pending_approval_id ?? null,
        requires_human_review: Boolean(answer?.requires_human_review),
        confidence: answer?.confidence ?? null,
        text: text ?? null,
      },
    }),
  });
}

export default {
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      try {
        const body = msg.body;
        if (!isPanfiloChatEventV1(body)) {
          console.error(JSON.stringify({ msg: "panfilo_queue_poison", id: msg.id }));
          msg.ack();
          continue;
        }
        const result = await forwardToAiRuntime(body, env);
        await notifySession(body, result, env);
        msg.ack();
      } catch (error) {
        const retryable = error instanceof RetryableError;
        console.error(
          JSON.stringify({
            msg: "panfilo_queue_error",
            retryable,
            error: error instanceof Error ? error.message : "unknown",
          }),
        );
        if (retryable) msg.retry({ delaySeconds: 30 });
        else msg.ack();
      }
    }
  },
};
