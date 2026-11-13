import { describe, expect, it, vi } from "vitest";
import { redactApifyRow, runApifyActor } from "./apify";
import { googleFlightsProvider } from "./apifyProviders";
import { configuredTravelProviders } from "./providers";

describe("Apify sources", () => {
  it("does not start a live flight or hotel search from a conversation", () => {
    expect(configuredTravelProviders({})).toEqual([]);
    expect(configuredTravelProviders({ APIFY_TOKEN: "token" })).toEqual([]);
  });

  it("drops contact fields and keeps a quoted price", () => {
    expect(redactApifyRow({ price: 120, email: "a@b.c", title: "TAP" })).toEqual({ price: 120, title: "TAP" });
  });

  it("returns no rows when the actor refuses", async () => {
    const fetchImpl = vi.fn(async () => new Response("no", { status: 402 }));
    const run = await runApifyActor("token", "lergassy/google-flights-scraper", { origin: "LIS" }, fetchImpl);
    expect(run).toEqual({ ok: false, reason: "refused" });
    expect(String(fetchImpl.mock.calls[0][0])).not.toContain("token");
  });

  it("stops an actor that is still running when the wait ends", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ data: { id: "run1", status: "RUNNING", defaultDatasetId: "ds1" } }), { status: 200 });
    });
    const run = await runApifyActor("token", "lergassy/google-flights-scraper", { origin: "LIS" }, fetchImpl, 0);
    expect(run).toEqual({ ok: false, reason: "timeout" });
    expect(urls.some((url) => url.endsWith("/actor-runs/run1/abort"))).toBe(true);
    expect(urls.join(" ")).not.toContain("token");
  });

  it("does not start a third source read while two are already running", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      await gate;
      return new Response("no", { status: 402 });
    });
    const pending = Promise.all([
      runApifyActor("token", "a/one", {}, fetchImpl, 0),
      runApifyActor("token", "a/two", {}, fetchImpl, 0),
      runApifyActor("token", "a/three", {}, fetchImpl, 0),
    ]);
    await vi.waitFor(() => expect(calls).toBe(2));
    release();
    const runs = await pending;
    expect(runs.filter((run) => !run.ok && run.reason === "refused")).toHaveLength(3);
    expect(calls).toBe(2);
  });

  it("stops a run that started without a place to store the rows", async () => {
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ data: { id: "run9", status: "RUNNING" } }), { status: 200 });
    });
    const run = await runApifyActor("token", "a/one", {}, fetchImpl, 0);
    expect(run).toEqual({ ok: false, reason: "refused" });
    expect(urls.some((url) => url.endsWith("/actor-runs/run9/abort"))).toBe(true);
  });

  it("does not turn a refused flight search into an empty timetable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 402 })));
    const provider = googleFlightsProvider("token");
    await expect(provider.search({
      kind: "flight",
      origin: "OPO",
      destination: "LIS",
      departOn: "2026-12-01",
    })).rejects.toMatchObject({ reason: "refused" });
    vi.unstubAllGlobals();
  });
});
