#!/usr/bin/env node
/**
 * Live smoke against immigration-ai for a known e2e case fixture.
 * Reads shared secret from %TEMP%/panfilo-ai-runtime-shared.secret
 * Response is NDJSON: token lines then a final {type:"result",payload}.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const BASE = "https://immigration-ai.edximmigration7.workers.dev";
const secret = readFileSync(
  join(process.env.TEMP || process.env.TMPDIR || "/tmp", "panfilo-ai-runtime-shared.secret"),
  "utf8",
).trim();

const tenantId = "b1000000-0000-4000-8000-000000000001";
const caseId = "b1000000-0000-4000-8000-000000000002";
const userId = "01948b24-a9f8-484f-9411-e21d2662cb0d";
const docId = "b1000000-0000-4000-8000-000000000003";

function parseNdjson(text) {
  let result = null;
  let tokens = 0;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let row;
    try {
      row = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (row?.type === "token") tokens += 1;
    if (row?.type === "result" && row.payload && typeof row.payload === "object") {
      result = row.payload;
    }
  }
  return { result, tokens };
}

async function intake(agent, intent, message, extra = {}) {
  const eventId = randomUUID();
  const body = {
    event_id: eventId,
    tenant_id: tenantId,
    case_id: caseId,
    user_id: userId,
    idempotency_key: `e2e-${eventId}`,
    priority: "normal",
    retry_count: 0,
    created_at: new Date().toISOString(),
    agent,
    payload: {
      message,
      jurisdiction: "PT",
      visa_category: "study",
      intent,
      conversation_id: `e2e-${intent}-${eventId.slice(0, 8)}`,
      ...extra,
    },
  };
  const res = await fetch(`${BASE}/v1/queue/ai-chat-realtime`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${secret}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  const { result, tokens } = parseNdjson(text);
  return { status: res.status, result, tokens, thread_id: result?.thread_id ?? null };
}

const answer = await intake("trip_agent", "answer", "What documents do I need for study in Portugal?");
const requestDoc = await intake("trip_agent", "request_doc", "I need to upload my passport");
const extract = await intake("trip_agent", "extract", `Extract document ${docId}`, {
  document_id: docId,
  r2_key: "journey/private/e2e-immutable.pdf",
});
const business = await intake(
  "business_agent",
  "answer",
  "List pending human approvals for our emigration desk.",
);

const threadOk = typeof answer.thread_id === "string"
  && answer.thread_id.startsWith(`tenant:${tenantId}:case:${caseId}:thread:`);

console.log(
  JSON.stringify(
    {
      gate: {
        graph_ok_thread: threadOk,
        answer_tokens: answer.tokens,
        answer_citations: answer.result?.answer?.citations?.length ?? 0,
      },
      answer: {
        status: answer.status,
        citations: answer.result?.answer?.citations?.length ?? 0,
        visa_claim: answer.result?.answer?.visa_approval_claimed ?? null,
        text_prefix: String(answer.result?.answer?.text || "").slice(0, 80),
        thread_id: answer.thread_id,
        tokens: answer.tokens,
      },
      request_doc: {
        status: requestDoc.status,
        pending_approval_id: requestDoc.result?.pending_approval_id ?? null,
        data_status: requestDoc.result?.answer?.status ?? null,
        tokens: requestDoc.tokens,
      },
      extract: {
        status: extract.status,
        ocr_adapter: extract.result?.answer?.ocr_adapter ?? null,
        requires_human_review: extract.result?.answer?.requires_human_review ?? null,
        non_conformities: extract.result?.answer?.non_conformities?.length ?? 0,
        tokens: extract.tokens,
      },
      business: {
        status: business.status,
        text_prefix: String(business.result?.answer?.text || "").slice(0, 80),
        tokens: business.tokens,
        thread_id: business.thread_id,
      },
    },
    null,
    2,
  ),
);

if (!threadOk || answer.status !== 200 || answer.tokens < 1 || (answer.result?.answer?.citations?.length ?? 0) < 1) {
  process.exitCode = 1;
}
