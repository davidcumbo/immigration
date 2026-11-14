import { describe, expect, it, vi } from "vitest";
import { handleRuntimeMemberTool } from "./runtimeTools";

describe("runtime member tools", () => {
  it("refuses a missing shared secret", async () => {
    const response = await handleRuntimeMemberTool(
      new Request("https://edge/tools", { method: "POST", headers: { authorization: "Bearer x" }, body: "{}" }),
      {},
      async () => ({}),
    );
    expect(response.status).toBe(401);
  });

  it("refuses a write tool name", async () => {
    const response = await handleRuntimeMemberTool(
      new Request("https://edge/tools", {
        method: "POST",
        headers: { authorization: "Bearer secret", "content-type": "application/json" },
        body: JSON.stringify({
          case_id: "22222222-2222-4222-8222-222222222222",
          user_id: "33333333-3333-4333-8333-333333333333",
          tenant_id: "11111111-1111-4111-8111-111111111111",
          name: "create_case",
          arguments: {},
        }),
      }),
      { AI_RUNTIME_SHARED_SECRET: "secret", CASE_SESSION: { get: () => ({ fetch: vi.fn() }) } as unknown as DurableObjectNamespace },
      async () => ({}),
    );
    expect(response.status).toBe(403);
  });

  it("runs a read tool with the token from the open case", async () => {
    const run = vi.fn(async () => ({ status: "ok", name: "get_dashboard_summary", result: { ready: true } }));
    const response = await handleRuntimeMemberTool(
      new Request("https://edge/tools", {
        method: "POST",
        headers: { authorization: "Bearer secret", "content-type": "application/json" },
        body: JSON.stringify({
          case_id: "22222222-2222-4222-8222-222222222222",
          user_id: "33333333-3333-4333-8333-333333333333",
          tenant_id: "11111111-1111-4111-8111-111111111111",
          name: "get_dashboard_summary",
          arguments: {},
        }),
      }),
      {
        AI_RUNTIME_SHARED_SECRET: "secret",
        CASE_SESSION: {
          get: () => ({
            fetch: async () => new Response(JSON.stringify({ token: "member-jwt" }), { status: 200 }),
          }),
          idFromName: (name: string) => name,
        } as unknown as DurableObjectNamespace,
      },
      run,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      name: "get_dashboard_summary",
      result: { status: "ok", name: "get_dashboard_summary", result: { ready: true } },
    });
    expect(run).toHaveBeenCalledWith(
      "get_dashboard_summary",
      {},
      "member-jwt",
      "33333333-3333-4333-8333-333333333333",
      {
        orgId: null,
        agent: null,
        tenantId: "11111111-1111-4111-8111-111111111111",
        caseId: "22222222-2222-4222-8222-222222222222",
      },
    );
  });

  it("passes the organization id from the open business case", async () => {
    const run = vi.fn(async () => ({ status: "ok", name: "get_case_desk", result: { inbox: 0 } }));
    const response = await handleRuntimeMemberTool(
      new Request("https://edge/tools", {
        method: "POST",
        headers: { authorization: "Bearer secret", "content-type": "application/json" },
        body: JSON.stringify({
          case_id: "22222222-2222-4222-8222-222222222222",
          user_id: "33333333-3333-4333-8333-333333333333",
          tenant_id: "11111111-1111-4111-8111-111111111111",
          name: "get_case_desk",
          arguments: {},
        }),
      }),
      {
        AI_RUNTIME_SHARED_SECRET: "secret",
        CASE_SESSION: {
          get: () => ({
            fetch: async () => new Response(JSON.stringify({
              token: "biz-jwt",
              org_id: "44444444-4444-4444-8444-444444444444",
              agent: "business_agent",
            }), { status: 200 }),
          }),
          idFromName: (name: string) => name,
        } as unknown as DurableObjectNamespace,
      },
      run,
    );
    expect(response.status).toBe(200);
    expect(run).toHaveBeenCalledWith(
      "get_case_desk",
      {},
      "biz-jwt",
      "33333333-3333-4333-8333-333333333333",
      expect.objectContaining({ orgId: "44444444-4444-4444-8444-444444444444", agent: "business_agent" }),
    );
  });
});
