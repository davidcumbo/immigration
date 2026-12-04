import { describe, expect, it } from "vitest";
import { answerWhenEmpty, repeatedSimpleAnswer } from "./repeatMemory";

describe("simple repeated questions", () => {
  it("returns the earlier answer for the same short question", () => {
    const history = [
      { role: "user" as const, content: "Olá, tudo bem?" },
      { role: "assistant" as const, content: "Olá." },
    ];
    expect(repeatedSimpleAnswer(history, "  olá,   tudo bem? ")).toBe("Olá.");
  });

  it("does not reuse an answer about a visa or a tool card", () => {
    expect(repeatedSimpleAnswer([
      { role: "user", content: "Qual é a lei do visto?" },
      { role: "assistant", content: "Consulta a fonte oficial." },
    ], "Qual é a lei do visto?")).toBeNull();
    expect(repeatedSimpleAnswer([
      { role: "user", content: "Olá" },
      { role: "assistant", content: "Confirma o cartão.", openProposals: [{ tool: "save_job_draft" }] as never },
    ], "Olá")).toBeNull();
  });

  it("still answers a law question when nothing else came back", () => {
    const text = answerWhenEmpty("Qual é a lei do visto?");
    expect(text).toContain("Qual é a lei do visto?");
    expect(text).toContain("fontes oficiais");
    expect(answerWhenEmpty("Olá")).toContain("Posso continuar");
  });
});
