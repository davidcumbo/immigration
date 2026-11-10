import { describe, expect, it } from "vitest";
import { checklistTemplateFor } from "./panfiloChecklistTemplates";

describe("checklistTemplateFor", () => {
  it("returns study-specific items", () => {
    const items = checklistTemplateFor("study");
    expect(items.some((i) => i.code === "admission_letter")).toBe(true);
    expect(items.some((i) => i.code === "consultant_review")).toBe(true);
  });

  it("adds destination confirmation when provided", () => {
    const items = checklistTemplateFor("residence", "PT");
    expect(items.some((i) => i.code.startsWith("destination_"))).toBe(true);
  });
});
