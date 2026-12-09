import { describe, expect, it, vi } from "vitest";
import { PROPOSAL_NOTE_MARK } from "../../src/lib/panfiloDashboard";
import {
  asksForConfirmationCard,
  expectsMintedConfirmationCard,
  inventedClaimToolNote,
  latestFakeToolClaimFromHistory,
  latestFakeToolClaimFromText,
  latestProposalFromHistory,
  latestProposalFromNotes,
  remintProposalIfNeeded,
} from "./remintProposal";
import { newToolLoopState } from "./toolTurn";

describe("asksForConfirmationCard", () => {
  it("detects resend / save / confirm asks in pt and en", () => {
    expect(asksForConfirmationCard("volte a mandar o cartao para confirmar")).toBe(true);
    expect(asksForConfirmationCard("guarda a campanha como rascunho")).toBe(true);
    expect(asksForConfirmationCard("Cria uma tarefa e manda o cartao")).toBe(true);
    expect(asksForConfirmationCard("how many campaigns are active?")).toBe(false);
  });

  it("does not treat a bare CV creation ask as a must-mint-card write", () => {
    // Root cause 2026-12-09: «criar» matched → tools:card_missing wiped the CV gap question.
    expect(asksForConfirmationCard("Quero criar o meu CV")).toBe(false);
    expect(asksForConfirmationCard("I want to create my CV")).toBe(false);
    expect(asksForConfirmationCard("Cria o meu CV")).toBe(false);
    expect(asksForConfirmationCard("Quero um CV para a vaga «Enfermeira»")).toBe(false);
    // Explicit save / card on a CV ask still counts (remint path).
    expect(asksForConfirmationCard("Quero criar o meu CV — manda o cartão")).toBe(true);
    expect(asksForConfirmationCard("Guarda o CV no Perfil Profissional")).toBe(true);
  });
});

describe("expectsMintedConfirmationCard", () => {
  it("is false for a bare CV ask with no prior write to remint", () => {
    expect(expectsMintedConfirmationCard({ message: "Quero criar o meu CV" })).toBe(false);
    expect(expectsMintedConfirmationCard({ message: "guarda a campanha como rascunho" })).toBe(false);
  });

  it("is true when the member names the card or a prior write is recoverable", () => {
    expect(expectsMintedConfirmationCard({ message: "volte a mandar o cartao" })).toBe(true);
    expect(expectsMintedConfirmationCard({
      message: "guarda outra vez",
      history: [{
        role: "assistant",
        content: "ok",
        openProposals: [{ tool: "save_campaign_draft", summary: "Ads", args: { name: "Viva" }, token: "t", expiresAt: 2 }],
      }],
    })).toBe(true);
    expect(expectsMintedConfirmationCard({
      message: "ok",
      toollessProse: "[save_campaign_draft → nome: Viva] Cartão enviado",
    })).toBe(false); // "ok" is not a write ask
    expect(expectsMintedConfirmationCard({
      message: "cria a campanha",
      toollessProse: "[save_campaign_draft → nome: Viva] Cartão enviado",
    })).toBe(true);
  });
});

describe("latestProposalFromNotes / History", () => {
  it("recovers tool and args from a proposal note line", () => {
    const notes = [
      `- save_campaign_draft${PROPOSAL_NOTE_MARK}; pode já ter sido confirmada, recusada ou ter expirado): ${JSON.stringify("Guardar a campanha")}; argumentos ${JSON.stringify({ name: "Viva", budget_cents: 200 })}`,
    ];
    expect(latestProposalFromNotes(notes)).toEqual({
      tool: "save_campaign_draft",
      summary: "Guardar a campanha",
      args: { name: "Viva", budget_cents: 200 },
    });
  });

  it("recovers an invented [tool → …] claim from earlier assistant prose", () => {
    expect(latestFakeToolClaimFromHistory([
      {
        role: "assistant",
        content: "</think>[save_campaign_draft → nome: «Viva», orçamento: 2 USD/dia] Cartão enviado: «Guardar».",
      },
    ])).toEqual({
      tool: "save_campaign_draft",
      claim: "[save_campaign_draft → nome: «Viva», orçamento: 2 USD/dia]",
    });
  });

  it("recovers the claim from tool notes after content was scrubbed", () => {
    const claim = latestFakeToolClaimFromText("</think>[save_campaign_draft → nome: «Viva», orçamento: 2 USD/dia]")!;
    expect(latestFakeToolClaimFromHistory([
      {
        role: "assistant",
        content: "Cartão enviado: «Guardar».",
        toolNotes: inventedClaimToolNote(claim),
      },
    ])).toEqual(claim);
  });

  it("prefers the newest stored open card on history", () => {
    const recovered = latestProposalFromHistory([
      {
        role: "assistant",
        content: "ok",
        openProposals: [{ tool: "save_job_draft", summary: "Job", args: { title: "A" }, token: "old", expiresAt: 1 }],
      },
      {
        role: "assistant",
        content: "ok2",
        openProposals: [{ tool: "save_campaign_draft", summary: "Ads", args: { name: "Viva" }, token: "new", expiresAt: 2 }],
      },
    ]);
    expect(recovered).toEqual({ tool: "save_campaign_draft", summary: "Ads", args: { name: "Viva" } });
  });
});

describe("remintProposalIfNeeded", () => {
  it("mints a fresh confirmation card into the loop when the model skipped the write", async () => {
    const state = newToolLoopState();
    const runTool = vi.fn(async () => ({
      status: "confirmation_required" as const,
      name: "save_campaign_draft",
      summary: "Guardar a campanha «Viva» como rascunho",
      args: { name: "Viva", budget_cents: 200 },
      token: "tok-fresh",
      expiresAt: 9,
    }));
    const proposal = await remintProposalIfNeeded({
      message: "volte a mandar o cartao",
      history: [{
        role: "assistant",
        content: "há um cartão",
        openProposals: [{ tool: "save_campaign_draft", summary: "Guardar", args: { name: "Viva", budget_cents: 200 }, token: "old", expiresAt: 1 }],
      }],
      earlierToolNotes: [],
      state,
      runTool,
      offered: new Set(["save_campaign_draft"]),
    });
    expect(proposal).toMatchObject({ tool: "save_campaign_draft", token: "tok-fresh" });
    expect(state.proposals).toHaveLength(1);
    expect(runTool).toHaveBeenCalledWith("save_campaign_draft", { name: "Viva", budget_cents: 200 });
  });

  it("does nothing when a card was already minted this turn", async () => {
    const state = newToolLoopState();
    state.proposals.push({ tool: "save_campaign_draft", summary: "x", args: {}, token: "t", expiresAt: 1 });
    const runTool = vi.fn();
    expect(await remintProposalIfNeeded({
      message: "confirma",
      earlierToolNotes: [],
      state,
      runTool,
    })).toBeNull();
    expect(runTool).not.toHaveBeenCalled();
  });
});
