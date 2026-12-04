import { describe, expect, it, vi } from "vitest";
import { panfiloRuntimeStatusForStaff } from "./runtimeStatus";

describe("panfiloRuntimeStatusForStaff", () => {
  it("hides the status from accounts that cannot manage AI", async () => {
    const result = await panfiloRuntimeStatusForStaff(
      { PANFILO_RUNTIME: "on", PANFILO_AI_CHAT_QUEUE: {} },
      async () => ({ ok: true, data: false }),
    );
    expect(result.status).toBe(404);
  });

  it("reports runtime on, queue bound, and apps/ai graph when healthy", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({
        status: "ok",
        service: "immitrip-ai",
        graph: "langgraph_postgres",
      }), { status: 200 }),
    );
    const result = await panfiloRuntimeStatusForStaff(
      { PANFILO_RUNTIME: "on", PANFILO_AI_CHAT_QUEUE: {} },
      async () => ({ ok: true, data: true }),
      fetchImpl as unknown as typeof fetch,
    );
    expect(result.status).toBe(200);
    expect(result.body.data).toEqual({
      runtime: "on",
      owns_turn: true,
      queue_bound: true,
      ai: {
        reachable: true,
        status: "ok",
        graph: "langgraph_postgres",
        graph_error: null,
        service: "immitrip-ai",
      },
    });
  });

  it("still returns the flag when apps/ai is unreachable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network");
    });
    const result = await panfiloRuntimeStatusForStaff(
      { PANFILO_RUNTIME: "on", PANFILO_AI_CHAT_QUEUE: {} },
      async () => ({ ok: true, data: true }),
      fetchImpl as unknown as typeof fetch,
    );
    expect(result.body.data?.runtime).toBe("on");
    expect(result.body.data?.ai.reachable).toBe(false);
  });

  it("prefers the AI_RUNTIME service binding over the public health URL", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("must not use public URL");
    });
    const runtimeFetch = vi.fn(async () =>
      new Response(JSON.stringify({
        status: "ok",
        service: "immitrip-ai",
        graph: "langgraph_postgres",
      }), { status: 200 }),
    );
    const result = await panfiloRuntimeStatusForStaff(
      {
        PANFILO_RUNTIME: "on",
        PANFILO_AI_CHAT_QUEUE: {},
        AI_RUNTIME: { fetch: runtimeFetch } as unknown as Fetcher,
      },
      async () => ({ ok: true, data: true }),
      fetchImpl as unknown as typeof fetch,
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(runtimeFetch).toHaveBeenCalledOnce();
    expect(result.body.data?.ai.reachable).toBe(true);
  });
});
