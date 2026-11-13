import { describe, expect, it } from "vitest";
import { shapeCaseDesk } from "./deskView";

describe("case desk view", () => {
  it("keeps the counts and refuses a visa probability, revenue and a signature", () => {
    const view = shapeCaseDesk({
      inbox: { uploads: 2, forms: 1, email: "sent" },
      productivity: { cases: 4, open_cases: 3, open_tasks: 5, revenue: 900 },
      audit: { document_gap_percent: 25, visa_probability: 80 },
      missing_checklist: 2,
      deadlines: [{ title: "Passport", due_at: "2026-12-01", overdue: true }],
      signed: true,
    });
    expect(view.uploads).toBe(2);
    expect(view.cases).toBe(4);
    expect(view.email).toBe("unavailable");
    expect(view.revenue).toBeNull();
    expect(view.visaProbability).toBeNull();
    expect(view.notAVisaDecision).toBe(true);
    expect(view.signed).toBe(false);
    expect(view.documentGapPercent).toBe(25);
    expect(view.deadlines[0]).toEqual({ title: "Passport", dueAt: "2026-12-01", overdue: true });
  });
});
