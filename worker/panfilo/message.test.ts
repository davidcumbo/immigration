import { describe, expect, it, vi } from "vitest";
import { assistantIntent, assistantLane, handlePanfiloCaseStream, queueForIntent, stableConversationId, toolArgs } from "./message";
import { isPanfiloChatEventV1 } from "./types";

describe("assistant lanes for 50k concurrent sessions", () => {
  it("keeps document analysis off the live chat queue", () => {
    expect(assistantLane("extract")).toBe("documents");
    expect(assistantLane("extract_document")).toBe("documents");
    expect(assistantLane("validate_document")).toBe("documents");
    expect(assistantLane("answer")).toBe("chat");
    expect(assistantLane(undefined)).toBe("chat");
    const chat = { send: async () => {} };
    const docs = { send: async () => {} };
    expect(queueForIntent({ PANFILO_AI_CHAT_QUEUE: chat, PANFILO_AI_DOC_QUEUE: docs }, "validate_document")).toBe(docs);
    expect(queueForIntent({ PANFILO_AI_CHAT_QUEUE: chat, PANFILO_AI_DOC_QUEUE: docs }, "answer")).toBe(chat);
    expect(queueForIntent({ PANFILO_AI_CHAT_QUEUE: chat }, "extract_document")).toBe(chat);
    expect(assistantIntent("create_invoice")).toBe("create_invoice");
    expect(assistantIntent("drop table")).toBe("answer");
    expect(stableConversationId("22222222-2222-4222-8222-222222222222", "")).toBe("case:22222222-2222-4222-8222-222222222222");
    expect(stableConversationId("22222222-2222-4222-8222-222222222222", "case:22222222-2222-4222-8222-222222222222")).toBe("case:22222222-2222-4222-8222-222222222222");
    expect(stableConversationId("22222222-2222-4222-8222-222222222222", "x".repeat(201))).toBe("case:22222222-2222-4222-8222-222222222222");
    expect(stableConversationId("22222222-2222-4222-8222-222222222222", "case:1\n2")).toBe("case:22222222-2222-4222-8222-222222222222");
    expect(toolArgs({ currency: "EUR", body: "x".repeat(500), nested: { a: 1 } })).toEqual({
      currency: "EUR",
      body: "x".repeat(240),
    });
  });
});

describe("PanfiloChatEventV1", () => {
  it("accepts a well-formed event", () => {
    expect(
      isPanfiloChatEventV1({
        version: 1,
        event_id: "11111111-1111-1111-1111-111111111111",
        tenant_id: "22222222-2222-2222-2222-222222222222",
        case_id: "33333333-3333-3333-3333-333333333333",
        user_id: "44444444-4444-4444-4444-444444444444",
        idempotency_key: "tenant:case:event",
        priority: "high",
        retry_count: 0,
        created_at: new Date().toISOString(),
        agent: "trip_agent",
        payload: {
          message: "What documents do I need?",
          conversation_id: "c1",
        },
      }),
    ).toBe(true);
  });

  it("rejects missing message", () => {
    expect(
      isPanfiloChatEventV1({
        version: 1,
        event_id: "11111111-1111-1111-1111-111111111111",
        tenant_id: "22222222-2222-2222-2222-222222222222",
        case_id: "33333333-3333-3333-3333-333333333333",
        user_id: "44444444-4444-4444-4444-444444444444",
        idempotency_key: "tenant:case:event",
        priority: "high",
        retry_count: 0,
        created_at: new Date().toISOString(),
        agent: "trip_agent",
        payload: { message: "", conversation_id: "c1" },
      }),
    ).toBe(false);
  });
});

describe("case stream membership", () => {
  const caseId = "22222222-2222-4222-8222-222222222222";
  const env = {
    PANFILO_CASE_AGENT: "on",
    SUPABASE_URL: "https://db.test",
    SUPABASE_ANON_KEY: "anon",
    CASE_SESSION: {
      idFromName: (name: string) => name,
      get: () => ({ fetch: async () => new Response("event: ready\ndata: {}\n\n", { status: 200 }) }),
    },
    RATE_LIMITER: {
      idFromName: () => "limit",
      get: () => ({ fetch: async () => Response.json({ allowed: true }) }),
    },
  };

  it("opens a case the member can read and hides one they cannot", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      return new Response(url.includes(caseId) ? JSON.stringify([{ id: caseId }]) : "[]", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const deps = { getBearerToken: () => "token", getUserId: async () => "user" };
    const ok = await handlePanfiloCaseStream(
      new Request(`https://immitrip.com/api/panfilo/case/stream?caseId=${caseId}`),
      env as never,
      deps,
    );
    expect(ok.status).toBe(200);
    const hidden = "33333333-3333-4333-8333-333333333333";
    const denied = await handlePanfiloCaseStream(
      new Request(`https://immitrip.com/api/panfilo/case/stream?caseId=${hidden}`),
      env as never,
      deps,
    );
    expect(denied.status).toBe(404);
    const limited = await handlePanfiloCaseStream(
      new Request(`https://immitrip.com/api/panfilo/case/stream?caseId=${caseId}`),
      { ...env, RATE_LIMITER: { idFromName: () => "limit", get: () => ({ fetch: async () => Response.json({ allowed: false }) }) } } as never,
      deps,
    );
    expect(limited.status).toBe(429);
    vi.unstubAllGlobals();
  });
});
