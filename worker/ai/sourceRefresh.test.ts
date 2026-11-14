import { describe, expect, it, vi } from "vitest";
import {
  advanceSourceRefresh,
  factBody,
  SOURCE_REFRESH_UNITS,
  sourceFactUpsertForStaff,
  sourceFactsForStaff,
  sourceRefreshForStaff,
  type SourceRpc,
} from "./sourceRefresh";

describe("weekly source base", () => {
  it("drops an email before a fact is stored", () => {
    const body = factBody([{ title: "AIMA", email: "desk@aima.gov.pt", note: "portal" }]);
    expect(body).toContain("AIMA");
    expect(body).not.toContain("@");
  });

  it("does not start a source when the token is absent", async () => {
    const service = vi.fn<SourceRpc>();
    const result = await advanceSourceRefresh({}, { service });
    expect(result).toEqual({ enabled: false, ran: false });
    expect(service).not.toHaveBeenCalled();
  });

  it("runs one catalog step and does not replace a fact when the actor refuses", async () => {
    const service = vi.fn<SourceRpc>(async (fn) => {
      if (fn === "ai_source_refresh_claim") return { ok: true, status: 200, data: { due: true, order_id: "order-1", step: 0 } };
      return { ok: true, status: 200, data: { step: 1, done: false } };
    });
    const fetchImpl = vi.fn(async () => new Response("no", { status: 402 }));
    const result = await advanceSourceRefresh({ APIFY_TOKEN: "token" }, { service, fetchImpl });
    expect(result).toEqual({ enabled: true, ran: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const store = service.mock.calls.find((call) => call[0] === "ai_source_refresh_store");
    expect(store?.[1]).toMatchObject({
      p_order: "order-1",
      p_source: SOURCE_REFRESH_UNITS[0].source,
      p_scope: SOURCE_REFRESH_UNITS[0].scope,
      p_body: "",
      p_finish: false,
    });
  });

  it("finishes the order on the last step", async () => {
    const service = vi.fn<SourceRpc>(async (fn) => {
      if (fn === "ai_source_refresh_claim") {
        return { ok: true, status: 200, data: { due: true, order_id: "order-9", step: SOURCE_REFRESH_UNITS.length - 1 } };
      }
      return { ok: true, status: 200, data: { done: true } };
    });
    const fetchImpl = vi.fn(async () => new Response("no", { status: 402 }));
    await advanceSourceRefresh({ APIFY_TOKEN: "token" }, { service, fetchImpl });
    const store = service.mock.calls.find((call) => call[0] === "ai_source_refresh_store");
    expect(store?.[1]).toMatchObject({ p_finish: true, p_source: "visa_requirements", p_scope: "by-country" });
  });

  it("includes the four owner Actors in the weekly catalog", () => {
    const actors = SOURCE_REFRESH_UNITS.map((unit) => unit.actor);
    expect(actors).toEqual(expect.arrayContaining([
      "abiding_worth/fcdo-travel-advice",
      "abiding_worth/itamaraty-travel-advisories",
      "abiding_worth/africa-official-visa-portals",
      "abiding_worth/visa-requirements-by-country",
    ]));
    expect(SOURCE_REFRESH_UNITS).toHaveLength(13);
  });


  it("hides the order from someone who cannot manage the assistant", async () => {
    const userRpc = vi.fn<SourceRpc>(async () => ({ ok: true, status: 200, data: false }));
    const result = await sourceRefreshForStaff("POST", userRpc);
    expect(result.status).toBe(404);
    expect(userRpc).toHaveBeenCalledTimes(1);
  });

  it("orders the update for staff", async () => {
    const userRpc = vi.fn<SourceRpc>(async (fn) => (
      fn === "ai_can_manage"
        ? { ok: true, status: 200, data: true }
        : { ok: true, status: 200, data: { accepted: true, reason: "ordered" } }
    ));
    const result = await sourceRefreshForStaff("POST", userRpc);
    expect(result).toEqual({ status: 200, body: { data: { accepted: true, reason: "ordered" } } });
    expect(userRpc.mock.calls.map((call) => call[0])).toEqual(["ai_can_manage", "ai_source_refresh_order"]);
  });

  it("lists catalog units with stored facts for staff", async () => {
    const userRpc = vi.fn<SourceRpc>(async (fn) => {
      if (fn === "ai_can_manage") return { ok: true, status: 200, data: true };
      if (fn === "ai_source_facts_admin_list") {
        return {
          ok: true,
          status: 200,
          data: [{ source_key: "travel_advisories", scope: "all", body: "risk low", fetched_at: "2026-11-01T00:00:00Z" }],
        };
      }
      return { ok: false, status: 500, data: null };
    });
    const result = await sourceFactsForStaff(userRpc);
    expect(result.status).toBe(200);
    const units = (result.body.data as { units: Array<{ source_key: string; body: string }> }).units;
    expect(units).toHaveLength(SOURCE_REFRESH_UNITS.length);
    expect(units[0]).toMatchObject({ source_key: "travel_advisories", body: "risk low" });
  });

  it("refuses fact upsert when staff cannot manage", async () => {
    const userRpc = vi.fn<SourceRpc>(async () => ({ ok: true, status: 200, data: false }));
    const result = await sourceFactUpsertForStaff({ source_key: "uscis", scope: "I-130", body: "ok" }, userRpc);
    expect(result.status).toBe(404);
    expect(userRpc).toHaveBeenCalledTimes(1);
  });
});
