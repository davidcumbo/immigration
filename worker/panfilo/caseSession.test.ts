import { afterEach, describe, expect, it, vi } from "vitest";
import { CaseSessionDO } from "./caseSession";

const TENANT = "11111111-1111-4111-8111-111111111111";
const CASE_ID = "22222222-2222-4222-8222-222222222222";
const USER_A = "33333333-3333-4333-8333-333333333333";
const USER_B = "44444444-4444-4444-8444-444444444444";

function fakeState() {
  const store = new Map<string, unknown>();
  const storage = {
    get: async <T>(key: string) => store.get(key) as T | undefined,
    put: async (key: string, value: unknown) => {
      store.set(key, value);
    },
    delete: async (key: string) => {
      store.delete(key);
    },
  };
  const state = {
    storage,
    id: { toString: () => "case-do" },
  } as unknown as DurableObjectState;
  return { store, state };
}

function message(userId: string, key = "turn") {
  return new Request("https://panfilo.internal/message", {
    method: "POST",
    headers: { "x-panfilo-user": userId, "x-panfilo-tenant": TENANT },
    body: JSON.stringify({
      version: 1,
      event_id: crypto.randomUUID(),
      tenant_id: TENANT,
      case_id: CASE_ID,
      user_id: userId,
      idempotency_key: `${TENANT}:${CASE_ID}:${key}`,
      priority: "high",
      retry_count: 0,
      created_at: new Date().toISOString(),
      agent: "business_agent",
      payload: { message: "Olá", conversation_id: "biz:org" },
    }),
  });
}

describe("CaseSessionDO", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps the chat locked while answer pieces are still arriving", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-13T16:00:00Z"));
    const { state } = fakeState();
    const session = new CaseSessionDO(state);
    expect((await session.fetch(message(USER_A))).status).toBe(202);
    vi.advanceTimersByTime(170_000);
    await session.fetch(new Request("https://panfilo.internal/event", {
      method: "POST",
      headers: { "x-panfilo-user": USER_A },
      body: JSON.stringify({ type: "token", payload: { text: "Olá", index: 0 } }),
    }));
    vi.advanceTimersByTime(20_000);
    expect((await session.fetch(message(USER_B, "next"))).status).toBe(409);
  });

  it("does not store a lock refresh for every answer piece", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-13T16:00:00Z"));
    const { state } = fakeState();
    const storage = (state as unknown as { storage: { put: (key: string, value: unknown) => Promise<void> } }).storage;
    let metaWrites = 0;
    const put = storage.put.bind(storage);
    storage.put = async (key, value) => {
      if (key === "meta") metaWrites += 1;
      await put(key, value);
    };
    const session = new CaseSessionDO(state);
    expect((await session.fetch(message(USER_A))).status).toBe(202);
    const afterMessage = metaWrites;
    await session.fetch(new Request("https://panfilo.internal/event", {
      method: "POST",
      headers: { "x-panfilo-user": USER_A },
      body: JSON.stringify({ type: "token", payload: { text: "Olá", index: 0 } }),
    }));
    expect(metaWrites).toBe(afterMessage);
  });

  it("keeps the last answer after the in-memory ring is gone", async () => {
    const { store, state } = fakeState();
    const live = new CaseSessionDO(state);
    const posted = await live.fetch(new Request("https://panfilo.internal/event", {
      method: "POST",
      headers: { "x-panfilo-user": USER_A },
      body: JSON.stringify({
        type: "agent_response",
        event_id: "55555555-5555-4555-8555-555555555555",
        payload: { text: "Resposta curta" },
      }),
    }));
    expect(posted.status).toBe(200);

    const woken = new CaseSessionDO(state);
    const latest = await woken.fetch(new Request("https://panfilo.internal/latest", {
      method: "GET",
      headers: { "x-panfilo-user": USER_B },
    }));
    expect(await latest.json()).toMatchObject({
      event: { type: "agent_response", payload: { text: "Resposta curta" } },
    });
    expect(store.get("latestEvent")).toBeTruthy();
  });

  it("accepts a document while a chat turn still holds the case", async () => {
    const { state } = fakeState();
    const session = new CaseSessionDO(state);
    expect((await session.fetch(message(USER_A))).status).toBe(202);
    const document = await session.fetch(new Request("https://panfilo.internal/message", {
      method: "POST",
      headers: { "x-panfilo-user": USER_A, "x-panfilo-tenant": TENANT },
      body: JSON.stringify({
        version: 1,
        event_id: crypto.randomUUID(),
        tenant_id: TENANT,
        case_id: CASE_ID,
        user_id: USER_A,
        idempotency_key: `${TENANT}:${CASE_ID}:doc`,
        priority: "high",
        retry_count: 0,
        created_at: new Date().toISOString(),
        agent: "trip_agent",
        payload: { message: "Ler o passaporte", conversation_id: "journey:1", intent: "extract_document", document_id: CASE_ID },
      }),
    }));
    expect(document.status).toBe(202);
    await session.fetch(new Request("https://panfilo.internal/event", {
      method: "POST",
      headers: { "x-panfilo-user": USER_A },
      body: JSON.stringify({ type: "agent_response", payload: { text: "ficheiro lido", lane: "documents" } }),
    }));
    expect((await session.fetch(message(USER_B, "next"))).status).toBe(409);
  });

  it("lets a second staff member of the same tenant send after the turn ends", async () => {
    const { state } = fakeState();
    const session = new CaseSessionDO(state);
    expect((await session.fetch(message(USER_A))).status).toBe(202);
    await session.fetch(new Request("https://panfilo.internal/event", {
      method: "POST",
      headers: { "x-panfilo-user": USER_A },
      body: JSON.stringify({ type: "agent_response", payload: { text: "ok" } }),
    }));
    const again = await session.fetch(message(USER_A, "turn"));
    expect(again.status).toBe(202);
    expect(await again.json()).toMatchObject({ duplicate: true });
    const second = await session.fetch(message(USER_B, "next"));
    expect(second.status).toBe(202);
  });

  it("keeps the member token only while the chat turn is open", async () => {
    const { store, state } = fakeState();
    const session = new CaseSessionDO(state);
    const queued = await session.fetch(new Request("https://panfilo.internal/message", {
      method: "POST",
      headers: {
        "x-panfilo-user": USER_A,
        "x-panfilo-tenant": TENANT,
        "x-panfilo-tool-auth": "member-jwt-token-long-enough",
      },
      body: JSON.stringify({
        version: 1,
        event_id: crypto.randomUUID(),
        tenant_id: TENANT,
        case_id: CASE_ID,
        user_id: USER_A,
        idempotency_key: `${TENANT}:${CASE_ID}:auth`,
        priority: "high",
        retry_count: 0,
        created_at: new Date().toISOString(),
        agent: "trip_agent",
        payload: { message: "Olá", conversation_id: "journey:1" },
      }),
    }));
    expect(queued.status).toBe(202);
    const open = await session.fetch(new Request("https://panfilo.internal/tool-auth", {
      method: "GET",
      headers: { "x-panfilo-user": USER_A },
    }));
    expect(await open.json()).toEqual({ token: "member-jwt-token-long-enough", agent: "trip_agent" });
    await session.fetch(new Request("https://panfilo.internal/event", {
      method: "POST",
      headers: { "x-panfilo-user": USER_A },
      body: JSON.stringify({ type: "agent_response", payload: { text: "ok" } }),
    }));
    expect(store.get("toolAuth")).toBeUndefined();
    const closed = await session.fetch(new Request("https://panfilo.internal/tool-auth", {
      method: "GET",
      headers: { "x-panfilo-user": USER_A },
    }));
    expect(closed.status).toBe(409);
  });

  it("lets the same question try again after the queue did not take it", async () => {
    const { state } = fakeState();
    const session = new CaseSessionDO(state);
    expect((await session.fetch(message(USER_A))).status).toBe(202);
    await session.fetch(new Request("https://panfilo.internal/event", {
      method: "POST",
      headers: { "x-panfilo-user": USER_A, "x-panfilo-tenant": TENANT },
      body: JSON.stringify({ type: "agent_error", payload: { lane: "chat", text: null } }),
    }));
    const again = await session.fetch(message(USER_A, "turn"));
    expect(again.status).toBe(202);
    expect(await again.json()).not.toMatchObject({ duplicate: true });
  });

  it("does not replay a previous agent_error when a new chat turn opens the stream", async () => {
    const { store, state } = fakeState();
    const session = new CaseSessionDO(state);
    expect((await session.fetch(message(USER_A))).status).toBe(202);
    await session.fetch(new Request("https://panfilo.internal/event", {
      method: "POST",
      headers: { "x-panfilo-user": USER_A },
      body: JSON.stringify({
        type: "agent_error",
        event_id: "66666666-6666-4666-8666-666666666666",
        payload: { lane: "chat", text: null },
      }),
    }));
    expect(store.get("latestEvent")).toBeTruthy();
    expect((await session.fetch(message(USER_A, "retry-after-fail"))).status).toBe(202);
    expect(store.get("latestEvent")).toBeUndefined();

    const stream = await session.fetch(new Request("https://panfilo.internal/stream", {
      method: "GET",
      headers: { "x-panfilo-user": USER_A },
    }));
    expect(stream.status).toBe(200);
    const reader = stream.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (let i = 0; i < 6; i += 1) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.includes("message_queued")) break;
    }
    reader.cancel().catch(() => undefined);
    expect(text).toContain("event: ready");
    expect(text).toContain("message_queued");
    expect(text).not.toContain("agent_error");
  });
});
