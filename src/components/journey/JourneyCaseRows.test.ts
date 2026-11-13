import { describe, expect, it } from "vitest";
import { caseDueDay, isOverdue } from "./JourneyCaseRows";

describe("case deadlines on the travel dashboard", () => {
  it("reads only a date that was stored", () => {
    expect(caseDueDay(null)).toBeNull();
    expect(caseDueDay("2026-12-01T00:00:00Z")).toBe("2026-12-01");
  });

  it("marks a stored date in the past as overdue and leaves a future date alone", () => {
    expect(isOverdue("2026-12-01T00:00:00Z", "2027-01-15")).toBe(true);
    expect(isOverdue("2027-02-01T00:00:00Z", "2027-01-15")).toBe(false);
    expect(isOverdue(null, "2027-01-15")).toBe(false);
  });
});
