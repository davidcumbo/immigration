import { describe, expect, it, vi } from "vitest";
import { handleBusinessRequest, type BusinessDeps, type BusinessEnv } from "../api";
import { BUSINESS_SESSION_COOKIE, businessSessionCodec as codec } from "../session";
import { paymentsHarness } from "../../billing/payments/testkit";

const SECRET = "business-test-signing-secret-0123456789";
const USER = "11111111-1111-4111-8111-111111111111";
const CASE_ID = "22222222-2222-4222-8222-222222222222";
const BUSINESS = "https://business.immitrip.com";

function deps(): BusinessDeps {
  return {
    securityHeaders: { "X-Content-Type-Options": "nosniff" },
    getUserId: async (token) => (token === "biz-access" ? USER : null),
    getBearerToken: () => null,
    allowRateLimit: async () => true,
    readBoundedJson: async (request) => JSON.parse(await request.text()),
    readBoundedBody: async (request) => new Uint8Array(await request.arrayBuffer()),
    payments: paymentsHarness().deps,
  };
}

function env(seen: { names: string[] }): BusinessEnv {
  return {
    SUPABASE_URL: "https://db.test",
    SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-key",
    SIGNING_SECRET: SECRET,
    CASE_SESSION: {
      idFromName: (name: string) => {
        seen.names.push(name);
        return name as unknown as DurableObjectId;
      },
      get: () => ({
        fetch: async () => new Response("event: token\ndata: {\"text\":\"Ola\"}\n\n", {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
      }),
    } as unknown as DurableObjectNamespace,
  };
}

async function cookie(): Promise<string> {
  const session = codec.create(USER, "biz-access", "biz-refresh", Math.floor(Date.now() / 1000) + 3600);
  return `${BUSINESS_SESSION_COOKIE}=${await codec.seal(session, SECRET)}`;
}

describe("business case stream", () => {
  it("streams a case the member can read and hides one they cannot", async () => {
    const seen = { names: [] as string[] };
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(CASE_ID)) return new Response(JSON.stringify([{ id: CASE_ID }]), { status: 200 });
      return new Response("[]", { status: 200 });
    }));
    const headers = { Cookie: await cookie(), "Sec-Fetch-Site": "same-origin" };
    const ok = await handleBusinessRequest(
      new Request(`${BUSINESS}/api/biz/panfilo/stream?caseId=${CASE_ID}`, { headers }),
      new URL(`${BUSINESS}/api/biz/panfilo/stream?caseId=${CASE_ID}`),
      env(seen),
      deps(),
    );
    expect(ok?.status).toBe(200);
    expect(await ok?.text()).toContain("Ola");
    expect(seen.names).toEqual([`case:${CASE_ID}`]);

    const hidden = "33333333-3333-4333-8333-333333333333";
    const denied = await handleBusinessRequest(
      new Request(`${BUSINESS}/api/biz/panfilo/stream?caseId=${hidden}`, { headers }),
      new URL(`${BUSINESS}/api/biz/panfilo/stream?caseId=${hidden}`),
      env(seen),
      deps(),
    );
    expect(denied?.status).toBe(404);
    vi.unstubAllGlobals();
  });
});
