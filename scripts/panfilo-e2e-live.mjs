#!/usr/bin/env node
/**
 * Live smoke against immigration-ai for a known e2e case fixture.
 * Reads shared secret from %TEMP%/panfilo-ai-runtime-shared.secret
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

async function intake(intent, message, extra = {}) {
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
    agent: "trip_agent",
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
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

const answer = await intake("answer", "What documents do I need for study in Portugal?");
const requestDoc = await intake("request_doc", "I need to upload my passport");
const extract = await intake("extract", `Extract document ${docId}`, {
  document_id: docId,
  r2_key: "journey/private/e2e-immutable.pdf",
});

console.log(
  JSON.stringify(
    {
      answer: {
        status: answer.status,
        citations: answer.json?.answer?.citations?.length ?? 0,
        visa_claim: answer.json?.answer?.visa_approval_claimed,
        text_prefix: String(answer.json?.answer?.text || "").slice(0, 80),
      },
      request_doc: {
        status: requestDoc.status,
        pending_approval_id: requestDoc.json?.pending_approval_id ?? null,
        data_status: requestDoc.json?.answer?.status ?? null,
      },
      extract: {
        status: extract.status,
        ocr_adapter: extract.json?.answer?.ocr_adapter ?? null,
        requires_human_review: extract.json?.answer?.requires_human_review ?? null,
        non_conformities: extract.json?.answer?.non_conformities?.length ?? 0,
      },
    },
    null,
    2,
  ),
);
