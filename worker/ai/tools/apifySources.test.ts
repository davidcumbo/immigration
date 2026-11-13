import { describe, expect, it, vi } from "vitest";
import { APIFY_SOURCE_TOOLS } from "./apifySources";
import type { ToolDeps } from "./registry";

function deps(rows: unknown): ToolDeps {
  return {
    now: () => Date.parse("2026-11-13T12:00:00.000Z"),
    select: vi.fn(async () => ({ ok: true, status: 200, data: rows })),
  } as unknown as ToolDeps;
}

const advisory = APIFY_SOURCE_TOOLS.find((tool) => tool.name === "search_travel_advisories")!;
const visa = APIFY_SOURCE_TOOLS.find((tool) => tool.name === "search_visa_guidance")!;
const jobs = APIFY_SOURCE_TOOLS.find((tool) => tool.name === "search_external_jobs")!;

describe("assistant reads the weekly base", () => {
  it("returns a stored advisory and does not call Apify", async () => {
    const toolDeps = deps([{ scope: "all", body: "Portugal level 1", fetched_at: "2026-11-12T00:00:00.000Z" }]);
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const result = await advisory.run({ country: "Portugal" }, toolDeps);
    expect(result).toMatchObject({ available: true, citation: false, weekly_base: true });
    expect(fetchImpl).not.toHaveBeenCalled();
    const queries = (toolDeps.select as ReturnType<typeof vi.fn>).mock.calls.map((call) => String(call[0]));
    expect(queries.some((q) => q.includes("source_key=eq.travel_advisories"))).toBe(true);
    expect(queries.some((q) => q.includes("source_key=eq.fcdo_advice"))).toBe(true);
    expect(queries.some((q) => q.includes("source_key=eq.itamaraty_advice"))).toBe(true);
    expect(queries[0]).toContain("fetched_at=gte.");
    vi.unstubAllGlobals();
  });

  it("reads owner visa portal facts from the weekly base", async () => {
    const toolDeps = deps([{ scope: "portals", body: "Angola SME visa catalogue", fetched_at: "2026-11-12T00:00:00.000Z" }]);
    const result = await visa.run({ topic: "Angola", source: "africa_visa_portals" }, toolDeps);
    expect(result).toMatchObject({ available: true, not_a_visa_decision: true, weekly_base: true });
    const query = String((toolDeps.select as ReturnType<typeof vi.fn>).mock.calls[0][0]);
    expect(query).toContain("source_key=eq.africa_visa_portals");
  });

  it("does not invent a fact the base does not have", async () => {
    const result = await advisory.run({ country: "Portugal" }, deps([]));
    expect(result).toMatchObject({ available: false, citation: false });
    expect(String((result as { reply?: string }).reply)).toContain("Do not invent");
  });

  it("does not turn an external board into a HIMMIH job", async () => {
    const result = await jobs.run({ source: "career_board", title: "nurse" }, deps([]));
    expect(result).toMatchObject({ available: false, himmih_talent: false });
  });
});
