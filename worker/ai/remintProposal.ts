import { isPanfiloCvAsk } from "../../src/lib/panfiloCvProtocol";
import { PROPOSAL_NOTE_MARK } from "../../src/lib/panfiloDashboard";
import type { StoredProposalCard } from "../../src/lib/panfiloProposals";
import type { TurnHistoryMessage } from "./assistant";
import type { ToolProposal, ToolLoopState } from "./toolTurn";
import type { ToolRunOutcome } from "./tools/executor";

/**
 * When the model describes a confirmation card in prose instead of calling the write tool, the page
 * has nothing to draw. These helpers recover the last proposed write from stored cards / tool notes
 * and mint a fresh card through the same executor the model should have called (Business + Social).
 */

/** Explicit remint / confirm-the-card words (not generic “criar”). */
const EXPLICIT_CARD_OR_SAVE =
  /\b(cart[aã]o|card|reenviar|reenvia|guarda|guardar|salvar|save|confirma|confirmar|confirm)\b/i;

/**
 * True when the member is asking for a write / a card again — not a pure read.
 *
 * IMPORTANT: bare «criar / create» matches CV asks («Quero criar o meu CV»). Those turns must
 * read the profile and ask gaps first — a card is only minted later via save_talent_profile when
 * there is something to write. Treating every “criar” as “must mint a card this turn” replaced
 * the useful answer with tools:card_missing (2026-12-09).
 */
export function asksForConfirmationCard(message: string): boolean {
  if (!/\b(cart[aã]o|card|confirm|confirma|confirmar|guarda|guardar|salvar|save|rascunho|draft|publicar|publish|pause|pausar|retomar|resume|retirar|withdraw|reenviar|reenvia|voltar|mande|manda|envia|enviar|cria|criar|create|attach|associar|submeter|submit|ligar|link|desligar|unlink|candidat|aplicar|apply|reserv|book|cancel|reagendar|reschedule|juntar|join|comprar|buy)\b/i.test(message)) {
    return false;
  }
  // CV / Professional Profile creation asks are reads + questions until there is form data to save.
  if (isPanfiloCvAsk(message) && !EXPLICIT_CARD_OR_SAVE.test(message)) {
    return false;
  }
  return true;
}

/**
 * True when this turn must still produce a confirmation card (force tool call / card_missing sorry).
 * Write-ish wording alone is not enough: without a recoverable prior write, a fake `[tool → …]`
 * claim, or an explicit card/save remint, the model may correctly answer in prose (e.g. ask the
 * next CV field). Forcing a write then wiping the answer with card_missing is the bug we closed.
 */
export function expectsMintedConfirmationCard(input: {
  message: string;
  history?: readonly TurnHistoryMessage[];
  earlierToolNotes?: readonly string[];
  toollessProse?: string | null;
}): boolean {
  if (!asksForConfirmationCard(input.message)) return false;
  if (latestFakeToolClaimFromText(input.toollessProse)) return true;
  if (input.history && latestFakeToolClaimFromHistory(input.history)) return true;
  if (input.history && latestProposalFromHistory(input.history)) return true;
  if (latestProposalFromNotes(input.earlierToolNotes ?? [])) return true;
  // Member named the card / remint explicitly — even with nothing recoverable, keep force+sorry.
  if (/\b(cart[aã]o|card|reenviar|reenvia)\b/i.test(input.message)) return true;
  return false;
}

export type RecoveredWrite = { tool: string; args: Record<string, unknown>; summary: string };

/** Newest open card stored with an earlier answer (proposals_json) — preferred over parsing notes. */
export function latestProposalFromHistory(history: readonly TurnHistoryMessage[]): RecoveredWrite | null {
  for (const message of [...history].reverse()) {
    const cards = message.openProposals;
    if (!cards || cards.length === 0) continue;
    const card = cards[cards.length - 1] as StoredProposalCard;
    if (typeof card.tool !== "string" || !card.args || typeof card.args !== "object") continue;
    return { tool: card.tool, args: card.args, summary: typeof card.summary === "string" ? card.summary : card.tool };
  }
  return null;
}

/** A `[tool → …]` claim the model invented in an earlier answer (no real card was minted). */
export type FakeToolClaim = { tool: string; claim: string };

const FAKE_TOOL_CLAIM = /\[([a-z][a-z0-9_]*)\s*(?:→|->)\s*([^\]]+)\]/gi;

/** Mark stored in toolNotes when a write was invented in prose and scrubbed (no card minted). */
export const INVENTED_CLAIM_NOTE_MARK = "(invented_in_prose; not minted)";

/** Newest invented `[tool → …]` bracket in free text (this turn's toolless prose, or stored notes). */
export function latestFakeToolClaimFromText(text: string | null | undefined): FakeToolClaim | null {
  if (!text) return null;
  const matches = [...text.matchAll(FAKE_TOOL_CLAIM)];
  if (matches.length === 0) return null;
  const last = matches[matches.length - 1];
  const tool = last[1];
  const detail = last[2].trim();
  if (!tool || !detail) return null;
  return { tool, claim: `[${tool} → ${detail}]` };
}

/**
 * Newest invented tool bracket in earlier assistant answers / their tool notes — used when remint
 * has no stored args so the forced tool round can still see what the model claimed to send.
 * Content alone is not enough: finalize scrubs `[tool → …]` before history is stored, so notes keep
 * the claim under INVENTED_CLAIM_NOTE_MARK.
 */
export function latestFakeToolClaimFromHistory(history: readonly TurnHistoryMessage[]): FakeToolClaim | null {
  for (const message of [...history].reverse()) {
    if (message.role !== "assistant") continue;
    const fromNotes = latestFakeToolClaimFromText(message.toolNotes);
    if (fromNotes) return fromNotes;
    const fromContent = latestFakeToolClaimFromText(typeof message.content === "string" ? message.content : null);
    if (fromContent) return fromContent;
  }
  return null;
}

/** One tool-note line so the next turn can force-call the write the model invented without minting. */
export function inventedClaimToolNote(claim: FakeToolClaim): string {
  return `- ${claim.tool} ${INVENTED_CLAIM_NOTE_MARK}: ${claim.claim}`;
}

/** Newest write still named in earlier answers' tool notes: tool + args the card must sign. */
export function latestProposalFromNotes(notes: readonly string[]): RecoveredWrite | null {
  for (const block of [...notes].reverse()) {
    for (const line of block.split("\n").reverse()) {
      if (!line.startsWith("- ") || !line.includes(PROPOSAL_NOTE_MARK)) continue;
      const tool = /^-\s+([a-z][a-z0-9_]*)/.exec(line)?.[1];
      if (!tool) continue;
      const argsAt = line.lastIndexOf("argumentos ");
      if (argsAt < 0) continue;
      const raw = line.slice(argsAt + "argumentos ".length).trim();
      try {
        const args = JSON.parse(raw) as unknown;
        if (!args || typeof args !== "object" || Array.isArray(args)) continue;
        const summaryMatch = /\)\s*:\s*("(?:\\.|[^"\\])*")/.exec(line);
        let summary = tool;
        if (summaryMatch) {
          try {
            summary = JSON.parse(summaryMatch[1]) as string;
          } catch {
            summary = tool;
          }
        }
        return { tool, args: args as Record<string, unknown>, summary };
      } catch {
        continue;
      }
    }
  }
  return null;
}

/**
 * If this turn minted no card but the member asked for one and an earlier answer still carries the
 * write (stored card or tool notes), run that tool again so the executor mints a fresh card.
 */
export async function remintProposalIfNeeded(input: {
  message: string;
  history?: readonly TurnHistoryMessage[];
  earlierToolNotes: readonly string[];
  state: ToolLoopState;
  runTool: (name: string, args: unknown) => Promise<ToolRunOutcome>;
  /** Only remint tools this turn may offer. */
  offered?: ReadonlySet<string>;
}): Promise<ToolProposal | null> {
  if (input.state.proposals.length > 0) return null;
  if (!asksForConfirmationCard(input.message)) return null;
  const recovered = (input.history ? latestProposalFromHistory(input.history) : null)
    ?? latestProposalFromNotes(input.earlierToolNotes);
  if (!recovered) return null;
  if (input.offered && !input.offered.has(recovered.tool)) return null;

  const outcome = await input.runTool(recovered.tool, recovered.args);
  if (outcome.status !== "confirmation_required") {
    console.warn(JSON.stringify({ event: "ai_proposal_remint_failed", tool: recovered.tool, status: outcome.status, code: "code" in outcome ? outcome.code : undefined }));
    return null;
  }
  const proposal: ToolProposal = {
    tool: outcome.name,
    summary: outcome.summary || recovered.summary,
    args: outcome.args,
    token: outcome.token,
    expiresAt: outcome.expiresAt,
    ...(outcome.preview ? { preview: outcome.preview } : {}),
  };
  input.state.proposals.push(proposal);
  input.state.toolResults.push({
    tool: outcome.name,
    result: JSON.stringify({
      status: "awaiting_user_confirmation",
      summary: proposal.summary,
      note: "The member asked again for the card: this is a fresh confirmation token for the same change.",
    }),
  });
  console.log(JSON.stringify({ event: "ai_proposal_reminted", tool: proposal.tool }));
  return proposal;
}
