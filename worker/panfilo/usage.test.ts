/**
 * Fase 0 (C-2) — cost accounting for Panfilo turns.
 *
 * reservePanfiloTurn must fail closed (no config, no token → 503, no model
 * call), and settle/release must never throw, even when the DO token fetch
 * or the Supabase RPC is unavailable: a missed settlement is deferred to
 * the database's lazy expiry, never faked, and never drops the answer.
 */
import { describe, expect, it, vi } from "vitest";
import {
  PANFILO_MAX_OUTPUT_TOKENS,
  estimatePanfiloInputTokens,
  panfiloLimitResponse,
  releasePanfiloTurn,
  reservePanfiloTurn,
  settlePanfiloTurn,
} from "./usage";

const TENANT = "11111111-1111-4111-8111-111111111111";
const CASE_ID = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";
const EVENT = "44444444-4444-4444-8444-444444444444";

function chatEvent(overrides: Record<string, unknown> = {}) {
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
    ...overrides,
  };
}

function rpcResponse(body: unknown, status = 200) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("estimatePanfiloInputTokens", () => {
  it("counts the message plus a system allowance and rounds up", () => {
    // 1500 system chars ≈ 500 tokens; a 3-char message adds one more.
    expect(estimatePanfiloInputTokens("Olá")).toBe(501);
    expect(estimatePanfiloInputTokens("Olá", { journey: { origin: "AO" } })).toBeGreaterThan(501);
  });
});

describe("reservePanfiloTurn", () => {
  it("refuses without Supabase config (fail-closed, no model call)", async () => {
    const result = await reservePanfiloTurn("token", { SUPABASE_URL: undefined, SUPABASE_ANON_KEY: undefined }, {
      message: "Olá",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe("unavailable");
      expect(result.status).toBe(503);
    }
  });

  it("refuses without a member token", async () => {
    const result = await reservePanfiloTurn("", {
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_ANON_KEY: "anon",
    }, { message: "Olá" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(503);
  });

  it("reserves a turn through ai_begin_turn and returns the reservation id", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      rpcResponse({ success: true, reservation_id: "res-1", held_units: 1, source: "plan" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const result = await reservePanfiloTurn("jwt", {
        SUPABASE_URL: "https://proj.supabase.co",
        SUPABASE_ANON_KEY: "anon",
      }, { message: "Olá" });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.reservationId).toBe("res-1");
        expect(result.source).toBe("plan");
      }
      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toContain("/rest/v1/rpc/ai_begin_turn");
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      expect(body.p_feature).toBe("glm_chat");
      expect(body.p_max_output_tokens).toBe(PANFILO_MAX_OUTPUT_TOKENS);
      expect(body.p_estimated_input_tokens).toBe(501);
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("maps a limit response to a limit kind", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        rpcResponse({
          success: false,
          code: "D0005",
          details: {
            limit_type: "week",
            resets_at: "2026-11-14T00:00:00Z",
            plan_name: "free",
          },
        }),
      ),
    );
    try {
      const result = await reservePanfiloTurn("jwt", {
        SUPABASE_URL: "https://proj.supabase.co",
        SUPABASE_ANON_KEY: "anon",
      }, { message: "Olá" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.kind).toBe("limit");
        expect(result.status).toBe(429);
        const response = panfiloLimitResponse(result);
        expect(response.status).toBe(429);
        expect(response.headers.get("Retry-After")).toBe("3600");
        const body = (await response.json()) as Record<string, unknown>;
        expect(body.error).toBe("AI_LIMIT");
        expect(body.limit_type).toBe("week");
        expect(body.resets_at).toBe("2026-11-14T00:00:00Z");
        expect(body.plan).toBe("free");
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("maps a compliance refusal to 423", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => rpcResponse({ success: false, code: "D0006" })),
    );
    try {
      const result = await reservePanfiloTurn("jwt", {
        SUPABASE_URL: "https://proj.supabase.co",
        SUPABASE_ANON_KEY: "anon",
      }, { message: "Olá" });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(423);
        const response = panfiloLimitResponse(result);
        expect(response.status).toBe(423);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("settlePanfiloTurn / releasePanfiloTurn", () => {
  it("does nothing without a reservation id", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      await settlePanfiloTurn(chatEvent() as never, {}, "answer");
      await releasePanfiloTurn(chatEvent() as never, {}, "failed");
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("settles with the DO token and the estimated counts", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const env = {
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_ANON_KEY: "anon",
      CASE_SESSION: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async () => rpcResponse({ token: "member-jwt-token-0123456789" }),
        }),
      },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push([url, init]);
        return rpcResponse({ success: true, settled_units: 1, returned_units: 0 });
      }),
    );
    try {
      await settlePanfiloTurn(chatEvent({ reservation_id: "res-1" }) as never, env as never, "Olá, aqui está o plano.");
      expect(calls).toHaveLength(1);
      const [url, init] = calls[0];
      expect(url).toContain("/rest/v1/rpc/ai_settle_turn");
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.p_reservation_id).toBe("res-1");
      expect(body.p_tokens_estimated).toBe(true);
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        "Bearer member-jwt-token-0123456789",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("never throws when the DO token fetch fails", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const env = {
      SUPABASE_URL: "https://proj.supabase.co",
      SUPABASE_ANON_KEY: "anon",
      CASE_SESSION: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async () => {
            throw new Error("do down");
          },
        }),
      },
    };
    try {
      await expect(
        settlePanfiloTurn(chatEvent({ reservation_id: "res-1" }) as never, env as never, "answer"),
      ).resolves.toBe(false);
      await expect(
        releasePanfiloTurn(chatEvent({ reservation_id: "res-1" }) as never, env as never, "failed"),
      ).resolves.toBe(false);
      expect(log).toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
});
