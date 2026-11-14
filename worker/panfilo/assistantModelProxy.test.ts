import { describe, expect, it, vi } from "vitest";
import { ASSISTANT_STACK_PRIMARY, handleAssistantModelProxy } from "./assistantModelProxy";

const SECRET = "runtime-shared-secret-value";

function req(body: unknown, auth = `Bearer ${SECRET}`): Request {
  return new Request("https://immitrip.com/api/internal/panfilo/assistant-chat", {
    method: "POST",
    headers: { authorization: auth, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("handleAssistantModelProxy", () => {
  it("refuses a missing or wrong shared secret", async () => {
    const runJourneyChain = vi.fn();
    const env = { AI_RUNTIME_SHARED_SECRET: SECRET };
    expect((await handleAssistantModelProxy(req({ messages: [{ role: "user", content: "oi" }] }, "Bearer wrong"), env, { runJourneyChain })).status).toBe(401);
    expect((await handleAssistantModelProxy(req({ messages: [{ role: "user", content: "oi" }] }, ""), env, { runJourneyChain })).status).toBe(401);
    expect(runJourneyChain).not.toHaveBeenCalled();
  });

  it("refuses when the journey chain returns no upstream", async () => {
    const res = await handleAssistantModelProxy(
      req({ messages: [{ role: "user", content: "oi" }] }),
      { AI_RUNTIME_SHARED_SECRET: SECRET },
      {
        runJourneyChain: async () => ({ upstream: null, modelId: ASSISTANT_STACK_PRIMARY, stage: "primary:premium" }),
      },
    );
    expect(res.status).toBe(503);
  });

  it("streams the journey-chain upstream and records the model stage", async () => {
    const upstream = new Response("data: {\"choices\":[{\"delta\":{\"content\":\"Olá\"}}]}\n\n", {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
    const runJourneyChain = vi.fn(async (
      conversation: Array<{ role: string; content: string }>,
      opts: { maxTokens: number; temperature: number },
    ) => {
      expect(conversation).toEqual([
        { role: "system", content: "Be brief." },
        { role: "user", content: "oi" },
      ]);
      expect(opts.maxTokens).toBe(40);
      expect(opts.temperature).toBe(0.2);
      return { upstream, modelId: ASSISTANT_STACK_PRIMARY, stage: "primary:premium" };
    });

    const res = await handleAssistantModelProxy(
      req({
        model: ASSISTANT_STACK_PRIMARY,
        messages: [
          { role: "system", content: "Be brief." },
          { role: "user", content: "oi" },
        ],
        stream: true,
        max_tokens: 40,
        temperature: 0.2,
      }),
      { AI_RUNTIME_SHARED_SECRET: SECRET, ANTHROPIC_API_KEY: "sk-test" },
      { runJourneyChain },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-himmih-model")).toBe(ASSISTANT_STACK_PRIMARY);
    expect(res.headers.get("x-himmih-model-stage")).toBe("primary:premium");
    expect(await res.text()).toContain("Olá");
    expect(runJourneyChain).toHaveBeenCalledOnce();
  });

  it("advertises Claude Haiku as the stack primary", () => {
    expect(ASSISTANT_STACK_PRIMARY).toBe("claude-haiku-5-5");
  });
});
