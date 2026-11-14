import { describe, expect, it, vi } from "vitest";
import { handleAssistantModelProxy } from "./assistantModelProxy";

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
    const env = { AI_RUNTIME_SHARED_SECRET: SECRET, CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_API_TOKEN: "tok" };
    expect((await handleAssistantModelProxy(req({ messages: [{ role: "user", content: "oi" }] }, "Bearer wrong"), env)).status).toBe(401);
    expect((await handleAssistantModelProxy(req({ messages: [{ role: "user", content: "oi" }] }, ""), env)).status).toBe(401);
  });

  it("refuses when Workers AI credentials are missing", async () => {
    const res = await handleAssistantModelProxy(
      req({ messages: [{ role: "user", content: "oi" }] }),
      { AI_RUNTIME_SHARED_SECRET: SECRET },
    );
    expect(res.status).toBe(503);
  });

  it("streams an OpenAI-compatible upstream body", async () => {
    const upstream = new Response("data: {\"choices\":[{\"delta\":{\"content\":\"Olá\"}}]}\n\n", {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
    const fetchMock = vi.fn(async () => upstream);
    vi.stubGlobal("fetch", fetchMock);
    try {
      const res = await handleAssistantModelProxy(
        req({
          model: "@cf/meta/llama-3.2-3b-instruct",
          messages: [
            { role: "system", content: "Be brief." },
            { role: "user", content: "oi" },
          ],
          stream: true,
          max_tokens: 40,
        }),
        {
          AI_RUNTIME_SHARED_SECRET: SECRET,
          CLOUDFLARE_ACCOUNT_ID: "17c5b1e08e1e88ce1d6490ab28ddc4a3",
          CLOUDFLARE_API_TOKEN: "cf-token",
          AI_GATEWAY_ID: "immigration-chatbot",
          CF_AI_GATEWAY_TOKEN: "aig-token",
        },
      );
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("Olá");
      expect(fetchMock).toHaveBeenCalledOnce();
      const init = fetchMock.mock.calls[0][1] as RequestInit;
      const headers = init.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer cf-token");
      expect(headers["cf-aig-authorization"]).toBe("Bearer aig-token");
      const sent = JSON.parse(String(init.body)) as { model: string; max_tokens: number };
      expect(sent.model).toBe("workers-ai/@cf/meta/llama-3.2-3b-instruct");
      expect(sent.max_tokens).toBe(40);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
