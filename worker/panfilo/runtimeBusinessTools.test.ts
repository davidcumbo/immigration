import { afterEach, describe, expect, it, vi } from "vitest";
import { runRuntimeBusinessRead } from "./runtimeBusinessTools";

const ORG = "44444444-4444-4444-8444-444444444444";
const USER = "33333333-3333-4333-8333-333333333333";

describe("runtime Business read tools", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns null for a Social tool name", async () => {
    const outcome = await runRuntimeBusinessRead({
      env: { SUPABASE_URL: "https://db.example", SUPABASE_ANON_KEY: "anon", SIGNING_SECRET: "secret-long-enough" },
      name: "get_pending_tasks",
      args: {},
      memberToken: "jwt",
      userId: USER,
      orgId: ORG,
      allowRate: async () => true,
    });
    expect(outcome).toBeNull();
  });

  it("refuses a Business read when the organization id is missing", async () => {
    const outcome = await runRuntimeBusinessRead({
      env: { SUPABASE_URL: "https://db.example", SUPABASE_ANON_KEY: "anon", SIGNING_SECRET: "secret-long-enough" },
      name: "get_case_desk",
      args: {},
      memberToken: "jwt",
      userId: USER,
      orgId: null,
      allowRate: async () => true,
    });
    expect(outcome).toMatchObject({ status: "error", code: "unavailable", name: "get_case_desk" });
  });

  it("runs get_case_desk as the member for this organization", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/business_panfilo_context")) {
        return new Response(JSON.stringify({ products_on: { market: true, talent: true, ads: true, relocation: true } }), { status: 200 });
      }
      if (url.endsWith("/business_panfilo_desk")) {
        expect(JSON.parse(String(init?.body))).toMatchObject({ p_org_id: ORG });
        return new Response(JSON.stringify({ inbox: 2, tasks: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ message: "unexpected" }), { status: 500 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await runRuntimeBusinessRead({
      env: { SUPABASE_URL: "https://db.example", SUPABASE_ANON_KEY: "anon", SIGNING_SECRET: "secret-long-enough-for-hmac" },
      name: "get_case_desk",
      args: {},
      memberToken: "biz-jwt",
      userId: USER,
      orgId: ORG,
      allowRate: async () => true,
    });

    expect(outcome).toMatchObject({ status: "ok", name: "get_case_desk" });
    expect(fetchMock).toHaveBeenCalled();
  });
});
