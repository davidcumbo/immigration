import { afterEach, describe, expect, it, vi } from "vitest";
import consumer from "../../worker-panfilo/index";

const TENANT = "11111111-1111-4111-8111-111111111111";
const CASE_ID = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";
const EVENT = "44444444-4444-4444-8444-444444444444";

function chatEvent() {
  return {
    version: 1,
    event_id: EVENT,
    tenant_id: TENANT,
    case_id: CASE_ID,
    user_id: USER,
    idempotency_key: `${TENANT}:${CASE_ID}:${EVENT}`,
    priority: "high",
    retry_count: 0,
    created_at: "2026-11-13T16:00:00.000Z",
    agent: "trip_agent",
    payload: { message: "Olá", conversation_id: `case:${CASE_ID}`, intent: "answer" },
  };
}

function harness(status: number) {
  const posted: Array<Record<string, unknown>> = [];
  const ack = vi.fn();
  const retry = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status })));
  const env = {
    AI_RUNTIME_URL: "https://runtime.test",
    CASE_SESSION: {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async (_url: string, init?: RequestInit) => {
          posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return new Response("ok");
        },
      }),
    },
  };
  const batch = { messages: [{ id: "m1", body: chatEvent(), ack, retry }] };
  return { posted, ack, retry, env, batch };
}

describe("panfilo queue consumer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("tells the case when the runtime refuses the turn", async () => {
    const { posted, ack, retry, env, batch } = harness(400);
    await consumer.queue(batch as never, env as never);
    expect(ack).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
    expect(posted[0]).toMatchObject({ type: "agent_error", payload: { lane: "chat" } });
  });

  it("retries a runtime outage without closing the case", async () => {
    const { posted, ack, retry, env, batch } = harness(503);
    await consumer.queue(batch as never, env as never);
    expect(retry).toHaveBeenCalledOnce();
    expect(ack).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
  });

  it("retries workers.dev block / missing route instead of failing the case", async () => {
    for (const status of [403, 404]) {
      const { posted, ack, retry, env, batch } = harness(status);
      await consumer.queue(batch as never, env as never);
      expect(retry).toHaveBeenCalledOnce();
      expect(ack).not.toHaveBeenCalled();
      expect(posted).toEqual([]);
      vi.clearAllMocks();
    }
  });

  it("calls apps/ai through the AI_RUNTIME service binding when set", async () => {
    const posted: Array<Record<string, unknown>> = [];
    const ack = vi.fn();
    const retry = vi.fn();
    const runtimeFetch = vi.fn(async () =>
      new Response(
        `${JSON.stringify({ type: "result", payload: { answer: { text: "Olá", requires_human_review: false } } })}\n`,
        { status: 200, headers: { "content-type": "application/x-ndjson" } },
      ),
    );
    const env = {
      AI_RUNTIME: { fetch: runtimeFetch },
      CASE_SESSION: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async (_url: string, init?: RequestInit) => {
            posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
            return new Response("ok");
          },
        }),
      },
    };
    await consumer.queue(
      { messages: [{ id: "m1", body: chatEvent(), ack, retry }] } as never,
      env as never,
    );
    expect(runtimeFetch).toHaveBeenCalledOnce();
    expect(String(runtimeFetch.mock.calls[0]?.[0])).toContain("/v1/queue/ai-chat-realtime");
    expect(ack).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
    expect(posted.some((row) => row.type === "agent_response")).toBe(true);
  });

  // Fase 0 (C-3): retries are finite — the last one ends the turn visibly.
  it("fails the case visibly when retries are exhausted instead of dying silent", async () => {
    const { posted, ack, retry, env } = harness(503);
    const batch = {
      queue: "panfilo-ai-chat-realtime",
      messages: [{ id: "m1", body: chatEvent(), attempts: 10, ack, retry }],
    };
    await consumer.queue(batch as never, env as never);
    expect(ack).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
    expect(posted.some((row) => row.type === "agent_error")).toBe(true);
  });

  it("keeps retrying below the limit", async () => {
    const { posted, ack, retry, env } = harness(503);
    const batch = {
      queue: "panfilo-ai-chat-realtime",
      messages: [{ id: "m1", body: chatEvent(), attempts: 3, ack, retry }],
    };
    await consumer.queue(batch as never, env as never);
    expect(retry).toHaveBeenCalledOnce();
    expect(ack).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
  });

  it("retries a poison event so it lands in the DLQ instead of being acked away", async () => {
    const posted: Array<Record<string, unknown>> = [];
    const ack = vi.fn();
    const retry = vi.fn();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const env = {
      CASE_SESSION: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async (_url: string, init?: RequestInit) => {
            posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
            return new Response("ok");
          },
        }),
      },
    };
    const batch = {
      queue: "panfilo-ai-chat-realtime",
      messages: [{ id: "m1", body: { version: 1, event_id: "x" }, ack, retry }],
    };
    await consumer.queue(batch as never, env as never);
    expect(retry).toHaveBeenCalledOnce();
    expect(ack).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("panfilo_queue_poison"));
    error.mockRestore();
  });

  it("notifies the case from a dead letter and acks it", async () => {
    const posted: Array<Record<string, unknown>> = [];
    const ack = vi.fn();
    const retry = vi.fn();
    const env = {
      CASE_SESSION: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async (_url: string, init?: RequestInit) => {
            posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
            return new Response("ok");
          },
        }),
      },
    };
    const batch = {
      queue: "panfilo-ai-chat-realtime-dlq",
      messages: [{ id: "m1", body: chatEvent(), ack, retry }],
    };
    await consumer.queue(batch as never, env as never);
    expect(ack).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
    expect(posted.some((row) => row.type === "agent_error")).toBe(true);
  });

  it("logs and acks a poison dead letter without looping", async () => {
    const posted: Array<Record<string, unknown>> = [];
    const ack = vi.fn();
    const retry = vi.fn();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const env = {
      CASE_SESSION: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async (_url: string, init?: RequestInit) => {
            posted.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
            return new Response("ok");
          },
        }),
      },
    };
    const batch = {
      queue: "panfilo-ai-documents-dlq",
      messages: [{ id: "m1", body: { version: 99 }, ack, retry }],
    };
    await consumer.queue(batch as never, env as never);
    expect(ack).toHaveBeenCalledOnce();
    expect(retry).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("panfilo_dlq_poison"));
    error.mockRestore();
  });
});
